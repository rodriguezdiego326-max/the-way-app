import { useState, useEffect, useLayoutEffect, useRef } from 'react';
import { Sparkles, BookOpen, Clock, ChevronRight, Info, Lock, Loader2, ArrowRight, RotateCw, Pencil, X } from 'lucide-react';
import { supabase } from '@/lib/supabase';
import { recommendWalk } from '@/lib/walkEngine';
import { todayOwnership, type TodayOwnership, type TodayRequest } from '@/lib/todayOwnership';
import { readTodayWalk, createTodayWalk, readTodayMemoryPreference, readRecentTodayWalks,
  storeTodayCheckin, storeTodayMemory, updateTodayWalk } from '@/lib/todayStorage';
import { confirmAskLogin } from '@/lib/ownedAskHistory';
import type { trackLogin } from '@/lib/sameLogin';
import { fetchVerses, fetchChapter } from '@/lib/bibleEngine';
import type { Walk, Profile, WalkReflection } from '@/lib/types';
import { vibrate } from '@/lib/utils';
import { useAiConsentGate } from '@/hooks/useAiConsentGate';
import FeelingChip from '@/components/FeelingChip';
import { getBookDisplayName } from '@/lib/bibleTypes';
import type { BibleTranslation } from '@/lib/bibleTypes';
import { Capacitor } from '@capacitor/core';
import {
  isSubstantiveReflection,
  reflectionContainsQuestion,
  generateReflectionResponse,
  saveReflectionAndResponse,
  saveUserReflection,
  updateUserReflectionById,
  loadWalkReflection,
  isWalkPassageLocked,
  type ReflectionContext,
} from '@/lib/reflectionEngine';
import type { StructuredTheologicalResponse } from '@/lib/intelligenceTypes';
import type { AskHandoffContext } from '@/lib/askHandoff';
import { getTodayCopy } from '@/lib/todayCopy';
import { localizeObservationPrompt, localizeReadingObjective, localizeWalkReason } from '@/lib/readingObjectiveLocale';
import PullToRefresh from '@/components/PullToRefresh';
import { useLanguage } from '@/lib/i18n';

import JourneyDiscoveryCard, { type DiscoveryDestination } from '@/components/JourneyDiscoveryCard';

interface TodayScreenProps {
  profile: Profile | null;
  onStartWalk: (walk: Walk) => void;
  onReadInApp: (walk: Walk) => void;
  onContinueInAsk?: (handoff: AskHandoffContext) => void;
  onProfileUpdate?: () => void;
  onOpenProfile: () => void;
  onDiscover?: (destination: DiscoveryDestination) => void;
}

const moods = [
  { id: 'joyful', emoji: '😊' },
  { id: 'steady', emoji: '😌' },
  { id: 'anxious', emoji: '😟' },
  { id: 'weary', emoji: '😮‍💨' },
  { id: 'heavy', emoji: '😔' },
  { id: 'grieving', emoji: '😢' },
  { id: 'angry', emoji: '😠' },
  { id: 'unsure', emoji: '😕' },
];

export default function TodayScreen({ profile, onStartWalk, onReadInApp, onContinueInAsk, onProfileUpdate, onOpenProfile, onDiscover }: TodayScreenProps) {
  const { language } = useLanguage();
  const { ensureAiConsent, consentDialog } = useAiConsentGate(profile, onProfileUpdate);
  const [selectedMood, setSelectedMood] = useState<string | null>(null);
  const [todayWalk, setTodayWalk] = useState<Walk | null>(null);
  const [loading, setLoading] = useState(true);
  const [walkReason, setWalkReason] = useState<string | null>(null);
  const [scripture, setScripture] = useState<{
    reference: string;
    translation: BibleTranslation;
    text: string | null;
    preview: string[];
  } | null>(null);
  const [heroShowsTwo, setHeroShowsTwo] = useState(true);
  const heroScriptureRef = useRef<HTMLDivElement>(null);
  const [contextText, setContextText] = useState('');
  const [rememberContext, setRememberContext] = useState(false);
  const [contextSaved, setContextSaved] = useState(false);
  const [checkinError, setCheckinError] = useState<string | null>(null);
  const [regenerating, setRegenerating] = useState(false);
  const [walkError, setWalkError] = useState<string | null>(null);
  const [keyboardHeight, setKeyboardHeight] = useState(0);

  // Reflection Intelligence state (Build 78)
  const [savedReflection, setSavedReflection] = useState<WalkReflection | null>(null);
  const [reflecting, setReflecting] = useState(false);
  const [reflectionResponse, setReflectionResponse] = useState<StructuredTheologicalResponse | null>(null);
  const [reflectionError, setReflectionError] = useState<string | null>(null);
  // Edit mode (Build 80) — lets the user replace their saved reflection body.
  const [editingReflection, setEditingReflection] = useState(false);
  const [editText, setEditText] = useState('');
  const [savingEdit, setSavingEdit] = useState(false);

  const contextTextareaRef = useRef<HTMLTextAreaElement>(null);
  const contextInteractionRef = useRef<HTMLDivElement>(null);
  const contextFocusedRef = useRef(false);
  const reflectionSectionRef = useRef<HTMLDivElement>(null);
  // A retired hydration must not clobber a newer edit or generated answer.
  const reflectionLoadVersion = useRef(0);
  type ReflectionRequest = { scope: object; login?: ReturnType<typeof trackLogin> };
  const reflectionScopeRef = useRef<object | null>(null);
  const reflectionRequestRef = useRef<ReflectionRequest | null>(null);
  const editOriginalRef = useRef<WalkReflection | null>(null);
  const todayScopeRef = useRef<object | null>(null);
  const todayRequestRef = useRef<TodayRequest | null>(null);
  // An uncertain check-in is not a failed insert. Keep its draft visible
  // but do not re-enable the same save just because the transport timed out.
  const checkinUnconfirmedRef = useRef(false);
  const checkinCommittedRef = useRef(false);
  const [checkinUnconfirmed, setCheckinUnconfirmed] = useState(false);

  useLayoutEffect(() => {
    const scope = {};
    todayScopeRef.current = scope;
    setRegenerating(false);
    setContextSaved(false);
    setSelectedMood(null);
    setContextText('');
    setRememberContext(false);
    setCheckinError(null);
    setTodayWalk(null);
    setSavedReflection(null);
    setReflectionResponse(null);
    setEditingReflection(false);
    setEditText('');
    checkinUnconfirmedRef.current = false;
    checkinCommittedRef.current = false;
    setCheckinUnconfirmed(false);
    const { data: listener } = supabase.auth.onAuthStateChange((event, session) => {
      const request = todayRequestRef.current;
      const reflectingRequest = reflectionRequestRef.current;
      if (todayScopeRef.current !== scope) return;
      if (event === 'SIGNED_OUT' || (event !== 'INITIAL_SESSION' && (!session || session.user.id !== profile?.id)) ||
          (request?.scope === scope && request.login && !request.login(session)) ||
          (reflectingRequest?.login && !reflectingRequest.login(session))) {
        todayScopeRef.current = null;
        todayRequestRef.current = null;
        reflectionScopeRef.current = null;
        reflectionRequestRef.current = null;
        reflectionLoadVersion.current++;
        editOriginalRef.current = null;
        setLoading(false);
        setRegenerating(false);
        setSavingEdit(false);
        setReflecting(false);
        setTodayWalk(null);
        setSavedReflection(null);
        setReflectionResponse(null);
        setEditingReflection(false);
        setEditText('');
        setContextText('');
        setSelectedMood(null);
        setRememberContext(false);
        setContextSaved(false);
        setCheckinError(null);
      }
    });
    return () => {
      listener.subscription.unsubscribe();
      todayScopeRef.current = null;
      todayRequestRef.current = null;
      editOriginalRef.current = null;
    };
  }, [profile?.id]);


  // Retire requests on navigation, a different reflection, or a replaced login.
  // The layout effect runs before the newly committed screen is interactive.
  useLayoutEffect(() => {
    const scope = {};
    reflectionScopeRef.current = todayScopeRef.current ? scope : null;
    setReflecting(false);
    setSavingEdit(false);
    const { data: subscription } = supabase.auth.onAuthStateChange((event, session) => {
      const request = reflectionRequestRef.current;
      if (request?.scope !== scope) return;
      if (event === 'SIGNED_OUT' || !session || session.user.id !== profile?.id ||
          (request.login && !request.login(session))) {
        reflectionRequestRef.current = null;
        reflectionLoadVersion.current++;
        setReflecting(false);
        setSavingEdit(false);
      }
    });
    return () => {
      subscription.subscription.unsubscribe();
      reflectionScopeRef.current = null;
      reflectionRequestRef.current = null;
    };
  }, [profile?.id, todayWalk?.id, todayWalk?.passage_reference,
      savedReflection?.id, savedReflection?.body, language]);

  const activeTranslation: BibleTranslation = typeof localStorage !== 'undefined' && localStorage.getItem('solapath_translation') === 'RV1909' ? 'RV1909' : 'WEB';
  const passageReference = todayWalk?.passage_reference;
  const currentScripture = scripture?.reference === passageReference && scripture?.translation === activeTranslation
    ? scripture : null;
  const scriptureText = currentScripture?.text ?? null;
  const scriptureLoading = Boolean(passageReference) && currentScripture === null;
  const heroVerses = currentScripture?.preview;
  const heroLoading = passageReference ? scriptureLoading : loading;

function localizeReference(ref: string, translation: string): string {
  const verseParts = ref.match(/^(.+?)\s+(\d+):(\d+)(?:[\u2013-](\d+))?/);
  if (verseParts) {
    const book = verseParts[1];
    const chapter = verseParts[2];
    const verseStart = verseParts[3];
    const verseEnd = verseParts[4];
    const displayBook = getBookDisplayName(book, translation);
    if (verseEnd) {
      return `${displayBook} ${chapter}:${verseStart}\u2013${verseEnd}`;
    }
    return `${displayBook} ${chapter}:${verseStart}`;
  }
  const chapterParts = ref.match(/^(.+?)\s+(\d+)$/);
  if (chapterParts) {
    const book = chapterParts[1];
    const chapter = chapterParts[2];
    const displayBook = getBookDisplayName(book, translation);
    return `${displayBook} ${chapter}`;
  }
  return ref;
}

  const loadOrCreateTodayWalkRef = useRef(loadOrCreateTodayWalk);
  useEffect(() => {
    loadOrCreateTodayWalkRef.current = loadOrCreateTodayWalk;
  });

  useEffect(() => {
    loadOrCreateTodayWalkRef.current();
  }, [profile?.id]);

  useLayoutEffect(() => {
    const owner = profile?.id;
    const walkId = todayWalk?.id;
    const walkPassage = todayWalk?.passage_reference;
    const version = ++reflectionLoadVersion.current;
    let active = true;
    const current = () => active && reflectionLoadVersion.current === version;
    setReflectionResponse(null);
    if (!owner || !walkId || !walkPassage ||
        savedReflection?.walk_id !== walkId || savedReflection?.user_id !== owner) {
      setSavedReflection(null);
    }
    if (!owner || !walkId || !walkPassage) {
      setReflectionError(null);
      return;
    }
    async function hydrate() {
      try {
        const login = await confirmAskLogin(owner!);
        if (!current()) return;
        const existing = await loadWalkReflection(walkId!, owner!);
        await confirmAskLogin(owner!, login);
        if (!current()) return;
        const ai = existing?.ai_response;
        const matches = ai?.passage_reference === walkPassage &&
          ai?.response_language === language;
        // Ignore stale passage/language responses locally. Merely opening
        // Today must never erase another device's saved answer.
        setSavedReflection(existing);
        setReflectionResponse(matches && ai?.structured
          ? ai.structured as StructuredTheologicalResponse : null);
      } catch { /* Never turn an unavailable read into a database write. */ }
    }
    void hydrate();
    return () => { active = false; };
  }, [profile?.id, todayWalk?.id, todayWalk?.passage_reference, activeTranslation, language]);

  useLayoutEffect(() => {
    const el = heroScriptureRef.current;
    if (!el || !heroVerses || heroVerses.length < 2 || !heroShowsTwo) return;
    if (el.scrollHeight - el.clientHeight > 1) setHeroShowsTwo(false);
  }, [heroVerses, heroShowsTwo]);

  useEffect(() => {
    if (!passageReference) return;
    let active = true;
    setHeroShowsTwo(true);
    const saveScripture = (verses: { text: string }[]) => {
      if (!active) return;
      const texts = verses.map(({ text }) => text);
      setScripture({
        reference: passageReference,
        translation: activeTranslation,
        text: texts.join(' ') || null,
        preview: texts.slice(0, 2).filter(Boolean),
      });
    };
    const verseParts = passageReference.match(/^(.+?)\s+(\d+):(\d+)(?:[–-](\d+))?/);
    const chapterParts = passageReference.match(/^(.+?)\s+(\d+)$/);
    if (verseParts) {
      const book = verseParts[1];
      const chapter = parseInt(verseParts[2]);
      const verseStart = parseInt(verseParts[3]);
      const verseEnd = verseParts[4] ? parseInt(verseParts[4]) : verseStart;
      fetchVerses(book, chapter, verseStart, verseEnd, activeTranslation)
        .then(({ verses }) => saveScripture(verses))
        .catch(() => saveScripture([]));
    } else if (chapterParts) {
      const [, book, chapter] = chapterParts;
      fetchChapter(book, parseInt(chapter), activeTranslation)
        .then(({ verses }) => saveScripture(verses))
        .catch(() => saveScripture([]));
    } else {
      saveScripture([]);
    }
    return () => { active = false; };
  }, [passageReference, activeTranslation]);

  function localDateKey(d: Date): string {
    const y = d.getFullYear();
    const m = String(d.getMonth() + 1).padStart(2, '0');
    const day = String(d.getDate()).padStart(2, '0');
    return `${y}-${m}-${day}`;
  }

  async function recommendTodayWalk(guard: TodayOwnership, mood: string | null, context: string | null) {
    const memoryOn = await readTodayMemoryPreference(guard);
    const recentWalks = memoryOn ? await readRecentTodayWalks(guard) : [];
    const rec = await recommendWalk(profile, recentWalks, new Date(), context, mood, memoryOn);
    await guard.confirm();
    return rec;
  }

  // Pull-to-refresh and opening Today share the same single-flight guard.
  async function fetchTodayWalk() {
    const owner = profile?.id;
    const scope = todayScopeRef.current;
    if (!owner || !scope || todayRequestRef.current || reflectionRequestRef.current || editOriginalRef.current) {
      if (!owner) setLoading(false);
      return;
    }
    const request: TodayRequest = { scope };
    todayRequestRef.current = request;
    const current = () => todayScopeRef.current === scope && todayRequestRef.current === request;
    const guard = todayOwnership(owner, request, current);
    setLoading(true);
    setWalkError(null);
    try {
      const date = localDateKey(new Date());
      let walk = await readTodayWalk(date, guard);
      if (!walk) {
        const rec = await recommendTodayWalk(guard, selectedMood, contextText || null);
        walk = await createTodayWalk(date, rec, guard);
        if (current()) setWalkReason(rec.reason);
      }
      if (current()) {
        setTodayWalk(walk);
      }
    } catch {
      if (current()) setWalkError(language === 'es'
        ? 'No se pudo confirmar la lectura de hoy. Recarga e inténtalo de nuevo.'
        : 'Could not confirm today’s walk. Reload and try again.');
    } finally {
      if (current()) {
        todayRequestRef.current = null;
        setLoading(false);
      }
    }
  }

  async function loadOrCreateTodayWalk() {
    await fetchTodayWalk();
  }

  async function updateWalkRecommendation(guard: TodayOwnership, mood: string, context: string,
    walk: Walk | null, current: () => boolean) {
    const rec = await recommendTodayWalk(guard, mood, context || null);
    if (!current()) return;
    setWalkReason(rec.reason);
    if (walk) {
      if (walk.user_id !== guard.owner) throw new Error('today_unconfirmed');
      // A reflection on any row protects the passage. Failed read must not
      // unlock it; started/completed walks are never rewritten here.
      if (walk.status !== 'pending' || await isWalkPassageLocked(walk.id, guard)) return;
      const updated = await updateTodayWalk(walk, rec, guard);
      if (current()) setTodayWalk(updated);
    } else {
      const date = localDateKey(new Date());
      const existing = await readTodayWalk(date, guard);
      const created = existing ?? await createTodayWalk(date, rec, guard);
      if (current()) setTodayWalk(created);
    }
  }

  async function saveCheckin() {
    const owner = profile?.id;
    const scope = todayScopeRef.current;
    if (!selectedMood || !owner || !scope || todayRequestRef.current ||
        reflectionRequestRef.current || editingReflection || checkinUnconfirmedRef.current || checkinCommittedRef.current) return;
    const walk = todayWalk;
    if (walk && walk.user_id !== owner) return;
    const request: TodayRequest = { scope };
    todayRequestRef.current = request;
    const current = () => todayScopeRef.current === scope && todayRequestRef.current === request;
    const guard = todayOwnership(owner, request, current);
    const body = contextText.trim();
    let primaryAttempted = false;
    let primarySaved = false;
    let optionalIncomplete = false;
    vibrate(10);
    setRegenerating(true);
    setCheckinError(null);
    try {
      // Consent to remember is evaluated freshly, not from a profile prop.
      const shouldRemember = Boolean(rememberContext && body && await readTodayMemoryPreference(guard));
      if (rememberContext && body && !shouldRemember) optionalIncomplete = true;
      await guard.confirm();
      primaryAttempted = true;
      await storeTodayCheckin({
        mood: selectedMood,
        context_text: body || null,
        remember_context: shouldRemember,
      }, guard);
      primarySaved = true;
      if (!current()) return;
      checkinCommittedRef.current = true;
      setContextSaved(true);

      // Optional saves must not cause the primary check-in to be submitted again.
      if (shouldRemember && !(await storeTodayMemory(body, guard))) optionalIncomplete = true;
      if (walk && isSubstantiveReflection(body)) {
        const saved = await saveUserReflection(walk.id, body, guard);
        if (current() && saved) {
          reflectionLoadVersion.current++;
          setSavedReflection(saved);
          setReflectionResponse(null);
        }
      }
      await updateWalkRecommendation(guard, selectedMood, body, walk, current);
      if (current() && optionalIncomplete) setCheckinError(language === 'es'
        ? 'Registro guardado. No se confirmó que se recordara el contexto.'
        : 'Check-in saved. Remembering this context was not confirmed.');
    } catch {
      if (!current()) return;
      if (primarySaved) {
        setCheckinError(language === 'es'
          ? 'Registro guardado. No se confirmó el resto de los cambios. No vuelvas a enviar el registro.'
          : 'Check-in saved. Remaining changes could not be confirmed. Do not submit the check-in again.');
      } else if (primaryAttempted) {
        checkinUnconfirmedRef.current = true;
        setCheckinUnconfirmed(true);
        setCheckinError(language === 'es'
          ? 'No se confirmó el registro. Puede haberse guardado. No lo envíes de nuevo solo para comprobarlo.'
          : 'Check-in not confirmed. It may have been saved. Do not submit it again just to check.');
      } else {
        setCheckinError(language === 'es'
          ? 'No se envió el registro. Comprueba tu sesión antes de intentarlo de nuevo.'
          : 'Check-in was not sent. Check your session before trying again.');
      }
    } finally {
      if (current()) {
        todayRequestRef.current = null;
        setRegenerating(false);
      }
    }
  }

  // ============================================================
  // Reflection Intelligence (Build 78)
  // AI is the servant. Scripture is the authority.
  // ============================================================
  async function handleReflectWithSolapath() {
    const owner = profile?.id;
    const saved = savedReflection;
    const scope = reflectionScopeRef.current;
    if (!todayWalk || !hasSavedReflection || !saved || !owner || !scope || !todayScopeRef.current ||
        reflectionRequestRef.current || todayRequestRef.current || editingReflection || savingEdit) return;
    if (saved.walk_id !== todayWalk.id || saved.user_id !== owner) {
      setReflectionError(reflLang === 'es'
        ? 'La reflexión guardada no coincide con el walk de hoy. Recarga e inténtalo de nuevo.'
        : 'The saved reflection does not match today’s walk. Please reload and try again.');
      return;
    }
    const request: ReflectionRequest = { scope };
    reflectionRequestRef.current = request;
    reflectionLoadVersion.current++;
    const current = () => reflectionRequestRef.current === request && reflectionScopeRef.current === scope;
    const confirm = async () => {
      if (!current()) return false;
      request.login = await confirmAskLogin(owner, request.login);
      return current();
    };
    try {
      // Lock before consent, not after it. Pin the same login across both requests.
      if (!(await confirm()) || !(await ensureAiConsent(confirm)) || !(await confirm())) return;
      const turnLogin = request.login!;
      vibrate(12);
      setReflecting(true);
      setReflectionError(null);
      setReflectionResponse(null);
      const ctx: ReflectionContext = {
        passageReference: todayWalk.passage_reference,
        passageText: scriptureText,
        readingObjective: localizeReadingObjective(todayWalk.reading_objective ?? '', reflLang),
        observationPrompt: localizeObservationPrompt(todayWalk.observation_prompt, reflLang),
        reflectionQuestion: null,
      };
      const result = await generateReflectionResponse({
        reflection: saved.body,
        context: ctx,
        profile,
        theologicalDepth: profile?.theological_depth || 'simple',
        responseLanguage: language,
        turnLogin,
        stillCurrent: current,
      });
      if (!current()) return;
      const persisted = await saveReflectionAndResponse(saved, owner, result, ctx, language, turnLogin, current);
      if (!current()) return;
      reflectionLoadVersion.current++;
      setSavedReflection(persisted);
      setReflectionResponse(result.response);
      requestAnimationFrame(() => {
        if (reflectionScopeRef.current === scope) {
          reflectionSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
        }
      });
    } catch (err) {
      if (current()) {
        // A sent request may count even if its answer cannot be attached.
        const changed = err instanceof Error && err.message === 'account_changed';
        setReflectionError(changed
          ? (reflLang === 'es' ? 'La sesión cambió. Revisa Membresía antes de volver a intentarlo.'
            : 'Your session changed. Check Membership before trying again.')
          : err instanceof Error ? err.message : (reflLang === 'es'
            ? 'No se pudo confirmar la reflexión. Revisa Membresía antes de volver a intentarlo.'
            : 'Could not confirm the reflection. Check Membership before trying again.'));
      }
    } finally {
      if (current()) {
        reflectionRequestRef.current = null;
        setReflecting(false);
      }
    }
  }

  function handleRetryReflection() {
    setReflectionError(null);
    handleReflectWithSolapath();
  }

  function handleContinueInAsk() {
    if (!todayWalk || !reflectionResponse || !onContinueInAsk || !todayScopeRef.current || savedReflection?.user_id !== profile?.id || savedReflection?.walk_id !== todayWalk.id) return;
    vibrate(10);
    const handoff: AskHandoffContext = {
      passageReference: todayWalk.passage_reference,
      userReflection: savedReflectionBody,
      priorResponseSummary: reflectionResponse.answer_summary,
      language,
    };
    onContinueInAsk(handoff);
  }

  function handleStartEditReflection() {
    if (!hasSavedReflection || !savedReflection || !todayWalk || !todayScopeRef.current ||
        savedReflection.user_id !== profile?.id || savedReflection.walk_id !== todayWalk.id ||
        reflectionRequestRef.current || todayRequestRef.current) return;
    reflectionLoadVersion.current++;
    editOriginalRef.current = savedReflection;
    vibrate(8);
    setEditText(savedReflectionBody);
    setEditingReflection(true);
  }

  function handleCancelEdit() {
    if (reflectionRequestRef.current) return;
    editOriginalRef.current = null;
    vibrate(6);
    setEditingReflection(false);
    setEditText('');
  }

  async function handleSaveEditedReflection() {
    const owner = profile?.id;
    const original = editOriginalRef.current;
    const scope = reflectionScopeRef.current;
    if (!owner || !scope || !todayScopeRef.current || !todayWalk || !isSubstantiveReflection(editText) ||
        reflectionRequestRef.current || todayRequestRef.current) return;
    if (!original || original.user_id !== owner || original.walk_id !== todayWalk.id ||
        savedReflection?.id !== original.id || savedReflection.body !== original.body) {
      setReflectionError(reflLang === 'es'
        ? 'La reflexión cambió. Copia tu borrador y recarga antes de editar.'
        : 'The saved reflection changed. Copy your draft and reload before editing.');
      return;
    }
    const request: ReflectionRequest = { scope };
    reflectionRequestRef.current = request;
    reflectionLoadVersion.current++;
    const current = () => reflectionScopeRef.current === scope && reflectionRequestRef.current === request;
    const guard = todayOwnership(owner, request, current);
    vibrate(10);
    setSavingEdit(true);
    setReflectionError(null);
    try {
      const verified = await updateUserReflectionById(original, editText, guard);
      if (!current()) return;
      reflectionLoadVersion.current++;
      editOriginalRef.current = null;
      setSavedReflection(verified);
      // Never reuse the previous answer after changing the authored body,
      // or display a response for another passage or language.
      const ai = verified.ai_response;
      setReflectionResponse(verified.body === original.body &&
        ai?.passage_reference === todayWalk.passage_reference && ai.response_language === language
        && ai.structured ? ai.structured as StructuredTheologicalResponse : null);
      setEditingReflection(false);
      setEditText('');
      requestAnimationFrame(() => {
        if (reflectionScopeRef.current === scope) reflectionSectionRef.current?.scrollIntoView({ behavior: 'smooth', block: 'start' });
      });
    } catch {
      if (current()) setReflectionError(reflLang === 'es'
        ? 'No se confirmó la edición. Copia tu borrador y recarga antes de intentarlo de nuevo.'
        : 'The edit was not confirmed. Copy your draft and reload before trying again.');
    } finally {
      if (current()) {
        reflectionRequestRef.current = null;
        setSavingEdit(false);
      }
    }
  }

  function handleStartWalk() {
    if (!todayWalk) return;
    vibrate(15);
    onStartWalk(todayWalk);
  }

  function handleDiveDeeper() {
    if (!todayWalk) return;
    vibrate(10);
    onReadInApp(todayWalk);
  }

  useEffect(() => {
    if (!Capacitor.isNativePlatform()) return;
    const handles: Array<() => void> = [];
    (async () => {
      try {
        const { Keyboard } = await import('@capacitor/keyboard');
        const willShow = await Keyboard.addListener('keyboardWillShow', (info: { keyboardHeight: number }) => {
          setKeyboardHeight(info.keyboardHeight);
          if (contextFocusedRef.current) {
            requestAnimationFrame(() => {
              const el = contextInteractionRef.current;
              if (!el) return;
              const vv = window.visualViewport;
              const viewportHeight = vv ? vv.height : window.innerHeight;
              const keyboardTop = viewportHeight - info.keyboardHeight;
              const rect = el.getBoundingClientRect();
              const wrapperBottom = rect.bottom;
              const safeMargin = 20;
              if (wrapperBottom > keyboardTop - safeMargin) {
                const scrollDelta = wrapperBottom - (keyboardTop - safeMargin);
                window.scrollBy({ top: scrollDelta, behavior: 'smooth' });
              }
            });
          }
        });
        const didShow = await Keyboard.addListener('keyboardDidShow', (info: { keyboardHeight: number }) => {
          if (contextFocusedRef.current) {
            requestAnimationFrame(() => {
              const el = contextInteractionRef.current;
              if (!el) return;
              const vv = window.visualViewport;
              const viewportHeight = vv ? vv.height : window.innerHeight;
              const keyboardTop = viewportHeight - info.keyboardHeight;
              const rect = el.getBoundingClientRect();
              const wrapperBottom = rect.bottom;
              const safeMargin = 20;
              if (wrapperBottom > keyboardTop - safeMargin) {
                const scrollDelta = wrapperBottom - (keyboardTop - safeMargin);
                window.scrollBy({ top: scrollDelta, behavior: 'smooth' });
              }
            });
          }
        });
        const willHide = await Keyboard.addListener('keyboardWillHide', () => {
          setKeyboardHeight(0);
        });
        handles.push(() => willShow.remove());
        handles.push(() => didShow.remove());
        handles.push(() => willHide.remove());
      } catch { /* non-critical */ }
    })();
    return () => { handles.forEach((h) => h()); };
  }, []);

  function handleContextFocus() {
    contextFocusedRef.current = true;
  }

  function handleContextBlur() {
    contextFocusedRef.current = false;
  }

  const name = profile?.display_name;
  const availableTime = profile?.available_time_minutes ?? 7;

  // Reflection Intelligence and UI copy follow the app language. The Bible
  // translation is independent and controls Scripture text only.
  const reflLang = language;
  const reflStrings = {
    reflectAction: reflLang === 'es' ? 'Reflexionar con SOLAPATH' : 'Reflect with SOLAPATH',
    continueInAsk: reflLang === 'es' ? 'Continuar en Preguntar' : 'Continue in Ask',
    thinking: reflLang === 'es' ? 'Reflexionando…' : 'Reflecting…',
    errorRetry: reflLang === 'es' ? 'Reintentar' : 'Retry',
    yourReflection: reflLang === 'es' ? 'Tu reflexión' : 'Your reflection',
    solapathReflection: reflLang === 'es' ? 'Reflexión de SOLAPATH' : 'SOLAPATH reflection',
    passageAnchor: reflLang === 'es' ? 'Pasaje de hoy' : 'Today\'s passage',
    editReflection: reflLang === 'es' ? 'Editar reflexión' : 'Edit reflection',
    cancel: reflLang === 'es' ? 'Cancelar' : 'Cancel',
    save: reflLang === 'es' ? 'Guardar' : 'Save',
    editPlaceholder: reflLang === 'es' ? 'Reescribe tu reflexión...' : 'Rewrite your reflection...',
  };
  const copy = getTodayCopy(reflLang);
  const greeting = copy.greeting(new Date().getHours());

  // Canonical visibility derives from the persisted reflection row, not the
  // transient textarea. This keeps the Reflect action and saved reflection
  // visible after Save, across rerenders, and after force-close/reopen.
  const savedReflectionBody = savedReflection?.body ?? '';
  const hasSavedReflection = isSubstantiveReflection(savedReflectionBody);
  const hasQuestion = hasSavedReflection && reflectionContainsQuestion(savedReflectionBody);

  return (
    <div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col overflow-hidden">
      <PullToRefresh onRefresh={fetchTodayWalk} className="flex-1 min-h-0 nav-safe-padding">
      <header className="relative z-10 flex items-start justify-between px-6 pt-10 pb-6 safe-top">
        <div>
          <p className="font-serif text-xl italic text-ivory-200 animate-fade-in-down">{greeting}{name ? `, ${name}` : ''}</p>
          <h1 className="mt-2 max-w-[260px] font-serif text-5xl font-medium leading-[0.92] tracking-tight text-ivory-50 animate-fade-in-up">
            {copy.titleLines[0]}<br />{copy.titleLines[1]}
          </h1>
        </div>
        <button
          type="button"
          onClick={() => { vibrate(6); onOpenProfile(); }}
          aria-label={language === 'es'
            ? (name ? `Abrir el perfil de ${name}` : 'Abrir tu perfil')
            : (name ? `Open ${name}'s profile` : 'Open your profile')}
          className="mt-1 flex h-11 w-11 items-center justify-center rounded-full border-2 border-gold-400/60 bg-ink-850 text-lg font-serif text-gold-200 shadow-md transition-transform duration-200 active:scale-95 hover:border-gold-300 no-tap-highlight"
        >
          {(name || 'S').charAt(0).toUpperCase()}
        </button>
      </header>

      <section className="relative h-[440px] overflow-hidden animate-fade-in-up">
        <img
          src="/assets/solapath-scenic-hero.png"
          alt=""
          aria-hidden="true"
          className="absolute inset-0 h-full w-full object-cover object-center"
        />
        <div className="absolute inset-0 bg-gradient-to-b from-ink-950/30 via-ink-950/15 to-ink-950/40" />
        <div className="absolute inset-x-0 bottom-0 h-[260px] bg-gradient-to-t from-ink-950/95 via-ink-950/55 to-transparent" />
        <div className="absolute inset-x-0 bottom-0 flex flex-col px-6 pb-6">
          <div ref={heroScriptureRef} className="max-h-[200px] overflow-hidden">
            {!heroVerses?.length ? (
              <p role="status" className="max-w-[300px] font-serif text-lg leading-[1.45] text-ivory-300 italic">
                {heroLoading ? copy.loadingScripture : copy.scriptureUnavailable}
              </p>
            ) : (
              <blockquote className="font-serif text-[1.15rem] leading-[1.45] text-ivory-50 font-medium italic drop-shadow-[0_1px_3px_rgba(31,27,22,0.5)]">
                “{(heroShowsTwo ? heroVerses : heroVerses.slice(0, 1)).join(' ')}”
              </blockquote>
            )}
          </div>
          {todayWalk?.passage_reference && (
            <p className="mt-3 font-serif text-[0.95rem] not-italic text-gold-300 tracking-wide font-medium drop-shadow-[0_1px_2px_rgba(31,27,22,0.4)]">
              {localizeReference(todayWalk.passage_reference, activeTranslation)}
            </p>
          )}
        </div>
      </section>

      {profile && onDiscover && <div className="px-5 mt-5"><JourneyDiscoveryCard key={profile.id} profile={profile} onOpen={onDiscover}/></div>}
      <section id="today-walk-start" className="relative z-20 mt-8 px-5 animate-fade-in-up" style={{ animationDelay: '0.3s' }}>
        <div className="flex items-center gap-2 mb-3 px-1">
          <BookOpen size={15} className="text-gold-500" />
          <p className="text-xs uppercase tracking-[0.18em] text-ivory-400 font-medium">{copy.readingLabel}</p>
        </div>

        {loading || regenerating ? (
          <div className="premium-card p-6 flex items-center gap-3">
            <Loader2 size={20} className="text-gold-400 animate-spin" />
            <p className="text-ivory-500 text-sm italic">
              {regenerating ? copy.findingScripture : copy.loadingWalk}
            </p>
          </div>
        ) : todayWalk ? (
          <div className="premium-card bg-ink-900 p-5 overflow-hidden relative border border-ink-700/60 shadow-lg shadow-ink-950/20">
            <div className="absolute -top-12 -right-12 w-40 h-40 rounded-full bg-gold-500/5 blur-3xl" />

            <div className="relative">
              <div className="flex items-center gap-2 mb-1">
                <BookOpen size={16} className="text-gold-400" />
                <p className="text-xs uppercase tracking-[0.2em] text-gold-400/80 font-medium">
                  {copy.openBible}
                </p>
              </div>

              <h3 className="font-serif text-3xl text-ivory-50 mt-3 mb-1 tracking-tight">
                {localizeReference(todayWalk.passage_reference, activeTranslation)}
              </h3>

              <div className="flex items-center gap-1.5 text-ivory-500 text-sm mb-4">
                <Clock size={13} />
                <span>{copy.minutes(todayWalk.estimated_minutes)}</span>
                {todayWalk.estimated_minutes !== availableTime && (
                  <span className="text-ivory-600 ml-1">{copy.adaptedToTime}</span>
                )}
              </div>

              <p className="text-ivory-300 text-sm leading-relaxed mb-4">
                {localizeReadingObjective(todayWalk.reading_objective ?? '', reflLang)}
              </p>

              {scriptureLoading ? (
                <div className="flex items-center gap-2 mb-4 px-3 py-3 rounded-xl bg-ink-850/60 border border-ink-700/40">
                  <Loader2 size={14} className="text-gold-400/60 animate-spin" />
                  <p className="text-ivory-400 text-xs italic">{copy.loadingScripture}</p>
                </div>
              ) : scriptureText ? (
                <div className="mb-4 px-3 py-3 rounded-xl bg-ink-850/60 border border-gold-500/20">
                  <p className="font-serif text-[15px] leading-[1.7] text-ivory-100 italic">
                    {scriptureText}
                  </p>
                  <p className="text-gold-400/70 text-[10px] uppercase tracking-wider mt-2">{activeTranslation}</p>
                </div>
              ) : null}

              {walkReason && (
                <div className="flex items-start gap-2 mb-4 px-3 py-2 rounded-xl bg-ink-800/40 border border-ink-700/30">
                  <Info size={12} className="text-gold-400/60 shrink-0 mt-0.5" />
                  <p className="text-ivory-500 text-xs leading-relaxed">{localizeWalkReason(walkReason, reflLang)}</p>
                </div>
              )}

              <div className="flex flex-col gap-2.5">
                <button onClick={handleStartWalk} className="btn-primary w-full">
                  <BookOpen size={18} />
                  {copy.openingBible}
                </button>
                <button onClick={handleDiveDeeper} className="btn-secondary w-full">
                  {copy.diveDeeper}
                  <ChevronRight size={16} />
                </button>
              </div>
            </div>
          </div>
        ) : walkError ? (
          <div className="premium-card p-6 text-center">
            <p className="text-ivory-400 text-sm">{walkError}</p>
            <button onClick={() => loadOrCreateTodayWalk()} className="btn-secondary mt-3 text-sm">
              {copy.tryAgain}
            </button>
          </div>
        ) : (
          <div className="premium-card p-6 text-center">
            <p className="text-ivory-400 text-sm">{copy.noWalk}</p>
          </div>
        )}
      </section>

      <section className="px-6 mt-10 animate-fade-in-up" style={{ animationDelay: '0.4s', paddingBottom: keyboardHeight > 0 ? `calc(${keyboardHeight}px + env(safe-area-inset-bottom, 0px) + 20px)` : undefined, transition: 'padding-bottom 0.25s ease-out' }}>
        <h2 className="font-serif text-3xl text-ivory-50 leading-tight mb-5">
          {copy.arriving}
        </h2>
        <div className="grid grid-cols-4 gap-2">
          {moods.map((mood) => (
            <FeelingChip
              key={mood.id}
              emoji={mood.emoji}
              label={copy.moods[mood.id]}
              selected={selectedMood === mood.id}
              onSelect={() => { if (todayRequestRef.current || checkinUnconfirmedRef.current) return; checkinCommittedRef.current = false; setSelectedMood(mood.id); setContextText(''); setContextSaved(false); setCheckinError(null); setRememberContext(false); }}
            />
          ))}
        </div>
        {selectedMood && !contextSaved && (
          <div ref={contextInteractionRef} className="mt-4 animate-fade-in-up">
            <textarea ref={contextTextareaRef} autoFocus value={contextText} disabled={regenerating} onChange={(e) => { if (!todayRequestRef.current) setContextText(e.target.value); }} onFocus={handleContextFocus} onBlur={handleContextBlur} placeholder={copy.contextPlaceholder} className="input-field min-h-[80px] resize-none text-sm" />
            <div className="flex items-center gap-3 mt-3">
              <div className="flex items-center gap-2"><Lock size={12} className="text-ivory-600" /><button disabled={regenerating || checkinUnconfirmed} onClick={() => { if (todayRequestRef.current || checkinUnconfirmedRef.current) return; vibrate(6); setRememberContext(!rememberContext); }} className={`relative w-11 h-6 rounded-full transition-all duration-300 shrink-0 ${rememberContext ? 'bg-gold-500/40' : 'bg-ink-700'}`}><span className={`absolute top-0.5 w-5 h-5 rounded-full bg-ivory-100 transition-all duration-300 ${rememberContext ? 'left-[22px]' : 'left-0.5'}`} /></button></div>
              <p className="text-ivory-600 text-xs">{rememberContext ? copy.rememberOn : copy.rememberOff}</p>
              <div className="flex-1" /><button onClick={saveCheckin} disabled={regenerating || checkinUnconfirmed} className="btn-secondary px-4 py-2.5 text-sm disabled:opacity-40">{regenerating ? <span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" />{copy.findingScriptureInline}</span> : contextSaved ? copy.saved : copy.save}</button>
            </div>
          </div>
        )}
        {checkinError && <p role="status" className="mt-3 text-ivory-300 text-sm">{checkinError}</p>}
        {contextSaved && !checkinError && <p role="status" className="mt-3 text-ivory-300 text-sm">{copy.saved}</p>}
      </section>

      {/* ============================================================ */}
      {/* Reflection Intelligence (Build 78)                           */}
      {/* AI is the servant. Scripture is the authority.              */}
      {/* Visibility keys off the persisted savedReflection row, not  */}
      {/* the transient textarea, so it survives Save/rerender/reload.*/}
      {/* ============================================================ */}
      {hasSavedReflection && (
        <section ref={reflectionSectionRef} className="px-6 mt-8 animate-fade-in-up">
          {/* Edit mode — rewrite or replace the saved reflection */}
          {editingReflection && (
            <div className="premium-card p-5 mb-4">
              <p className="text-[10px] uppercase tracking-[0.18em] text-ivory-600 font-medium mb-3">
                {reflStrings.editReflection}
              </p>
              <textarea
                autoFocus
                value={editText}
                onChange={(e) => setEditText(e.target.value)}
                placeholder={reflStrings.editPlaceholder}
                className="input-field min-h-[100px] resize-none text-sm"
              />
              <div className="flex items-center gap-3 mt-3">
                <button
                  type="button"
                  onClick={handleCancelEdit}
                  disabled={savingEdit}
                  className="btn-secondary px-4 py-2.5 text-sm disabled:opacity-40"
                >
                  <X size={14} />
                  {reflStrings.cancel}
                </button>
                <div className="flex-1" />
                <button
                  type="button"
                  onClick={handleSaveEditedReflection}
                  disabled={savingEdit || !isSubstantiveReflection(editText)}
                  className="btn-primary px-4 py-2.5 text-sm disabled:opacity-40"
                >
                  {savingEdit ? (
                    <span className="flex items-center gap-2"><Loader2 size={14} className="animate-spin" />{reflStrings.save}</span>
                  ) : reflStrings.save}
                </button>
              </div>
            </div>
          )}

          {/* Reflect with SOLAPATH — subtle, intentional activation */}
          {!editingReflection && !reflectionResponse && !reflecting && (
            <button
              onClick={handleReflectWithSolapath}
              className="w-full premium-card p-4 flex items-center gap-3 text-left no-tap-highlight hover:border-gold-500/40 transition-all duration-300 group"
            >
              <div className="w-10 h-10 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
                <Sparkles size={17} className="text-gold-300" />
              </div>
              <div className="flex-1">
                <p className="text-ivory-100 font-medium text-sm">{reflStrings.reflectAction}</p>
                <p className="text-ivory-600 text-xs mt-0.5">
                  {hasQuestion
                    ? (reflLang === 'es' ? 'SOLAPATH puede ayudarte con esta pregunta.' : 'SOLAPATH can help with your question.')
                    : (reflLang === 'es' ? 'Una reflexión anclada en el pasaje de hoy.' : 'A reflection anchored in today\'s passage.')}
                </p>
              </div>
              <ChevronRight size={16} className="text-ivory-600 group-hover:text-gold-300 transition-colors shrink-0" />
            </button>
          )}

          {/* Edit reflection — available whenever a saved reflection is shown
              and no SOLAPATH response is on screen, so the user can revise
              before reflecting. Also reachable from the user-reflection card
              when a response is present. */}
          {!editingReflection && !reflectionResponse && !reflecting && (
            <button
              onClick={handleStartEditReflection}
              className="mt-2 w-full flex items-center justify-center gap-1.5 text-ivory-500 hover:text-gold-300 transition-colors no-tap-highlight text-xs"
            >
              <Pencil size={12} />
              {reflStrings.editReflection}
            </button>
          )}

          {/* Loading — quiet SOLAPATH treatment, no provider/model names */}
          {!editingReflection && reflecting && (
            <div className="premium-card p-5 flex items-center gap-3">
              <div className="w-9 h-9 rounded-xl bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
                <Loader2 size={16} className="text-gold-300 animate-spin" />
              </div>
              <p className="text-ivory-400 text-sm italic">{reflStrings.thinking}</p>
            </div>
          )}

          {/* Failure — user's saved reflection stays safe, retry available */}
          {!editingReflection && reflectionError && !reflecting && (
            <div className="premium-card p-5">
              <p className="text-ivory-400 text-sm leading-relaxed mb-3">{reflectionError}</p>
              <button onClick={handleRetryReflection} className="btn-secondary text-sm">
                <RotateCw size={14} />
                {reflStrings.errorRetry}
              </button>
            </div>
          )}

          {/* Response — user reflection + SOLAPATH reflection, visually distinguished */}
          {!editingReflection && reflectionResponse && !reflecting && (
            <div className="flex flex-col gap-4">
              {/* User reflection */}
              <div className="premium-card p-5">
                <div className="flex items-start justify-between gap-3 mb-2">
                  <p className="text-[10px] uppercase tracking-[0.18em] text-ivory-600 font-medium">
                    {reflStrings.yourReflection}
                  </p>
                  <button
                    onClick={handleStartEditReflection}
                    className="flex items-center gap-1 text-[11px] text-ivory-500 hover:text-gold-300 transition-colors no-tap-highlight"
                  >
                    <Pencil size={11} />
                    {reflStrings.editReflection}
                  </button>
                </div>
                <p className="text-ivory-200 text-sm leading-relaxed font-serif italic">
                  “{savedReflectionBody}”
                </p>
              </div>

              {/* SOLAPATH reflection */}
              <div className="premium-card p-5 border-gold-500/20">
                <div className="flex items-center gap-2 mb-3">
                  <div className="w-7 h-7 rounded-lg bg-gold-500/10 border border-gold-500/20 flex items-center justify-center shrink-0">
                    <Sparkles size={13} className="text-gold-300" />
                  </div>
                  <p className="text-[10px] uppercase tracking-[0.18em] text-gold-400/80 font-medium">
                    {reflStrings.solapathReflection}
                  </p>
                </div>

                {/* Passage anchor label */}
                {todayWalk?.passage_reference && (
                  <p className="text-gold-300/80 text-xs mb-3 font-medium tracking-wide">
                    {reflStrings.passageAnchor}: {localizeReference(todayWalk.passage_reference, activeTranslation)}
                  </p>
                )}

                <p className="text-ivory-100 text-[15px] leading-[1.7] font-serif">
                  {reflectionResponse.answer_summary}
                </p>

                {/* Inline Scripture references in brass accents */}
                {reflectionResponse.inline_references && reflectionResponse.inline_references.length > 0 && (
                  <div className="mt-4 flex flex-wrap gap-1.5">
                    {reflectionResponse.inline_references.map((ref, i) => (
                      <span key={i} className="px-2 py-1 rounded-lg bg-gold-500/10 border border-gold-500/20 text-gold-200 text-[11px] font-medium">
                        {ref.display_text}
                      </span>
                    ))}
                  </div>
                )}

                {/* Continue in Ask — secondary action */}
                {onContinueInAsk && (
                  <button
                    onClick={handleContinueInAsk}
                    className="mt-5 w-full btn-secondary text-sm"
                  >
                    {reflStrings.continueInAsk}
                    <ArrowRight size={14} />
                  </button>
                )}
              </div>
            </div>
          )}
        </section>
      )}

      <section className="px-6 mt-8 animate-fade-in-up" style={{ animationDelay: '0.5s' }}>
        <div className="flex items-start gap-3 px-1">
          <div className="w-1 h-12 rounded-full bg-gradient-to-b from-gold-400/40 to-transparent shrink-0 mt-1" />
          <div>
            <p className="font-serif text-ivory-300 italic text-sm leading-relaxed">
              {copy.quote}
            </p>
            <p className="text-xs text-ivory-600 mt-1.5">{copy.quoteAttribution}</p>
          </div>
        </div>
      </section>
      </PullToRefresh>
      {consentDialog}
    </div>
  );
}
