import "jsr:@supabase/functions-js/edge-runtime.d.ts";
import { matchesPrayerTopic } from "./prayerTopic.ts";

// ============================================================
// SOLAPATH Memory Retrieval Edge Function
// Queries user-owned records server-side using the caller's JWT.
// RLS enforces owner-scoping — no service role key is used.
// The paired caller-only RPC rechecks the live session and consent together.
// Returns structured MemoryEvidence objects for the Ask engine.
// ============================================================

const corsHeaders = {
  "Cache-Control": "no-store",
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
  "Access-Control-Allow-Headers": "Content-Type, Authorization, X-Client-Info, Apikey",
};

interface MemoryEvidence {
  source_type: string;
  source_id: string;
  created_at: string;
  scripture_reference?: string;
  topic?: string;
  factual_summary: string;
  relevance_reason: string;
}

interface MemoryRequest {
  question: string;
  conversation_id?: string;
}

async function isMemoryEnabledForUser(
  supabaseUrl: string,
  supabaseAnonKey: string,
  callerToken: string,
): Promise<boolean> {
  try {
    const res = await fetch(
      `${supabaseUrl}/rest/v1/rpc/my_memory_retrieval_allowed_v1`,
      {
        method: "POST", body: "{}",
        redirect: "error", signal: AbortSignal.timeout(3000),
        headers: {
          Authorization: `Bearer ${callerToken}`,
          apikey: supabaseAnonKey,
          "Content-Type": "application/json",
          Accept: "application/json",
        },
      },
    );
    if (!res.ok) return false;
    // No identifier or consent from the body is trusted; PostgREST binds the
    // exact already-verified bearer. No missing-RPC or profile-only fallback.
    return await res.json() === true;
  } catch {
    return false;
  }
}

Deno.serve(async (req: Request) => {
  if (req.method === "OPTIONS") {
    return new Response(null, { status: 200, headers: corsHeaders });
  }

  if (req.method !== "POST") {
    return new Response(JSON.stringify({ error: "Method not allowed" }), {
      status: 405,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const supabaseUrl = Deno.env.get("SUPABASE_URL")!;
  const supabaseAnonKey = Deno.env.get("SUPABASE_ANON_KEY")!;

  const authHeader = req.headers.get("Authorization");
  if (!authHeader || !authHeader.startsWith("Bearer ")) {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  const callerToken = authHeader.slice(7);

  let verifiedUserId: string;
  try {
    const userRes = await fetch(`${supabaseUrl}/auth/v1/user`, {
      redirect: "error", signal: AbortSignal.timeout(3000),
      headers: { Authorization: `Bearer ${callerToken}`, apikey: supabaseAnonKey },
    });
    if (!userRes.ok) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    const userData = await userRes.json();
    if (typeof userData?.id !== "string" || !userData.id) {
      return new Response(JSON.stringify({ error: "Unauthorized" }), {
        status: 401,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }
    verifiedUserId = userData.id as string;
  } catch {
    return new Response(JSON.stringify({ error: "Unauthorized" }), {
      status: 401,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  }

  try {
    const { question, conversation_id } = (await req.json()) as MemoryRequest;
    if (typeof question !== "string" || !question.trim()) {
      return new Response(JSON.stringify({ evidence: [] }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    if (!(await isMemoryEnabledForUser(supabaseUrl, supabaseAnonKey, callerToken))) {
      return new Response(JSON.stringify({ evidence: [] }), {
        status: 200,
        headers: { ...corsHeaders, "Content-Type": "application/json" },
      });
    }

    const q = question.normalize("NFC").toLowerCase().trim();
    const keywords = extractKeywords(q);
    const recallInfo = classifyRecallIntent(q);

    const evidence: MemoryEvidence[] = [];
    const headers = {
      Authorization: `Bearer ${callerToken}`,
      apikey: supabaseAnonKey,
      "Content-Type": "application/json",
    };

    // Also scope each request explicitly. Never depend on an implicit
    // owner filter for a table shared with another app feature.
    const read: ReadRecords = async (path) => {
      const url = new URL(supabaseUrl + "/rest/v1/" + path);
      url.searchParams.set("user_id", "eq." + verifiedUserId);
      const response = await fetch(url.toString(), {
        headers, redirect: "error", signal: AbortSignal.timeout(3000),
      });
      if (!response.ok) return [];
      const rows = await response.json();
      if (!Array.isArray(rows) || rows.length > Number(url.searchParams.get("limit")) ||
          rows.some(row => row?.user_id !== verifiedUserId || typeof row.id !== "string" || !row.id)) return [];
      return rows;
    };
    const queries: Promise<MemoryEvidence[]>[] = [
      queryBibleNotes(read, q, keywords, recallInfo),
      queryReadingHistory(read, q, keywords, recallInfo),
      queryBookmarks(read, q, keywords, recallInfo),
      queryHighlights(read, q, keywords, recallInfo),
      queryWalks(read, q, keywords, recallInfo),
      queryPrayers(read, q, keywords, recallInfo),
      queryAskConversations(read, q, keywords, recallInfo, conversation_id),
    ];

    const results = await Promise.allSettled(queries);
    for (const result of results) {
      if (result.status === "fulfilled") {
        evidence.push(...result.value);
      }
    }

    const ranked = rankEvidence(evidence, q, keywords, recallInfo);
    // A second device can opt out, withdraw consent, end this session or
    // close the account during these reads. Suppress all prepared evidence.
    const limited = ranked.length && await isMemoryEnabledForUser(supabaseUrl, supabaseAnonKey, callerToken)
      ? ranked.slice(0, 8) : [];

    return new Response(JSON.stringify({ evidence: limited }), {
      status: 200,
      headers: { ...corsHeaders, "Content-Type": "application/json" },
    });
  } catch {
    return new Response(
      JSON.stringify({ evidence: [], error: "Memory retrieval failed" }),
      { status: 200, headers: { ...corsHeaders, "Content-Type": "application/json" } },
    );
  }
});

// ============================================================
// RECALL INTENT CLASSIFICATION
// Distinguishes direct recall questions from generative questions.
// ============================================================

interface RecallIntent {
  isRecall: boolean;
  recallType: "bookmark" | "highlight" | "note" | "prayer" | "reading" | "conversation" | "walk" | "cross_memory" | "general" | null;
  isSpiritualInterpretation: boolean;
  isCurrentStatement: boolean;
}

function classifyRecallIntent(q: string): RecallIntent {
  const isRecall = /(?:^|[^\p{L}])(?:qué (?:versículo |pasaje )?(?:guardé|marqué|resalté|anoté|leí|escribí)|por qué oré)(?!\p{L})/u.test(q) || /\b(?:did i|do i|have i|what (?:verse|passage|chapter) did i|what did i|what was i|what were we|what have i|do you remember|what did we|what \w+ did we|what was that|last time|previously|what have we|what has god been|what is god (?:trying|doing)|what has god been teaching|what has god been showing|qué he|qué estaba|qué guardé|qué marqué|qué resalté|he orado|recuerdas cuando|de qué hablamos|qué he leído|qué he estudiado)\b/.test(q);
  const isSpiritualInterpretation = /\b(?:what has god been (?:teaching|showing|doing)|what is god (?:trying to (?:tell|show|teach)|doing)|what is the lord (?:teaching|showing|doing))\b/.test(q);

  let recallType: RecallIntent["recallType"] = null;
  if (/(?:^|[^\p{L}])(?:save|saved|bookmark|guardé|guardado)(?!\p{L})/iu.test(q)) recallType = "bookmark";
  else if (/\b(?:highlight|highlighted|underline|marked|resalté|resaltado)\b/i.test(q)) recallType = "highlight";
  else if (/\b(?:note|noted|wrote|wrote down|jot|nota|anoté|escribí)\b/i.test(q)) recallType = "note";
  else if (/\b(?:pray|prayed|prayer|oré|oraba|he orado|oración)\b/i.test(q)) recallType = "prayer";
  else if (/\b(?:read|reading|was reading|what was i reading|leí|leyendo|he leído)\b/i.test(q)) recallType = "reading";
  else if (/\b(?:talk|talked|discuss|discussed|conversation|asked about|conversamos|hablamos|conversación)\b/i.test(q)) recallType = "conversation";
  else if (/\b(?:walk|today's walk|caminata|estudio de hoy)\b/i.test(q)) recallType = "walk";
  else if (/\b(?:what have i already studied|what have i studied|what have i looked at|what have i been learning|what have i saved or studied|qué he estudiado|qué estaba estudiando|qué he leído|qué he guardado|qué he estudiado recientemente)\b/i.test(q)) recallType = "cross_memory";
  else if (isRecall) recallType = "general";

  return {
    isRecall,
    recallType,
    isSpiritualInterpretation,
    isCurrentStatement: false,
  };
}

// ============================================================
// KEYWORD EXTRACTION
// Filters stop words and short tokens.
// ============================================================

const STOP_WORDS = new Set([
  "the", "this", "that", "what", "have", "does", "did", "was", "were", "been",
  "about", "with", "from", "your", "you", "me", "my", "mine", "our", "ours",
  "they", "them", "their", "there", "here", "when", "where", "which", "who",
  "whom", "whose", "why", "how", "all", "any", "some", "not", "nor", "but",
  "and", "for", "are", "is", "am", "be", "been", "being", "had", "has",
  "will", "would", "could", "should", "may", "might", "must", "shall",
  "can", "into", "onto", "over", "under", "than", "then", "these", "those",
  "very", "just", "also", "only", "such", "same", "other", "more", "most",
  "many", "much", "few", "less", "least", "one", "two", "three", "first",
  "last", "next", "new", "old", "before", "after", "again", "still",
  "even", "ever", "never", "always", "often", "sometimes", "usually",
  "save", "saved", "verse", "passage", "chapter", "scripture", "bible",
  "word", "words", "god", "jesus", "christ", "lord", "holy", "spirit",
  "church", "pray", "prayer", "prayed", "study", "studied", "highlight",
  "qué", "versículo", "pasaje", "guardado", "he", "recientemente", "guardé", "marqué", "resalté", "orado", "recuerdas", "hablamos",
  "highlighted", "bookmark", "note", "remember", "talk", "talked",
]);

function extractKeywords(q: string): string[] {
  return q
    .split(/[\s,.?!¿¡;:'"()-]+/)
    .filter((w) => w.length > 2 && !STOP_WORDS.has(w))
    .map((w) => w.toLowerCase());
}

// ============================================================
// SEMANTIC TOPIC GROUPS
// Maps related concepts so recall can find semantically related records.
// ============================================================

const TOPIC_SYNONYMS: Record<string, string[]> = {
  forgive: ["forgiveness", "pardon", "resentment", "bitterness", "grudge", "mercy"],
  patience: ["patient", "endurance", "perseverance", "waiting", "longsuffering", "steadfastness"],
  meditate: ["meditation", "meditating", "reflect", "reflection", "ponder", "dwell", "delight"],
  justify: ["justification", "justified", "righteous", "righteousness", "declared", "imputed"],
  adopt: ["adoption", "adopted", "children", "sons", "heirs", "inheritance"],
  sanctif: ["sanctification", "sanctified", "holy", "holiness", "consecrated", "transform"],
  predestin: ["election", "elected", "chosen", "predestined", "ordained", "foreknew"],
  providen: ["providence", "sovereign", "sovereignty", "ordain", "govern", "control"],
  atonement: ["atonement", "substitution", "sacrifice", "propitiation", "reconciliation"],
  trinity: ["triune", "godhead", "father", "son", "spirit", "three"],
  faith: ["faithful", "faithfulness", "believe", "belief", "trust", "trusted"],
  grace: ["gracious", "favor", "mercy", "lovingkindness"],
  prayer: ["pray", "prayed", "praying", "intercession", "supplication", "petition"],
  teach: ["teaching", "taught", "disciple", "discipleship", "instruct", "instruction"],
  love: ["loving", "beloved", "charity", "agape"],
  hope: ["hopeful", "expectation", "promise", "future"],
  peace: ["peaceful", "rest", "calm", "quiet"],
  joy: ["joyful", "rejoice", "glad", "gladness", "delight"],
  wisdom: ["wise", "understanding", "insight", "prudence"],
  obedience: ["obey", "obeyed", "keep", "keeping", "command", "commandment"],
  stewardship: ["steward", "generous", "giving", "tithe", "offering", "money", "resource"],
  gossip: ["slander", "talebearer", "whisperer", "tongue", "words"],
  lazy: ["laziness", "sloth", "sluggard", "idle", "diligent", "diligence", "work"],
  hospitality: ["guest", "stranger", "welcome", "host", "entertain"],
  widow: ["widows", "orphan", "fatherless", "affliction", "pure religion"],
  marriage: ["wife", "husband", "spouse", "wed", "wedding", "matrimony"],
  divorce: ["divorce", "separation", "remarriage"],
  anger: ["wrath", "rage", "furious", "indignation"],
  fear: ["afraid", "anxiety", "anxious", "worry", "worried", "dread"],
  salvation: ["saved", "save", "redeemed", "redemption", "deliverance"],
  covenant: ["promise", "oath", "agreement", "testament"],
  kingdom: ["reign", "rule", "throne", "dominion", "authority"],
  worship: ["praise", "adoration", "exalt", "magnify", "glorify"],
  suffering: ["affliction", "trial", "tribulation", "persecution", "hardship", "pain"],
  temptation: ["tempt", "tempted", "trial", "test", "tested", "lust", "desire"],
  repent: ["repentance", "repented", "turn", "turned", "conversion", "change"],
  resurrection: ["resurrect", "raised", "life", "eternal", "immortality"],
  creation: ["create", "created", "creator", "beginning", "genesis"],
  exile: ["exile", "captivity", "babylon", "dispersion"],
  exodus: ["exodus", "deliverance", "egypt", "passover", "departure"],
  law: ["commandment", "torah", "legal", "statute", "decree", "ordinance"],
  grace_alone: ["sola", "alone", "only", "sole", "exclusive"],
  faith_alone: ["sola fide", "faith alone", "believing alone"],
  scripture_alone: ["sola scriptura", "scripture alone", "word alone"],
  christ_alone: ["solus christus", "christ alone", "jesus alone"],
  glory_alone: ["soli deo", "glory alone", "god alone"],
  "god's word": ["word of god", "scripture", "bible", "law", "truth", "precepts", "statutes", "palabra de dios", "palabra", "escritura"],
  "palabra de dios": ["god's word", "word of god", "scripture", "bible", "palabra", "escritura", "precepts", "statutes"],
  consistent: ["consistency", "faithful", "regular", "habit", "discipline", "daily", "routine"],
  exhausted: ["tired", "weary", "drained", "burnout", "burned out", "fatigue", "no energy"],
  alaska: ["alaska", "move", "moving", "relocate", "relocation"],
};

function getSemanticTerms(q: string): Set<string> {
  const terms = new Set<string>();
  for (const [key, synonyms] of Object.entries(TOPIC_SYNONYMS)) {
    if (q.includes(key) || synonyms.some((s) => q.includes(s))) {
      terms.add(key);
      for (const s of synonyms) terms.add(s);
    }
  }
  return terms;
}

function matchesSemantic(text: string, q: string, keywords: string[]): boolean {
  if (keywords.length > 0 && keywords.some((k) => text.includes(k))) return true;
  const semanticTerms = getSemanticTerms(q);
  if (semanticTerms.size > 0) {
    let semanticMatches = 0;
    for (const term of semanticTerms) {
      if (text.includes(term)) semanticMatches++;
    }
    if (semanticMatches >= 1) return true;
  }
  return false;
}

function formatRef(book: string, chapter: number, verseStart?: number, verseEnd?: number): string {
  if (verseStart !== undefined && verseStart !== null) {
    return `${book} ${chapter}:${verseStart}${verseEnd && verseEnd !== verseStart ? `–${verseEnd}` : ""}`;
  }
  return `${book} ${chapter}`;
}

// ============================================================
// SOURCE-SPECIFIC QUERIES
// Each query filters by recall type when specified.
// ============================================================

type ReadRecords = (path: string) => Promise<Record<string, string>[]>;
async function queryBibleNotes(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
): Promise<MemoryEvidence[]> {
  if (recall.recallType === "highlight" || recall.recallType === "prayer") return [];
  const rows = await read("bible_notes?select=user_id,id,book,chapter,verse_start,verse_end,title,content,created_at&order=created_at.desc&limit=20");
  const results: MemoryEvidence[] = [];
  for (const note of rows) {
    const ref = formatRef(note.book, Number(note.chapter), Number(note.verse_start), Number(note.verse_end) || undefined);
    const noteText = `${note.title || ""} ${note.content || ""}`.toLowerCase();
    const refLower = ref.toLowerCase();
    const matches = recall.isRecall
      ? matchesSemantic(noteText, q, keywords) || matchesSemantic(refLower, q, keywords)
      : matchesSemantic(noteText, q, keywords) || matchesSemantic(refLower, q, keywords);
    if (matches) {
      results.push({
        source_type: "bible_note",
        source_id: note.id,
        created_at: note.created_at,
        scripture_reference: ref,
        topic: note.title || undefined,
        factual_summary: `Note in ${ref}: ${(note.title || note.content || "").slice(0, 150)}`,
        relevance_reason: `Note content matches question`,
      });
    }
  }
  return results;
}

async function queryReadingHistory(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
): Promise<MemoryEvidence[]> {
  if (recall.recallType && !["reading", "cross_memory", "general", null].includes(recall.recallType)) {
    if (recall.recallType !== "reading" && recall.recallType !== "general") return [];
  }
  const rows = await read("bible_reading_history?select=user_id,id,book,chapter,verse,updated_at&order=updated_at.desc&limit=20");
  const results: MemoryEvidence[] = [];
  for (const h of rows) {
    const ref = formatRef(h.book, Number(h.chapter), Number(h.verse) || undefined);
    const refLower = ref.toLowerCase();
    const matches = recall.isRecall
      ? matchesSemantic(refLower, q, keywords)
      : matchesSemantic(refLower, q, keywords);
    if (matches) {
      results.push({
        source_type: "bible_reading",
        source_id: h.id,
        created_at: h.updated_at,
        scripture_reference: ref,
        factual_summary: `Read ${ref}`,
        relevance_reason: `Recently read passage`,
      });
    }
  }
  return results;
}

async function queryBookmarks(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
): Promise<MemoryEvidence[]> {
  if (recall.recallType && recall.recallType !== "bookmark" && recall.recallType !== "cross_memory" && recall.recallType !== "general") return [];
  const rows = await read("bible_bookmarks?select=user_id,id,book,chapter,verse_start,verse_end,label,created_at&order=created_at.desc&limit=20");
  const results: MemoryEvidence[] = [];
  // Only an explicit general recall question can request recent bookmarks without a matching topic.
  const returnAll = recall.recallType === "bookmark" && keywords.length === 0 &&
    /(?:^|[^\p{L}])(?:what (?:verse |passage |chapter )?did i (?:save|bookmark)|qué (?:versículo |pasaje )?guardé)(?!\p{L})/u.test(q);
  for (const bm of rows) {
    const ref = formatRef(bm.book, Number(bm.chapter), Number(bm.verse_start), Number(bm.verse_end) || undefined);
    const labelText = (bm.label || "").toLowerCase();
    const refLower = ref.toLowerCase();
    const matches = returnAll || matchesSemantic(labelText, q, keywords) || matchesSemantic(refLower, q, keywords);
    if (matches) {
      results.push({
        source_type: "bookmark",
        source_id: bm.id,
        created_at: bm.created_at,
        scripture_reference: ref,
        topic: bm.label || undefined,
        factual_summary: `Bookmarked ${ref}${bm.label ? ` (${bm.label})` : ""}`,
        relevance_reason: `Saved passage matches question`,
      });
    }
  }
  return results;
}

async function queryHighlights(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
): Promise<MemoryEvidence[]> {
  if (recall.recallType && recall.recallType !== "highlight" && recall.recallType !== "cross_memory" && recall.recallType !== "general") return [];
  const rows = await read("bible_highlights?select=user_id,id,book,chapter,verse_start,verse_end,selected_text,created_at&order=created_at.desc&limit=20");
  const results: MemoryEvidence[] = [];
  for (const hl of rows) {
    const ref = formatRef(hl.book, Number(hl.chapter), Number(hl.verse_start), Number(hl.verse_end) || undefined);
    const hlText = (hl.selected_text || "").toLowerCase();
    const refLower = ref.toLowerCase();
    const matches = recall.isRecall
      ? matchesSemantic(hlText, q, keywords) || matchesSemantic(refLower, q, keywords)
      : matchesSemantic(hlText, q, keywords) || matchesSemantic(refLower, q, keywords);
    if (matches) {
      results.push({
        source_type: "highlight",
        source_id: hl.id,
        created_at: hl.created_at,
        scripture_reference: ref,
        factual_summary: `Highlighted ${ref}`,
        relevance_reason: `Highlighted text matches question`,
      });
    }
  }
  return results;
}

async function queryWalks(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
): Promise<MemoryEvidence[]> {
  if (recall.recallType && recall.recallType !== "walk" && recall.recallType !== "cross_memory" && recall.recallType !== "general") return [];
  const rows = await read("walks?select=user_id,id,passage_reference,reading_objective,status,created_at&order=created_at.desc&limit=15");
  const results: MemoryEvidence[] = [];
  for (const w of rows) {
    const refText = `${w.passage_reference || ""} ${w.reading_objective || ""}`.toLowerCase();
    const matches = recall.isRecall
      ? matchesSemantic(refText, q, keywords)
      : matchesSemantic(refText, q, keywords);
    if (matches) {
      results.push({
        source_type: "today_walk",
        source_id: w.id,
        created_at: w.created_at,
        scripture_reference: w.passage_reference || undefined,
        topic: w.reading_objective || undefined,
        factual_summary: `Today's Walk on ${w.passage_reference || "a passage"} (${w.status})`,
        relevance_reason: `Walk topic matches question`,
      });
    }
  }
  return results;
}

async function queryPrayers(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
): Promise<MemoryEvidence[]> {
  if (recall.recallType && recall.recallType !== "prayer" && recall.recallType !== "cross_memory" && recall.recallType !== "general") return [];
  const rows = await read("prayers?select=user_id,id,title,description,related_scripture,status,created_at&order=created_at.desc&limit=20");
  const results: MemoryEvidence[] = [];
  for (const p of rows) {
    const prayerText = `${p.title || ""} ${p.description || ""} ${p.related_scripture || ""}`.toLowerCase();
    const matches = matchesPrayerTopic(q, prayerText);
    if (matches) {
      results.push({
        source_type: "prayer",
        source_id: p.id,
        created_at: p.created_at,
        scripture_reference: p.related_scripture || undefined,
        topic: p.title || undefined,
        factual_summary: `Prayer: ${p.title || "untitled"} (${p.status})${p.related_scripture ? `, Scripture: ${p.related_scripture}` : ""}`,
        relevance_reason: `Prayer topic matches question`,
      });
    }
  }
  return results;
}

async function queryAskConversations(
  read: ReadRecords,
  q: string,
  keywords: string[],
  recall: RecallIntent,
  currentChat?: string,
): Promise<MemoryEvidence[]> {
  if (recall.recallType && recall.recallType !== "conversation" && recall.recallType !== "cross_memory" && recall.recallType !== "general") return [];
  // A question is saved before generation. Its title is not prior evidence.
  // Apply both filters before limiting the results, then check returned rows.
  if (currentChat !== undefined && (typeof currentChat !== "string" ||
      !/^[0-9a-f]{8}-(?:[0-9a-f]{4}-){3}[0-9a-f]{12}$/i.test(currentChat))) return [];
  const current = currentChat?.toLowerCase();
  const exclude = current ? "&id=neq." + current : "";
  const rows = await read("ask_conversations?select=user_id,id,title,intent,created_at,archived_at&archived_at=is.null" +
    exclude + "&order=created_at.desc,id.desc&limit=15");
  const results: MemoryEvidence[] = [];
  for (const c of rows) {
    if (c.archived_at !== null || c.id.toLowerCase() === current) continue;
    const convText = `${c.title || ""} ${c.intent || ""}`.toLowerCase();
    const matches = recall.isRecall
      ? matchesSemantic(convText, q, keywords)
      : matchesSemantic(convText, q, keywords);
    if (matches) {
      results.push({
        source_type: "ask_conversation",
        source_id: c.id,
        created_at: c.created_at,
        topic: c.title || undefined,
        factual_summary: `Previous conversation: ${c.title || "untitled"} (${c.intent || "general"})`,
        relevance_reason: `Prior conversation topic matches question`,
      });
    }
  }
  return results;
}

// ============================================================
// RANKING
// Combines recency, semantic relevance, recall boost, and source-type priority.
// ============================================================

function rankEvidence(
  evidence: MemoryEvidence[],
  q: string,
  keywords: string[],
  recall: RecallIntent,
): MemoryEvidence[] {
  const now = Date.now();
  const semanticTerms = getSemanticTerms(q);
  const sourcePriority: Record<string, number> = {
    bookmark: 10,
    bible_bookmark: 10,
    highlight: 9,
    bible_highlight: 9,
    prayer: 8,
    bible_note: 7,
    today_walk: 6,
    ask_conversation: 5,
    bible_reading: 4,
  };

  const ranked = evidence
    .map((e) => {
      let score = 0;
      const ageDays = (now - new Date(e.created_at).getTime()) / (1000 * 60 * 60 * 24);
      score += Math.max(0, 30 - ageDays) * 0.5;

      if (recall.isRecall) {
        score += 25;
        if (recall.recallType && e.source_type.includes(recall.recallType)) score += 15;
      }

      // For bookmark-specific recall, boost bookmarks strongly
      if (recall.recallType === "bookmark" && (e.source_type === "bookmark" || e.source_type === "bible_bookmark")) {
        score += 30;
      }

      const text = `${e.factual_summary} ${e.topic || ""} ${e.scripture_reference || ""}`.toLowerCase();
      if (keywords.some((k) => text.includes(k))) score += 10;

      if (semanticTerms.size > 0) {
        let semMatches = 0;
        for (const term of semanticTerms) {
          if (text.includes(term)) semMatches++;
        }
        score += semMatches * 5;
      }

      // Scripture content relevance boost: if the scripture reference itself
      // contains keywords or semantic terms, it's more relevant
      if (e.scripture_reference) {
        const refLower = e.scripture_reference.toLowerCase();
        if (keywords.some((k) => refLower.includes(k))) score += 8;
        if (semanticTerms.size > 0) {
          for (const term of semanticTerms) {
            if (refLower.includes(term)) score += 4;
          }
        }
      }

      score += (sourcePriority[e.source_type] || 0) * 0.3;

      return { evidence: e, score };
    })
    .sort((a, b) => b.score - a.score);

  // For cross_memory recall, ensure source-type diversity:
  // take up to 2 per source type before global ranking, then re-rank
  if (recall.recallType === "cross_memory") {
    const perType: Record<string, typeof ranked> = {};
    for (const item of ranked) {
      const st = item.evidence.source_type;
      if (!perType[st]) perType[st] = [];
      if (perType[st].length < 2) perType[st].push(item);
    }
    const diverse = Object.values(perType).flat();
    diverse.sort((a, b) => b.score - a.score);
    return diverse.slice(0, 8).map((x) => x.evidence);
  }

  return ranked.slice(0, 8).map((x) => x.evidence);
}
