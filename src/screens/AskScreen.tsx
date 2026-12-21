import { useState, useRef, useEffect, useCallback } from 'react';
import { Send, BookOpen, Scroll, Lightbulb, FileText, ShieldCheck, Check, AlertCircle, Heart, Hand, ShieldX, HelpCircle, UserCheck, Flag, X, Plus, Copy, ArrowUpRight, Share, ChevronLeft, Type, Settings, ThumbsUp, ThumbsDown, Sparkles, ChevronDown, ChevronRight } from 'lucide-react';
import { Capacitor } from '@capacitor/core';
import { confirmAskLogin, recentConversations, readConversation, startAskChat, saveTurn, changeConversation, isRestorableAskPayload } from '@/lib/ownedAskHistory';
import { supabase } from '@/lib/supabase';
import { vibrate } from '@/lib/utils';
import AuthorityLabel, { type AuthorityLevel } from '@/components/AuthorityLabel';
import SourceViewer from '@/components/SourceViewer';
import BiblicalBasis from '@/components/BiblicalBasis';
import MemoryProposalCard from '@/components/MemoryProposalCard';
import { fetchIntelligenceResponse, isMemoryEnabled } from '@/lib/intelligenceService';
import { useAiConsentGate } from '@/hooks/useAiConsentGate';
import { isAskHandoffContext, buildHandoffPrompt, isChildAskedHandoff, buildChildAskedPrompt, isSermonAskHandoff, buildSermonAskPrompt, type AskHandoffContext, type ChildAskedHandoff, type SermonAskHandoff } from '@/lib/askHandoff';
import type { AskIntent, Profile } from '@/lib/types';
import type { StructuredTheologicalResponse, VerificationState } from '@/lib/intelligenceTypes';
import ScriptureBlock from '@/components/ScriptureBlock';
import { parsePassageReference } from '@/lib/passageParser';
import { getBookDisplayName, type BibleTranslation } from '@/lib/bibleTypes';
import { MessageSquare, Archive, Trash2, Clock } from 'lucide-react';

const BOTTOM_NAV_HEIGHT = 72;

// ============================================================
// Ask UI Localization — follows active Bible translation
// ============================================================
const ASK_STRINGS = {
  en: {
    askLabel: 'Ask',
    prompt: "What's on your mind?",
    subtext: "Bring a question, passage, struggle, decision, or something you're trying to understand.",
    placeholder: "Write what's on your mind...",
    scriptureAuthority: 'Scripture is the authority.',
    send: 'Send',
    followUpPlaceholder: 'Ask a follow-up...',
    lookingThrough: 'Looking through Scripture...',
    back: 'Back',
    textSize: 'Text size',
    settings: 'Settings',
    newConversation: 'New Conversation',
    newChat: 'New Chat',
    chatHistory: 'Chat History',
    recent: 'Recent',
    biblicalBasis: 'Biblical Basis',
    sources: 'Sources',
    copy: 'Copy',
    copied: 'Copied',
    share: 'Share',
    openInBible: 'Open in Bible',
    reportConcern: 'Report Theological Concern',
    archive: 'Archive',
    delete: 'Delete',
    confirmDelete: 'Delete this conversation? This cannot be undone.',
    confirmArchive: 'Hide this conversation from recent chats?',
    historyFailed: 'Couldn’t load this chat history. Reopen History to try again.',
    historyInterrupted: 'Check the original chat and Membership before resending. An earlier request may have counted.',
    changeFailed: 'Couldn’t confirm the change. Reopen History to check before trying again.',
    questionFailed: 'Couldn’t confirm that your question was saved. Check History before sending again.',
    answerInterrupted: 'We couldn’t confirm your session. This request may count. Check Membership before sending it again.',
    answerFailed: 'Your answer is here, but we couldn’t confirm it was saved. Copy it before leaving this chat.',
    responseFailed: 'Couldn’t get a response. Please try again.',
    noConversations: 'No conversations yet.',
    letsBegin: "Let's Begin with Scripture",
    openingMyBible: "I'm Opening My Bible",
    scriptureIsStandard: 'Scripture is the Standard',
    connected: 'Connected',
    allSourcesVerified: 'All sources verified',
    someSourcesVerified: 'Some sources verified',
    sourcesUnavailable: 'Verified sources not currently available',
  },
  es: {
    askLabel: 'Preguntar',
    prompt: '¿Qué tienes en mente?',
    subtext: 'Trae una pregunta, un pasaje, una lucha, una decisión o algo que intentas entender.',
    placeholder: 'Escribe lo que tienes en mente...',
    scriptureAuthority: 'La Escritura es la autoridad.',
    send: 'Enviar',
    followUpPlaceholder: 'Haz una pregunta de seguimiento...',
    lookingThrough: 'Buscando en la Escritura...',
    back: 'Atrás',
    textSize: 'Tamaño de texto',
    settings: 'Configuración',
    newConversation: 'Nueva conversación',
    newChat: 'Nuevo chat',
    chatHistory: 'Historial',
    recent: 'Recientes',
    biblicalBasis: 'Base bíblica',
    sources: 'Fuentes',
    copy: 'Copiar',
    copied: 'Copiado',
    share: 'Compartir',
    openInBible: 'Abrir en la Biblia',
    reportConcern: 'Reportar preocupación teológica',
    archive: 'Archivar',
    delete: 'Eliminar',
    confirmDelete: '¿Eliminar esta conversación? Esto no se puede deshacer.',
    confirmArchive: '¿Ocultar esta conversación de los chats recientes?',
    historyFailed: 'No se pudo cargar el historial. Vuelve a abrir Historial para intentarlo de nuevo.',
    historyInterrupted: 'Revisa el chat original y Membresía antes de volver a enviar la pregunta. Es posible que se haya descontado una consulta anterior.',
    changeFailed: 'No se pudo confirmar el cambio. Vuelve a abrir Historial para comprobarlo antes de reintentar.',
    questionFailed: 'No se pudo confirmar que se guardó tu pregunta. Revisa el historial antes de volver a enviarla.',
    answerInterrupted: 'No pudimos confirmar tu sesión. La consulta podría contar para tu límite. Revisa Membresía antes de volver a enviarla.',
    answerFailed: 'Aquí tienes la respuesta, pero no se pudo confirmar que se guardó. Cópiala antes de salir del chat.',
    responseFailed: 'No se pudo obtener una respuesta. Inténtalo de nuevo.',
    noConversations: 'Aún no hay conversaciones.',
    letsBegin: 'Comencemos con la Escritura',
    openingMyBible: 'Estoy abriendo mi Biblia',
    scriptureIsStandard: 'La Escritura es el estándar',
    connected: 'Conectado',
    allSourcesVerified: 'Todas las fuentes verificadas',
    someSourcesVerified: 'Algunas fuentes verificadas',
    sourcesUnavailable: 'Fuentes verificadas no disponibles actualmente',
  },
} as const;

type AskLang = keyof typeof ASK_STRINGS;

function getAskLang(translation: BibleTranslation): AskLang {
  return translation === 'RV1909' ? 'es' : 'en';
}

function localizeRef(ref: string, translation: BibleTranslation): string {
  const parsed = parsePassageReference(ref);
  if (!parsed || parsed.verseStart === null) return ref;
  const bookName = getBookDisplayName(parsed.book, translation);
  if (parsed.verseStart === parsed.verseEnd) {
    return `${bookName} ${parsed.chapter}:${parsed.verseStart}`;
  }
  return `${bookName} ${parsed.chapter}:${parsed.verseStart}\u2013${parsed.verseEnd}`;
}

const SCRIPTURE_REF_REGEX = /((?:1|2|3|I|II|III)\s)?(?:Genesis|Exodus|Leviticus|Numbers|Deuteronomy|Joshua|Judges|Ruth|Samuel|Kings|Chronicles|Ezra|Nehemiah|Esther|Job|Psalm|Psalms|Proverbs|Ecclesiastes|Song of Solomon|Song|Isaiah|Jeremiah|Lamentations|Ezekiel|Daniel|Hosea|Joel|Amos|Obadiah|Jonah|Micah|Nahum|Habakkuk|Zephaniah|Haggai|Zechariah|Malachi|Matthew|Mark|Luke|John|Acts|Romans|Corinthians|Galatians|Ephesians|Philippians|Colossians|Thessalonians|Timothy|Titus|Philemon|Hebrews|James|Peter|Jude|Revelation|Génesis|Éxodo|Levítico|Números|Deuteronomio|Josué|Jueces|Rut|Samuel|Reyes|Crónicas|Esdras|Nehemías|Ester|Job|Salmos|Proverbios|Eclesiastés|Cantares|Isaías|Jeremías|Lamentaciones|Ezequiel|Daniel|Oseas|Joel|Amós|Abdías|Jonás|Miqueas|Nahum|Habacuc|Sofonías|Hageo|Zacarías|Malaquías|Mateo|Marcos|Lucas|Juan|Hechos|Romanos|Corintios|Gálatas|Efesios|Filipenses|Colosenses|Tesalonicenses|Timoteo|Tito|Filemón|Hebreos|Santiago|Pedro|Judas|Apocalipsis)\s+\d+:\d+(?:[–-]\d+)?(?:\s*[:–-]\s*\d+(?:[–-]\d+)?)?/g;

type TextScale = 'small' | 'default' | 'large' | 'extra_large';

const TEXT_SCALE_MAP: Record<TextScale, { body: string; section: string; user: string }> = {
  small: { body: 'text-[17px] leading-[1.65]', section: 'text-[14px] leading-[1.7]', user: 'text-[15px]' },
  default: { body: 'text-[19px] leading-[1.7]', section: 'text-[16px] leading-[1.75]', user: 'text-[16px]' },
  large: { body: 'text-[21px] leading-[1.7]', section: 'text-[18px] leading-[1.75]', user: 'text-[17px]' },
  extra_large: { body: 'text-[23px] leading-[1.75]', section: 'text-[20px] leading-[1.8]', user: 'text-[18px]' },
};

type ThreadItem =
  | { kind: 'user'; id: string; body: string }
  | { kind: 'assistant'; id: string; response: StructuredTheologicalResponse };

interface AskScreenProps {
  theologicalDepth: string;
  profile: Profile | null;
  onOpenBibleReference: (book: string, chapter: number, verseStart: number | null, verseEnd: number | null) => void;
  initialContext?: string | AskHandoffContext | ChildAskedHandoff | SermonAskHandoff | null;
  onContextConsumed?: () => void;
  onKeyboardVisibilityChange?: (visible: boolean) => void;
  activeConversationId?: string | null;
  onConversationChange?: (id: string | null) => void;
  translation: BibleTranslation;
  onTranslationChange: (tr: BibleTranslation) => void;
  onProfileUpdate?: () => void;
  onBackToFamily?: () => void;
  onBackToSermon?: () => void;
}

export default function AskScreen(props: AskScreenProps) {
  return <AccountAskScreen key={props.profile?.id ?? 'signed-out'} {...props} />;
}

function AccountAskScreen({ theologicalDepth, profile, onOpenBibleReference, initialContext, onContextConsumed, onKeyboardVisibilityChange, activeConversationId, onConversationChange, translation, onTranslationChange, onProfileUpdate, onBackToFamily, onBackToSermon }: AskScreenProps) {
  const { ensureAiConsent, consentDialog } = useAiConsentGate(profile, onProfileUpdate);
  const [keyboardOpen, setKeyboardOpen] = useState(false);
  const [emptyComposerFocused, setEmptyComposerFocused] = useState(false);
  const [vvHeight, setVvHeight] = useState(typeof window !== 'undefined' && window.visualViewport ? window.visualViewport.height : (typeof window !== 'undefined' ? window.innerHeight : 800));
  const [nativeKeyboardHeight, setNativeKeyboardHeight] = useState(0);
  const [thread, setThread] = useState<ThreadItem[]>([]);
  const [input, setInput] = useState('');
  const [conversationId, setConversationId] = useState<string | null>(null);
  const [conversationStarted, setConversationStarted] = useState(false);
  const [thinking, setThinking] = useState(false);
  const [dismissedProposals, setDismissedProposals] = useState<Set<string>>(new Set());
  const [showSourceViewer, setShowSourceViewer] = useState(false);
  const [showBiblicalBasis, setShowBiblicalBasis] = useState(false);
  const [familyHandoffActive, setFamilyHandoffActive] = useState(false);
  const [sermonHandoffActive, setSermonHandoffActive] = useState(false);
  const [activeResponseForModal, setActiveResponseForModal] = useState<StructuredTheologicalResponse | null>(null);
  const [error, setError] = useState<string | null>(null);
  const [showConcernReport, setShowConcernReport] = useState(false);
  const [concernCategory, setConcernCategory] = useState<string | null>(null);
  const [concernDetail, setConcernDetail] = useState('');
  const [concernSubmitted, setConcernSubmitted] = useState(false);
  const [textScale, setTextScale] = useState<TextScale>('default');
  const [showTextSizeMenu, setShowTextSizeMenu] = useState(false);
  const [showSettingsMenu, setShowSettingsMenu] = useState(false);
  const activeTranslation = translation;
  const setActiveTranslation = onTranslationChange;
  const [showChatHistory, setShowChatHistory] = useState(false);
  const [conversationList, setConversationList] = useState<Array<{ id: string; title: string | null; updated_at: string; language: string | null }>>([]);
  const [loadingHistory, setLoadingHistory] = useState(false);
  const scrollRef = useRef<HTMLDivElement>(null);
  const followUpRef = useRef<HTMLTextAreaElement>(null);
  const emptyTextareaRef = useRef<HTMLTextAreaElement>(null);
  const isNearBottomRef = useRef(true);

  // Active conversation persistence
  const activeRequestIdRef = useRef<string | null>(null);
  const owner = profile?.id ?? '';
  const historyVersion = useRef(0);
  const listVersion = useRef(0);
  const [listError, setListError] = useState<string | null>(null);
  useEffect(() => () => {
    activeRequestIdRef.current = null;
    historyVersion.current++;
    listVersion.current++;
  }, []);

  const inConversation = conversationStarted || thread.length > 0;
  const scale = TEXT_SCALE_MAP[textScale];
  const t = ASK_STRINGS[getAskLang(activeTranslation)];
  const askLang = getAskLang(activeTranslation);
  const [memoryEnabled, setMemoryEnabled] = useState(false);
  useEffect(() => {
    if (!profile?.id) {
      setMemoryEnabled(false);
      return;
    }
    let cancelled = false;
    isMemoryEnabled(profile.id).then((enabled) => {
      if (!cancelled) setMemoryEnabled(enabled);
    });
    return () => {
      cancelled = true;
    };
  }, [profile?.id, profile?.memory_enabled]);

  const checkNearBottom = useCallback(() => {
    const el = scrollRef.current;
    if (!el) return;
    const threshold = 120;
    isNearBottomRef.current = el.scrollHeight - el.scrollTop - el.clientHeight < threshold;
  }, []);

  useEffect(() => {
    if (scrollRef.current && isNearBottomRef.current && thinking) {
      scrollRef.current.scrollTop = scrollRef.current.scrollHeight;
    }
  }, [thinking]);

  useEffect(() => {
    if (!scrollRef.current || thread.length === 0) return;
    const lastItem = thread[thread.length - 1];
    if (lastItem.kind === 'assistant' && !thinking) {
      const container = scrollRef.current;
      const items = container.querySelectorAll('[data-msg-id]');
      const lastEl = items[items.length - 1] as HTMLElement | null;
      if (lastEl) {
        const containerTop = container.scrollTop;
        const elTop = lastEl.offsetTop;
        if (elTop < containerTop || elTop > containerTop + container.clientHeight) {
          container.scrollTo({ top: elTop - 16, behavior: 'smooth' });
        }
      }
    }
  }, [thread, thinking]);

  // Load active conversation on mount if we have one — try localStorage first, then prop
  const restoreConversationRef = useRef<() => void>(() => {});
  useEffect(() => {
    restoreConversationRef.current = () => {
      const storedId = typeof localStorage !== 'undefined'
        ? localStorage.getItem('solapath_active_ask_conv')
        : null;
      const returnConvId = typeof localStorage !== 'undefined'
        ? localStorage.getItem('solapath_ask_return_conv')
        : null;
      const convId = returnConvId || activeConversationId || storedId;
      if (owner && convId && !initialContext && !conversationStarted && thread.length === 0) {
        loadConversation(convId);
      }
      // Clean up return marker after use
      if (returnConvId && typeof localStorage !== 'undefined') {
        localStorage.removeItem('solapath_ask_return_conv');
      }
    };
  });
  useEffect(() => {
    restoreConversationRef.current();
  }, []);

  // Sync conversation ID to app level + persist to localStorage
  // Skip syncing null on initial mount — the restore effect handles loading
  const hasSyncedRef = useRef(false);
  const onConversationChangeRef = useRef(onConversationChange);
  useEffect(() => {
    onConversationChangeRef.current = onConversationChange;
  });
  useEffect(() => {
    if (conversationId === null && !hasSyncedRef.current) {
      // Initial mount with null — don't overwrite parent state;
      // the restore effect will load the stored conversation
      return;
    }
    hasSyncedRef.current = true;
    onConversationChangeRef.current?.(conversationId);
    if (conversationId && typeof localStorage !== 'undefined') {
      localStorage.setItem('solapath_active_ask_conv', conversationId);
    }
  }, [conversationId]);

  async function loadConversation(convId: string) {
    const version = ++historyVersion.current;
    // The user chose a saved chat. Retire the previous turn before its
    // preparation can dispatch a request while the history read is pending.
    const interrupted = activeRequestIdRef.current !== null;
    if (interrupted) {
      activeRequestIdRef.current = null;
      setThinking(false);
    }
    setError(null);
    try {
      const messages = await readConversation(owner, convId);
      if (version !== historyVersion.current) return;
      const restoredThread: ThreadItem[] = messages.map((msg) => {
        if (msg.role === 'user') {
          return { kind: 'user', id: msg.id, body: msg.body } as ThreadItem;
        }
        // Assistant message — try to restore structured payload, else build minimal response
        const payload = msg.structured_payload as StructuredTheologicalResponse | null;
        if (payload && isRestorableAskPayload(payload)) {
          return { kind: 'assistant', id: msg.id, response: payload } as ThreadItem;
        }
        // Fallback: reconstruct minimal response from body text
        const minimal: StructuredTheologicalResponse = {
          answer_summary: msg.body,
          recommended_scripture: [],
          biblical_basis: [],
          confessional_sources: [],
          historical_sources: [],
          modern_sources: [],
          scripture_sources: [],
          theological_confidence: 'BROADER_CHRISTIAN_DISAGREEMENT',
          intent: 'general',
          stakes_level: 'LOW',
          scripture_first_mode: 'ANSWER_WITH_SCRIPTURE_RECOMMENDATION',
          is_demo: false,
          is_development_mode: false,
          has_development_content: false,
          provider: msg.response_language || 'unknown',
          verification_state: 'SOURCES_UNAVAILABLE',
          source_confidence: 'unavailable',
          validation_passed: false,
          validation_warnings: [],
          query_id: msg.id,
          memory_proposals: [],
          other_christian_views: null,
          reformed_understanding: null,
          application: null,
          prayer_guidance: null,
          scripture_context: null,
          scripture_testing_flow: null,
          divine_revelation_claim_detected: false,
          divine_revelation_response: null,
          teacher_attribution_blocked: null,
          human_support_recommended: false,
          human_support_note: null,

        } as unknown as StructuredTheologicalResponse;
        return { kind: 'assistant', id: msg.id, response: minimal } as ThreadItem;
      });

      activeRequestIdRef.current = null;
      setThinking(false);
      setSermonHandoffActive(false);
      setFamilyHandoffActive(false);
      setActiveResponseForModal(null);
      setShowSourceViewer(false);
      setShowBiblicalBasis(false);
      setDismissedProposals(new Set());
      setInput('');
      setThread(restoredThread);
      setConversationId(convId);
      setConversationStarted(true);
    } catch {
      if (version === historyVersion.current) setError(interrupted ? t.historyFailed + ' ' + t.historyInterrupted : t.historyFailed);
    }
  }

  async function loadConversationList() {
    const version = ++listVersion.current;
    setLoadingHistory(true);
    setListError(null);
    setConversationList([]);
    try {
      const rows = await recentConversations(owner);
      if (version === listVersion.current) setConversationList(rows);
    } catch {
      if (version === listVersion.current) setListError(t.historyFailed);
    } finally {
      if (version === listVersion.current) setLoadingHistory(false);
    }
  }

  function startNewChat() {
    vibrate(8);
    historyVersion.current++;
    listVersion.current++;
    activeRequestIdRef.current = null;
    setThinking(false);
    setInput('');
    setFamilyHandoffActive(false);
    setSermonHandoffActive(false);
    setThread([]);
    setConversationId(null);
    setConversationStarted(false);
    setDismissedProposals(new Set());
    setError(null);
    setShowSourceViewer(false);
    setShowBiblicalBasis(false);
    setActiveResponseForModal(null);
    setShowTextSizeMenu(false);
    setShowSettingsMenu(false);
    setShowChatHistory(false);
    if (typeof localStorage !== 'undefined') {
      localStorage.removeItem('solapath_active_ask_conv');
    }
  }

  async function updateHistory(convId: string, action: 'archive' | 'delete') {
    vibrate(10);
    const version = ++listVersion.current;
    historyVersion.current++;
    setLoadingHistory(true);
    setListError(null);
    try {
      await changeConversation(owner, convId, action);
      if (version !== listVersion.current) return;
      if (convId === conversationId) startNewChat();
      else await loadConversationList();
    } catch {
      if (version === listVersion.current) setListError(t.changeFailed);
    } finally {
      if (version === listVersion.current) setLoadingHistory(false);
    }
  }

  useEffect(() => {
    const vv = window.visualViewport;
    if (!vv) return;

    const handler = () => {
      const vh = window.innerHeight;
      const visible = vv.height < vh - 50;
      setKeyboardOpen(visible);
      setVvHeight(vv.height);
      onKeyboardVisibilityChange?.(visible);
    };

    vv.addEventListener('resize', handler);
    vv.addEventListener('scroll', handler);
    handler();
    return () => {
      vv.removeEventListener('resize', handler);
      vv.removeEventListener('scroll', handler);
      onKeyboardVisibilityChange?.(false);
    };
  }, [onKeyboardVisibilityChange]);

  // Active conversation: native keyboard with resize NONE
  useEffect(() => {
    if (!inConversation) return;
    if (!Capacitor.isNativePlatform()) return;

    const handles: Array<() => void> = [];

    (async () => {
      try {
        const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
        await Keyboard.setResizeMode({ mode: KeyboardResize.None });

        const willShow = await Keyboard.addListener('keyboardWillShow', (info: { keyboardHeight: number }) => {
          setNativeKeyboardHeight(info.keyboardHeight);
          setKeyboardOpen(true);
          onKeyboardVisibilityChange?.(true);
        });
        const willHide = await Keyboard.addListener('keyboardWillHide', () => {
          setNativeKeyboardHeight(0);
          setKeyboardOpen(false);
          onKeyboardVisibilityChange?.(false);
        });

        handles.push(() => willShow.remove());
        handles.push(() => willHide.remove());
      } catch (e) {
        console.warn('[AskScreen] native keyboard setup failed', e);
      }
    })();

    return () => {
      handles.forEach((h) => h());
      (async () => {
        try {
          const { Keyboard, KeyboardResize } = await import('@capacitor/keyboard');
          await Keyboard.setResizeMode({ mode: KeyboardResize.Body });
        } catch (e) {
          console.warn('[AskScreen] restore keyboard mode failed', e);
        }
      })();
      setNativeKeyboardHeight(0);
      onKeyboardVisibilityChange?.(false);
    };
  }, [inConversation, onKeyboardVisibilityChange]);

  const handoffLatestRef = useRef({ conversationId, conversationStarted, startConversation, onContextConsumed });
  useEffect(() => {
    handoffLatestRef.current = { conversationId, conversationStarted, startConversation, onContextConsumed };
  });
  useEffect(() => {
    const latest = handoffLatestRef.current;
    if (initialContext && !latest.conversationId && !latest.conversationStarted) {
      if (isAskHandoffContext(initialContext)) {
        latest.startConversation('passage', buildHandoffPrompt(initialContext));
      } else if (isChildAskedHandoff(initialContext)) {
        setFamilyHandoffActive(true);
        latest.startConversation('passage', buildChildAskedPrompt(initialContext));
      } else if (isSermonAskHandoff(initialContext)) {
        setSermonHandoffActive(true);
        latest.startConversation('passage', buildSermonAskPrompt(initialContext));
      } else {
        latest.startConversation('passage', `Help me understand ${initialContext}`);
      }
      latest.onContextConsumed?.();
    }
  }, [initialContext]);

  function startConversation(intent: AskIntent, promptText: string) {
    return submitQuestion(promptText, null, intent);
  }

  function sendMessage(overrideText?: string) {
    if (conversationId) return submitQuestion(overrideText ?? input.trim(), conversationId, 'passage');
  }

  async function submitQuestion(text: string, existing: string | null, intent: AskIntent) {
    // Lock synchronously before consent. Enter, suggestions and taps all use this path.
    if (!text || !owner || activeRequestIdRef.current) return;
    const requestId = crypto.randomUUID();
    activeRequestIdRef.current = requestId;
    const current = () => activeRequestIdRef.current === requestId;
    historyVersion.current++;
    const prior = existing ? thread : [];
    let stage: 'question' | 'generation' | 'answer' = 'question';
    try {
      const turnLogin = await confirmAskLogin(owner);
      if (!current() || !(await ensureAiConsent(async () => {
        if (!current()) return false;
        await confirmAskLogin(owner, turnLogin);
        return current();
      })) || !current()) return;
      await confirmAskLogin(owner, turnLogin);
      if (!current()) return;
      vibrate(10);
      isNearBottomRef.current = true;
      setThinking(true);
      setError(null);
      setShowSourceViewer(false);
      setShowBiblicalBasis(false);
      setActiveResponseForModal(null);
      if (!existing) setDismissedProposals(new Set());
      setConversationStarted(true);
      setInput('');
      if (followUpRef.current) followUpRef.current.style.height = 'auto';
      setThread([...prior, { kind: 'user', id: requestId, body: text }]);
      const id = existing ?? await startAskChat(owner, text, intent, askLang, turnLogin, current);
      if (existing) await saveTurn(owner, id, { role: 'user', body: text }, turnLogin, current);
      if (!current()) return;
      setConversationId(id);
      stage = 'generation';
      const conversationHistory = prior.map((item) =>
        item.kind === 'user'
          ? { role: 'user' as const, body: item.body }
          : { role: 'assistant' as const, body: item.response.answer_summary }
      );

      // Build last assistant context for follow-up reference resolution
      const lastAssistantItem = [...prior].reverse().find(item => item.kind === 'assistant');
      const lastAssistantCtx = lastAssistantItem && lastAssistantItem.kind === 'assistant' && lastAssistantItem.response.last_assistant_context
        ? lastAssistantItem.response.last_assistant_context
        : lastAssistantItem && lastAssistantItem.kind === 'assistant' && lastAssistantItem.response.inline_references && lastAssistantItem.response.inline_references.length > 0
          ? {
              topic: lastAssistantItem.response.answer_summary.slice(0, 200),
              scripture_references: lastAssistantItem.response.inline_references.map(r => ({
                canonical_book: r.canonical_book,
                chapter: r.chapter,
                verse_start: r.verse_start,
                verse_end: r.verse_end,
                role: r.role as 'primary' | 'supporting',
              })),
            }
          : null;

      const aiResponse = await fetchIntelligenceResponse(
        text, profile, theologicalDepth, conversationHistory, undefined,
        askLang === 'es' ? 'Spanish' : 'English', lastAssistantCtx, id, turnLogin, current,
      );

      // A new sign-in to the same profile does not remount the screen.
      // Withhold the reply if that change occurred after the network read.
      try {
        await confirmAskLogin(owner, turnLogin);
      } catch {
        throw new Error(t.answerInterrupted);
      }
      stage = 'answer';
      if (current()) {
        const item: ThreadItem = { kind: 'assistant', id: crypto.randomUUID(), response: aiResponse };
        setThread(prev => [...prev, item]);
      }
      await saveTurn(owner, id, {
        role: 'assistant', body: aiResponse.answer_summary,
        structured_payload: aiResponse,
        response_language: askLang === 'es' ? 'es' : 'en',
      }, turnLogin);
    } catch (err) {
      if (!current()) return;
      if (stage === 'question') {
        setThread(prior);
        setConversationStarted(!!existing);
        setInput(value => value || text);
        setError(t.questionFailed);
      } else if (stage === 'answer') {
        setError(t.answerFailed);
      } else {
        setError(err instanceof Error ? err.message : t.responseFailed);
      }
    } finally {
      if (current()) {
        activeRequestIdRef.current = null;
        setThinking(false);
      }
    }
  }

  function handleSuggestionTap(suggestion: string) {
    vibrate(8);
    sendMessage(suggestion);
  }

  function resetConversation() {
    startNewChat();
  }

  function handleOpenBible(reference: string) {
    vibrate(12);
    const parsed = parsePassageReference(reference);
    if (!parsed) return;
    // Store return context so AskScreen can restore the active chat after Bible closes
    if (conversationId && typeof localStorage !== 'undefined') {
      localStorage.setItem('solapath_ask_return_conv', conversationId);
    }
    onOpenBibleReference(parsed.book, parsed.chapter, parsed.verseStart, parsed.verseEnd);
  }

  function handleShare(response: StructuredTheologicalResponse) {
    vibrate(6);
    const shareData = {
      title: 'SOLAPATH',
      text: response.answer_summary,
    };
    if (navigator.share) {
      navigator.share(shareData).catch(() => {});
    } else {
      navigator.clipboard.writeText(response.answer_summary).then(() => {});
    }
  }

  const emptyHeight = keyboardOpen ? vvHeight : vvHeight - BOTTOM_NAV_HEIGHT;

  return (
    <>
      {consentDialog}
      {/* EMPTY STATE — approved layout, do not modify */}
      {!inConversation && (
        <div
          className="app-container bg-ink-950 bg-parchment flex flex-col overflow-hidden"
          style={{ height: `${emptyHeight}px` }}
        >
          <header className="px-6 pt-14 safe-top shrink-0">
            <div className="flex items-center justify-between">
              <div>
                <p className="ui-label animate-fade-in-down">{t.askLabel}</p>
                <h1 className="font-serif text-3xl text-ivory-50 mt-2 tracking-tight">
                  {t.prompt}
                </h1>
              </div>
              <div className="flex items-center gap-2">
                <button
                  onClick={() => {
                    vibrate(4);
                    const newTr: BibleTranslation = activeTranslation === 'WEB' ? 'RV1909' : 'WEB';
                    setActiveTranslation(newTr);
                  }}
                  aria-label="Translation"
                  className="px-3 h-10 rounded-full bg-ink-800/50 backdrop-blur-sm border border-ink-600/30 flex items-center gap-1.5 text-ivory-300 hover:text-ivory-100 transition-colors no-tap-highlight text-xs font-medium"
                >
                  {activeTranslation === 'WEB' ? 'WEB' : 'RV1909'}
                </button>
                <button
                  onClick={() => { vibrate(6); loadConversationList(); setShowChatHistory(true); }}
                  aria-label={t.chatHistory}
                  className="w-10 h-10 rounded-full bg-ink-800/50 backdrop-blur-sm border border-ink-600/30 flex items-center justify-center text-ivory-300 hover:text-ivory-100 transition-colors no-tap-highlight"
                >
                  <MessageSquare size={18} />
                </button>
              </div>
            </div>
          </header>

          {error && <p role="alert" className="px-6 pt-3 text-error text-sm">{error}</p>}
          <div className="shrink-0 px-6 pt-4">
            <div className="w-full max-w-lg mx-auto animate-fade-in-up">
              {!keyboardOpen && (
                <p className="text-ivory-500 text-sm leading-relaxed mb-5">
                  {t.subtext}
                </p>
              )}
              <div className="bg-ink-800/40 border border-ink-600/25 rounded-3xl p-5 shadow-lg shadow-ink-950/40">
                <textarea
                  ref={emptyTextareaRef}
                  autoFocus
                  onFocus={() => setEmptyComposerFocused(true)}
                  onBlur={() => setEmptyComposerFocused(false)}
                  value={input}
                  onChange={(e) => setInput(e.target.value)}
                  placeholder={t.placeholder}
                  aria-label="Ask SOLAPATH a question"
                  className="w-full bg-transparent text-ivory-100 placeholder:text-ivory-600 text-base leading-[1.6] resize-none focus:outline-none overflow-y-auto"
                  style={{ minHeight: '88px', maxHeight: '132px' }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (input.trim()) startConversation('passage', input.trim());
                    }
                  }}
                />
                <div className="flex items-center justify-between mt-2 pt-3 border-t border-ink-700/25">
                  <p className="text-ivory-600 text-xs">{t.scriptureAuthority}</p>
                  <button
                    onClick={() => { if (input.trim()) startConversation('passage', input.trim()); }}
                    disabled={!input.trim()}
                    aria-label={t.send}
                    className="flex items-center gap-1.5 px-4 py-2 rounded-xl bg-gold-500/15 border border-gold-500/25 text-gold-300 text-sm font-medium disabled:opacity-30 transition-all hover:bg-gold-500/25"
                  >
                    {t.send} <Send size={14} />
                  </button>
                </div>
              </div>
            </div>
          </div>

          {/* Conversation starters — hidden while typing to stay clear of the keyboard */}
          {!keyboardOpen && !emptyComposerFocused && (
            <div className="shrink-0 px-6 pt-5 pb-6">
              <div className="w-full max-w-lg mx-auto space-y-2">
                {(
                  askLang === 'es'
                    ? [
                        '¿Qué significa este pasaje?',
                        'Ayúdame a ser consistente en mi estudio bíblico',
                        '¿Qué he estudiado sobre la oración?',
                        'Ayúdame a pensar bíblicamente sobre algo que enfrento',
                      ]
                    : [
                        'What does this passage mean?',
                        'Help me study Scripture consistently',
                        'What have I studied about prayer?',
                        'Help me think biblically about something I\'m facing',
                      ]
                ).map((starter, i) => (
                  <button
                    key={i}
                    onClick={() => { vibrate(6); startConversation('passage', starter); }}
                    className="w-full text-left px-4 py-2.5 rounded-xl bg-ink-800/30 border border-ink-600/20 text-ivory-400 text-sm hover:text-ivory-200 hover:border-gold-500/20 transition-all no-tap-highlight"
                  >
                    {starter}
                  </button>
                ))}
              </div>
            </div>
          )}

          <div className="flex-1 min-h-0" />
        </div>
      )}

      {/* ACTIVE CONVERSATION — full screen, flex column, composer pushed up by keyboard */}
      {inConversation && (
        <div className="fixed inset-0 z-[70] bg-ink-950 bg-parchment flex flex-col overflow-hidden">
          {/* Floating top controls */}
          <header className="flex items-center justify-between px-4 pt-11 safe-top shrink-0 relative z-10">
            <button
              onClick={resetConversation}
              aria-label={t.back}
              className="w-9 h-9 rounded-full bg-ink-800/40 backdrop-blur-sm border border-ink-600/20 flex items-center justify-center text-ivory-400 hover:text-ivory-100 transition-colors no-tap-highlight"
            >
              <ChevronLeft size={19} />
            </button>

            <div className="flex items-center gap-1.5">
              {sermonHandoffActive && onBackToSermon && (
                <button
                  onClick={() => { vibrate(6); setSermonHandoffActive(false); onBackToSermon(); }}
                  className="h-9 px-3 rounded-full bg-ink-800/40 backdrop-blur-sm border border-ink-600/20 flex items-center gap-1.5 text-ivory-300 hover:text-ivory-100 transition-colors no-tap-highlight text-xs font-medium"
                >
                  <ChevronLeft size={15} />
                  Back to Sermon
                </button>
              )}
              {familyHandoffActive && onBackToFamily && (
                <button
                  onClick={() => { vibrate(6); setFamilyHandoffActive(false); onBackToFamily(); }}
                  className="h-9 px-3 rounded-full bg-ink-800/40 backdrop-blur-sm border border-ink-600/20 flex items-center gap-1.5 text-ivory-300 hover:text-ivory-100 transition-colors no-tap-highlight text-xs font-medium"
                >
                  <ChevronLeft size={15} />
                  Back to Family
                </button>
              )}
              <button
                onClick={() => { vibrate(6); loadConversationList(); setShowChatHistory(true); }}
                aria-label={t.chatHistory}
                className="w-9 h-9 rounded-full bg-ink-800/40 backdrop-blur-sm border border-ink-600/20 flex items-center justify-center text-ivory-400 hover:text-ivory-100 transition-colors no-tap-highlight"
              >
                <MessageSquare size={17} />
              </button>
              <button
                onClick={() => { setShowTextSizeMenu(!showTextSizeMenu); setShowSettingsMenu(false); }}
                aria-label={t.textSize}
                className={`w-9 h-9 rounded-full backdrop-blur-sm border flex items-center justify-center transition-colors no-tap-highlight ${
                  showTextSizeMenu ? 'bg-gold-500/15 border-gold-500/30 text-gold-300' : 'bg-ink-800/40 border-ink-600/20 text-ivory-400 hover:text-ivory-100'
                }`}
              >
                <Type size={17} />
              </button>
              <button
                onClick={() => { setShowSettingsMenu(!showSettingsMenu); setShowTextSizeMenu(false); }}
                aria-label={t.settings}
                className={`w-9 h-9 rounded-full backdrop-blur-sm border flex items-center justify-center transition-colors no-tap-highlight ${
                  showSettingsMenu ? 'bg-gold-500/15 border-gold-500/30 text-gold-300' : 'bg-ink-800/40 border-ink-600/20 text-ivory-400 hover:text-ivory-100'
                }`}
              >
                <Settings size={17} />
              </button>
            </div>
          </header>

          {/* Text size dropdown */}
          {showTextSizeMenu && (
            <div className="absolute right-4 top-20 z-20 bg-ink-800/95 backdrop-blur-md border border-ink-600/40 rounded-2xl p-2 shadow-xl shadow-ink-950/50 animate-fade-in">
              {([
                { value: 'small', label: 'Small' },
                { value: 'default', label: 'Default' },
                { value: 'large', label: 'Large' },
                { value: 'extra_large', label: 'Extra Large' },
              ] as { value: TextScale; label: string }[]).map((opt) => (
                <button
                  key={opt.value}
                  onClick={() => { vibrate(4); setTextScale(opt.value); setShowTextSizeMenu(false); }}
                  className={`flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm transition-colors w-full text-left no-tap-highlight ${
                    textScale === opt.value ? 'text-gold-300 font-medium' : 'text-ivory-400 hover:text-ivory-200'
                  }`}
                >
                  {textScale === opt.value && <Check size={14} />}
                  {opt.label}
                </button>
              ))}
            </div>
          )}

          {/* Settings dropdown */}
          {showSettingsMenu && (
            <div className="absolute right-4 top-20 z-20 bg-ink-800/95 backdrop-blur-md border border-ink-600/40 rounded-2xl p-2 shadow-xl shadow-ink-950/50 animate-fade-in min-w-[180px]">
              <button
                onClick={startNewChat}
                className="flex items-center gap-2 px-4 py-2.5 rounded-xl text-sm text-ivory-400 hover:text-ivory-200 transition-colors w-full text-left no-tap-highlight"
              >
                <Plus size={14} /> {t.newChat}
              </button>
              <div className="px-4 py-1.5 mt-1 border-t border-ink-700/40">
                <p className="text-ivory-600 text-[10px] uppercase tracking-wider mb-1.5">Translation</p>
                <div className="flex gap-1.5">
                  {(['WEB', 'RV1909'] as BibleTranslation[]).map((tr) => (
                    <button
                      key={tr}
                      onClick={() => {
                        vibrate(4);
                        setActiveTranslation(tr);
                      }}
                      className={`px-3 py-1.5 rounded-lg text-xs font-medium transition-all no-tap-highlight ${
                        activeTranslation === tr
                          ? 'bg-gold-500/20 border border-gold-500/40 text-gold-300'
                          : 'bg-ink-700/40 border border-ink-600/30 text-ivory-400 hover:text-ivory-200'
                      }`}
                    >
                      {tr === 'WEB' ? 'WEB (EN)' : 'RV1909 (ES)'}
                    </button>
                  ))}
                </div>
              </div>
            </div>
          )}

          {/* MESSAGE THREAD — scrollable */}
          <div
            ref={scrollRef}
            onScroll={checkNearBottom}
            className="flex-1 min-h-0 overflow-y-auto px-5 mt-1 pb-40"
          >
            {thread.map((item) =>
              item.kind === 'user' ? (
                <div key={item.id} data-msg-id={item.id} className="flex justify-end mb-7 animate-fade-in-up">
                  <div className={`max-w-[80%] bg-ink-800/50 border border-ink-600/25 rounded-2xl rounded-br-md px-4 py-2.5`}>
                    <p className={`text-ivory-200 ${scale.user} leading-[1.55]`}>{item.body}</p>
                  </div>
                </div>
              ) : (
                <AssistantMessage
                  key={item.id}
                  itemId={item.id}
                  response={item.response}
                  dismissedProposals={dismissedProposals}
                  scale={scale}
                  translation={activeTranslation}
                  t={t}
                  askLang={askLang}
                  memoryEnabled={memoryEnabled}
                  ownerId={owner}
                  onDismissProposal={(pid) => {
                    vibrate(6);
                    setDismissedProposals((prev) => new Set(prev).add(pid));
                  }}
                  onShowSources={() => {
                    vibrate(8);
                    setActiveResponseForModal(item.response);
                    setShowSourceViewer(true);
                  }}
                  onShowBiblicalBasis={() => {
                    vibrate(8);
                    setActiveResponseForModal(item.response);
                    setShowBiblicalBasis(true);
                  }}
                  onOpenBible={handleOpenBible}
                  onSuggestionTap={handleSuggestionTap}
                  onShare={() => handleShare(item.response)}
                  onReportConcern={() => {
                    vibrate(6);
                    setActiveResponseForModal(item.response);
                    setShowConcernReport(true);
                    setConcernSubmitted(false);
                    setConcernCategory(null);
                    setConcernDetail('');
                  }}
                />
              ),
            )}

            {thinking && (
              <div className="flex items-center gap-2 mb-7 animate-fade-in">
                <div className="flex gap-1">
                  <div className="w-1.5 h-1.5 rounded-full bg-gold-400/50 animate-breathe" style={{ animationDelay: '0ms' }} />
                  <div className="w-1.5 h-1.5 rounded-full bg-gold-400/40 animate-breathe" style={{ animationDelay: '200ms' }} />
                  <div className="w-1.5 h-1.5 rounded-full bg-gold-400/30 animate-breathe" style={{ animationDelay: '400ms' }} />
                </div>
                <p className="text-ivory-600 text-xs">{t.lookingThrough}</p>
              </div>
            )}

            {error && (
              <div className="mb-4 px-4 py-3 rounded-xl bg-error/10 border border-error/30">
                <p role="alert" className="text-error text-sm">{error}</p>
              </div>
            )}
          </div>

          {/* COMPOSER — shrink-0 flex child, pushed up by native keyboard height */}
          <div
            className="shrink-0 px-4 pb-2"
            style={{ paddingBottom: nativeKeyboardHeight > 0 ? `${nativeKeyboardHeight}px` : undefined }}
          >
            <div className="bg-ink-800/70 backdrop-blur-md border border-ink-600/25 rounded-2xl p-2 max-w-lg mx-auto">
              <div className="flex items-end gap-2">
                <textarea
                  ref={followUpRef}
                  value={input}
                  onChange={(e) => {
                    setInput(e.target.value);
                    if (followUpRef.current) {
                      followUpRef.current.style.height = 'auto';
                      followUpRef.current.style.height = Math.min(followUpRef.current.scrollHeight, 120) + 'px';
                    }
                  }}
                  onKeyDown={(e) => {
                    if (e.key === 'Enter' && !e.shiftKey) {
                      e.preventDefault();
                      if (conversationId && input.trim()) sendMessage();
                    }
                  }}
                  placeholder={memoryEnabled ? t.followUpPlaceholder : askLang === 'es'
                    ? 'Incluye el contexto de tu pregunta…' : 'Include context in your question…'}
                  aria-label={t.followUpPlaceholder}
                  rows={1}
                  className="flex-1 bg-transparent px-3 py-2.5 text-ivory-100 placeholder:text-ivory-600 focus:outline-none text-base leading-[1.55] resize-none max-h-[120px] overflow-y-auto"
                  style={{ minHeight: '44px' }}
                />
                <button
                  onClick={() => {
                    if (!input.trim() || thinking) return;
                    if (conversationId) {
                      sendMessage();
                    } else {
                      startConversation('passage', input.trim());
                    }
                  }}
                  disabled={!input.trim() || thinking}
                  aria-label="Send follow-up"
                  className="w-9 h-9 rounded-xl bg-gold-500/15 border border-gold-500/25 flex items-center justify-center disabled:opacity-25 transition-all hover:bg-gold-500/25 shrink-0"
                >
                  <Send size={15} className="text-gold-300" />
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* Chat History Drawer */}
      {showChatHistory && (
        <div className="fixed inset-0 z-[85] bg-ink-950/90 backdrop-blur-sm flex items-end justify-center">
          <div className="w-full max-w-md max-h-[80vh] overflow-y-auto bg-ink-900 border border-ink-700/50 rounded-t-3xl animate-slide-up">
            <div className="sticky top-0 bg-ink-900/95 backdrop-blur-md px-6 py-4 border-b border-ink-700/40 flex items-center justify-between">
              <h2 className="font-serif text-xl text-ivory-50">{t.chatHistory}</h2>
              <button onClick={() => setShowChatHistory(false)} className="btn-ghost">
                <X size={18} />
              </button>
            </div>
            <div className="px-6 py-4">
              <button
                onClick={() => startNewChat()}
                className="w-full flex items-center gap-2.5 px-4 py-3 rounded-xl bg-gold-500/10 border border-gold-500/20 text-gold-300 text-sm font-medium hover:bg-gold-500/15 transition-all no-tap-highlight mb-4"
              >
                <Plus size={16} /> {t.newChat}
              </button>

              {listError && <p role="alert" className="mb-3 text-error text-sm">{listError}</p>}
              {loadingHistory ? (
                <p className="text-ivory-600 text-sm text-center py-8">{t.lookingThrough}</p>
              ) : listError && !conversationList.length ? null : conversationList.length === 0 ? (
                <p className="text-ivory-600 text-sm text-center py-8">{t.noConversations}</p>
              ) : (
                <>
                  <p className="ui-label mb-3">{t.recent}</p>
                  <div className="flex flex-col gap-2">
                    {conversationList.map((conv) => (
                      <div
                        key={conv.id}
                        className={`premium-card p-3.5 flex items-center gap-3 group transition-colors ${conv.id === conversationId ? 'border-gold-500/30 bg-gold-500/[0.03]' : ''}`}
                      >
                        <button
                          onClick={async () => {
                            vibrate(8);
                            setShowChatHistory(false);
                            await loadConversation(conv.id);
                          }}
                          className="flex-1 text-left min-w-0"
                        >
                          <p className={`text-sm font-medium truncate ${conv.id === conversationId ? 'text-gold-200' : 'text-ivory-100'}`}>
                            {conv.title || t.newChat}
                          </p>
                          <p className="text-ivory-600 text-xs mt-0.5 flex items-center gap-1.5">
                            <Clock size={10} />
                            {new Date(conv.updated_at).toLocaleDateString(askLang === 'es' ? 'es-ES' : 'en-US', { month: 'short', day: 'numeric' })}
                            {' · '}
                            {new Date(conv.updated_at).toLocaleTimeString(askLang === 'es' ? 'es-ES' : 'en-US', { hour: 'numeric', minute: '2-digit' })}
                          </p>
                        </button>
                        <div className="flex items-center gap-1 shrink-0">
                          <button
                            onClick={() => { if (confirm(t.confirmArchive)) updateHistory(conv.id, 'archive'); }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-ivory-600 hover:text-gold-400 transition-colors no-tap-highlight"
                            aria-label={t.archive}
                          >
                            <Archive size={14} />
                          </button>
                          <button
                            onClick={() => { if (confirm(t.confirmDelete)) updateHistory(conv.id, 'delete'); }}
                            className="w-8 h-8 rounded-lg flex items-center justify-center text-ivory-600 hover:text-clay-400 transition-colors no-tap-highlight"
                            aria-label={t.delete}
                          >
                            <Trash2 size={14} />
                          </button>
                        </div>
                      </div>
                    ))}
                  </div>
                </>
              )}
            </div>
          </div>
        </div>
      )}

      {/* Theological Concern Report Modal */}
      {showConcernReport && activeResponseForModal && (
        <div className="fixed inset-0 z-[90] bg-ink-950/90 backdrop-blur-sm flex flex-col">
          <header className="flex items-center justify-between px-6 pt-14 safe-top shrink-0">
            <button onClick={() => setShowConcernReport(false)} className="btn-ghost"><X size={20} /></button>
            <p className="ui-label">Report Concern</p><span className="w-10" />
          </header>
          <div className="flex-1 overflow-y-auto px-6 py-6 animate-fade-in">
            {concernSubmitted ? (
              <div className="premium-card p-6 text-center">
                <div className="w-10 h-10 rounded-xl bg-sage-500/10 border border-sage-500/20 flex items-center justify-center mx-auto mb-3">
                  <ShieldCheck size={18} className="text-sage-400" />
                </div>
                <p className="text-ivory-100 font-medium text-sm">Thank you</p>
                <p className="text-ivory-500 text-xs mt-2 leading-relaxed">Your concern has been recorded for theological review. SOLAPATH takes theological accuracy seriously.</p>
              </div>
            ) : (
              <>
                <p className="text-ivory-400 text-sm mb-4 leading-relaxed">Help SOLAPATH maintain theological accuracy. Report any concern about this response.</p>
                <p className="ui-label mb-2">Category</p>
                <div className="flex flex-wrap gap-1.5 mb-4">
                  {[
                    { value: 'misused_scripture', label: 'Misused Scripture' },
                    { value: 'incorrect_theology', label: 'Incorrect theology' },
                    { value: 'misrepresented_reformed', label: 'Misrepresented confessional position' },
                    { value: 'misrepresented_other_view', label: 'Misrepresented another Christian view' },
                    { value: 'fake_citation', label: 'Fake / incorrect citation' },
                    { value: 'unsafe_pastoral', label: 'Unsafe pastoral advice' },
                    { value: 'other', label: 'Other' },
                  ].map((cat) => (
                    <button key={cat.value} onClick={() => { vibrate(4); setConcernCategory(cat.value); }}
                      className={`px-3 py-1.5 rounded-lg border text-xs font-medium transition-all no-tap-highlight ${
                        concernCategory === cat.value ? 'bg-clay-500/10 border-clay-500/40 text-ivory-50' : 'bg-ink-800/40 border-ink-700/40 text-ivory-400'
                      }`}>{cat.label}</button>
                  ))}
                </div>
                <textarea value={concernDetail} onChange={(e) => setConcernDetail(e.target.value)}
                  placeholder="Describe the concern (optional)..."
                  className="input-field min-h-[80px] resize-none text-sm mb-4" />
                <button
                  onClick={async () => {
                    if (!concernCategory) return;
                    vibrate(10);
                    try {
                      await supabase.from('theological_concern_reports').insert({
                        query_id: activeResponseForModal.query_id || 'unknown',
                        concern_category: concernCategory,
                        concern_detail: concernDetail || null,
                        response_snapshot: activeResponseForModal as unknown as Record<string, unknown>,
                      });
                      setConcernSubmitted(true);
                    } catch {
                      setConcernSubmitted(true);
                    }
                  }}
                  disabled={!concernCategory}
                  className="btn-primary w-full disabled:opacity-40"
                >
                  <Flag size={14} /> Submit Concern
                </button>
              </>
            )}
          </div>
        </div>
      )}

      {/* Source Viewer — only opens on explicit tap */}
      {showSourceViewer && activeResponseForModal && (
        <SourceViewer
          sources={[
            ...(activeResponseForModal.scripture_sources || []),
            ...(activeResponseForModal.confessional_sources || []),
            ...(activeResponseForModal.historical_sources || []),
            ...(activeResponseForModal.modern_sources || []),
          ]}
          lang={askLang}
          onClose={() => setShowSourceViewer(false)}
        />
      )}

      {/* Biblical Basis — only opens on explicit tap */}
      {showBiblicalBasis && activeResponseForModal && (
        <BiblicalBasis
          passages={activeResponseForModal.biblical_basis}
          onClose={() => setShowBiblicalBasis(false)}
          onOpenBible={handleOpenBible}
          translation={activeTranslation}
          lang={askLang}
        />
      )}
    </>
  );
}

// ============================================================
// ScriptureText — renders text with Bible references in gold
// ============================================================

function ScriptureText({ text, className, onOpenBible }: { text: string; className?: string; onOpenBible?: (ref: string) => void }) {
  const refs = [...text.matchAll(SCRIPTURE_REF_REGEX)];
  if (refs.length === 0) return <p className={className}>{text}</p>;

  const result: React.ReactNode[] = [];
  let lastIndex = 0;
  refs.forEach((match, i) => {
    if (match.index !== undefined && match.index > lastIndex) {
      result.push(text.slice(lastIndex, match.index));
    }
    if (onOpenBible) {
      result.push(
        <button
          key={i}
          onClick={() => onOpenBible(match[0])}
          className="text-gold-300 font-semibold hover:text-gold-200 transition-colors inline"
        >
          {match[0]}
        </button>,
      );
    } else {
      result.push(
        <span key={i} className="text-gold-300 font-semibold">
          {match[0]}
        </span>,
      );
    }
    if (match.index !== undefined) lastIndex = match.index + match[0].length;
  });
  if (lastIndex < text.length) {
    result.push(text.slice(lastIndex));
  }
  return <p className={className}>{result}</p>;
}

function renderParagraphs(text: string, className: string, onOpenBible?: (ref: string) => void) {
  return text
    .split('\n\n')
    .filter((p) => p.trim())
    .map((para, i) => <ScriptureText key={i} text={para} className={className} onOpenBible={onOpenBible} />);
}

// ============================================================
// ReadingSection — labeled paragraph block for continuous reading
// ============================================================

function ReadingSection({
  label,
  icon: Icon,
  content,
  authority,
  isDemo,
  hasDevelopmentContent,
  sectionClass,
}: {
  label: string;
  icon: typeof BookOpen;
  content: string;
  authority: AuthorityLevel;
  isDemo: boolean;
  hasDevelopmentContent?: boolean;
  sectionClass: string;
}) {
  return (
    <div>
      <div className="flex items-center gap-2 mb-2">
        <Icon size={13} className="text-gold-400/60 shrink-0" />
        <span className="text-[10px] uppercase tracking-[0.2em] text-gold-400/70 font-medium">{label}</span>
        <AuthorityLabel level={authority} />
      </div>
      <div className="space-y-3">
        {renderParagraphs(content, `text-ivory-300 ${sectionClass}`)}
      </div>
      {isDemo && hasDevelopmentContent && (
        <p className="text-ivory-600 text-xs mt-2.5 italic">
          Verified theological sources are not yet connected for this topic.
        </p>
      )}
    </div>
  );
}

// ============================================================
// FollowUpSuggestions — horizontal swipeable suggestion cards with page indicator
// ============================================================

function generateFollowUps(response: StructuredTheologicalResponse, lang: AskLang): string[] {
  const suggestions: string[] = [];
  const isEs = lang === 'es';
  const answerText = (response.answer_summary || '').toLowerCase();

  // Contextual follow-ups based on what was discussed
  const hasScripture = response.recommended_scripture.length > 0 || response.biblical_basis.length > 0;
  const hasDoctrinalAnswer = /justific|atonement|trinity|predestin|election|sanctif|adopt|persever|faith|providence|sovereignt/i.test(answerText);
  const hasApplication = /appl|today|practical|begin|start|read one|pick one|try read/i.test(answerText);
  const hasEmotionalResponse = /tired|exhausted|struggl|guilt|anxious|weary|drain|cansado|agotado|culpable|ansioso/i.test(answerText);
  const hasForgiveness = /forgiv|perdon/i.test(answerText);
  const hasPrayer = /pray|oraci/i.test(answerText);

  // 1. If Scripture was referenced, offer to go deeper into it
  if (response.recommended_scripture.length > 0) {
    const ref = response.recommended_scripture[0].reference;
    suggestions.push(isEs ? `¿Puedes explicar ${ref} más?` : `Can you explain ${ref} further?`);
  } else if (response.biblical_basis.length > 0) {
    const ref = response.biblical_basis[0].reference;
    if (!suggestions.some((s) => s.includes(ref))) {
      suggestions.push(isEs ? `¿Qué significa ${ref} en contexto?` : `What does ${ref} mean in context?`);
    }
  }

  // 2. Contextual follow-up based on answer type
  if (hasEmotionalResponse) {
    suggestions.push(isEs ? '¿Cómo puedo empezar pequeño hoy?' : 'How can I start small today?');
  } else if (hasDoctrinalAnswer && !hasApplication) {
    suggestions.push(isEs ? '¿Cómo se ve esto en la vida diaria?' : 'What does this look like in daily life?');
  } else if (hasForgiveness) {
    suggestions.push(isEs ? '¿Y si no puedo olvidar lo que hicieron?' : 'What if I can\'t forget what they did?');
  } else if (hasPrayer) {
    suggestions.push(isEs ? '¿Puedes guiarme en oración ahora?' : 'Can you guide me in prayer right now?');
  } else {
    suggestions.push(isEs ? '¿Cómo puedo aplicar esto hoy?' : 'How can I apply this today?');
  }

  // 3. A natural conversational follow-up
  if (hasScripture && response.recommended_scripture.length > 1) {
    const ref2 = response.recommended_scripture[1].reference;
    if (!suggestions.some((s) => s.includes(ref2))) {
      suggestions.push(isEs ? `¿Qué pasa con ${ref2}?` : `What about ${ref2}?`);
    }
  } else if (hasDoctrinalAnswer) {
    suggestions.push(isEs ? '¿Qué más dice la Biblia sobre esto?' : 'What else does the Bible say about this?');
  } else if (response.recommended_scripture.length === 0 && response.biblical_basis.length === 0) {
    suggestions.push(isEs ? '¿Qué Escritura debo leer ahora?' : 'What Scripture should I read next?');
  }

  // 4. Other traditions view if applicable
  if (response.other_christian_views) {
    suggestions.push(isEs ? '¿Cómo ven otras tradiciones cristianas esto?' : 'How do other Christian traditions view this?');
  }

  // 5. A reflective question for personal application
  if (suggestions.length < 4) {
    suggestions.push(isEs ? '¿Puedes ayudarme a orar sobre esto?' : 'Can you help me pray about this?');
  }

  return suggestions.slice(0, 5);
}

function FollowUpSuggestions({
  suggestions,
  onTap,
}: {
  suggestions: string[];
  onTap: (text: string) => void;
}) {
  const [activeIndex, setActiveIndex] = useState(0);
  const scrollContainerRef = useRef<HTMLDivElement>(null);

  if (suggestions.length === 0) return null;

  const onScroll = () => {
    const el = scrollContainerRef.current;
    if (!el) return;
    const cardWidth = el.scrollWidth / suggestions.length;
    const idx = Math.round(el.scrollLeft / cardWidth);
    if (idx !== activeIndex) setActiveIndex(idx);
  };

  return (
    <div className="mt-4 -mx-5">
      <div
        ref={scrollContainerRef}
        onScroll={onScroll}
        className="flex gap-2.5 overflow-x-auto px-5 pb-1.5 no-scrollbar snap-x snap-mandatory"
        style={{ scrollbarWidth: 'none' }}
      >
        {suggestions.map((s, i) => (
          <button
            key={i}
            onClick={() => onTap(s)}
            className="shrink-0 w-[260px] snap-center flex items-center gap-2 px-4 py-3 rounded-xl bg-ink-800/30 border border-ink-600/20 text-ivory-400 text-[14px] hover:border-gold-500/20 hover:text-ivory-300 transition-all no-tap-highlight leading-snug"
          >
            <span className="text-left flex-1">{s}</span>
            <ArrowUpRight size={14} className="text-gold-400/40 shrink-0" />
          </button>
        ))}
      </div>
      {/* Page indicator */}
      {suggestions.length > 1 && (
        <div className="flex items-center justify-center gap-1.5 mt-1.5">
          {suggestions.map((_, i) => (
            <div
              key={i}
              className={`rounded-full transition-all duration-300 ${
                i === activeIndex ? 'w-5 h-1 bg-gold-400/50' : 'w-1 h-1 bg-ivory-700/30'
              }`}
            />
          ))}
        </div>
      )}
    </div>
  );
}

// ============================================================
// AssistantMessage — renders one AI response as continuous editorial reading
// ============================================================

interface AssistantMessageProps {
  itemId: string;
  response: StructuredTheologicalResponse;
  dismissedProposals: Set<string>;
  scale: { body: string; section: string; user: string };
  translation: BibleTranslation;
  t: typeof ASK_STRINGS[AskLang];
  askLang: AskLang;
  memoryEnabled: boolean;
  ownerId: string;
  onDismissProposal: (id: string) => void;
  onShowSources: () => void;
  onShowBiblicalBasis: () => void;
  onOpenBible: (reference: string) => void;
  onSuggestionTap: (text: string) => void;
  onShare: () => void;
  onReportConcern: () => void;
}

function AssistantMessage({
  itemId,
  response,
  dismissedProposals,
  scale,
  translation,
  t,
  askLang,
  memoryEnabled,
  ownerId,
  onDismissProposal,
  onShowSources,
  onShowBiblicalBasis,
  onOpenBible,
  onSuggestionTap,
  onShare,
  onReportConcern,
}: AssistantMessageProps) {
  const [copied, setCopied] = useState(false);
  const [showPersonalContext, setShowPersonalContext] = useState(false);
  const [scriptureTextStatus, setScriptureTextStatus] = useState<Record<string, boolean>>({});
  const onScriptureTextStatus = useCallback((reference: string, version: BibleTranslation, available: boolean) => {
    setScriptureTextStatus((previous) => {
      const key = `${version}:${reference}`;
      return previous[key] === available ? previous : { ...previous, [key]: available };
    });
  }, []);
  const [feedback, setFeedback] = useState<'up' | 'down' | null>(null);
  const activeProposals = response.memory_proposals || [];
  const visibleProposals = activeProposals.map((proposal, idx) => ({proposal, idx})).filter(({idx}) => !dismissedProposals.has(`${itemId}-${idx}`));

  function handleCopy() {
    vibrate(6);
    navigator.clipboard.writeText(response.answer_summary).then(() => {
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    });
  }

  function handleFeedback(type: 'up' | 'down') {
    vibrate(4);
    setFeedback(type);
  }

  return (
    <div data-msg-id={itemId} className="mb-7 animate-fade-in-up">
      {response.provider === 'development-fallback' && (
        <p className="mb-3 text-sm leading-relaxed text-ivory-400">
          {askLang === 'es'
            ? 'La respuesta completa no está disponible. Aquí tienes una guía básica.'
            : 'The full response is unavailable. Here’s some basic guidance.'}
        </p>
      )}

      {/* No theological confidence label in ordinary answers */}

      {/* Scripture-first encouragement */}
      {response.scripture_first_mode === 'ENCOURAGE_SCRIPTURE_FIRST' && response.recommended_scripture.length > 0 && (
        <div className="mb-5">
          <div className="flex items-center gap-2 mb-2">
            <BookOpen size={15} className="text-gold-300" />
            <p className="text-xs uppercase tracking-[0.2em] text-gold-400/80 font-medium">
              {t.letsBegin}
            </p>
          </div>
          <h3 className="font-serif text-2xl text-gold-300 mb-1.5">
            {localizeRef(response.recommended_scripture[0].reference, translation)}
          </h3>
          <p className={`text-ivory-300 ${scale.section} mb-1`}>
            {response.recommended_scripture[0].reading_objective}
          </p>
          <p className="text-ivory-500 text-xs italic mb-3">
            {response.recommended_scripture[0].reason}
          </p>
          <div className="flex flex-col gap-2">
            <button
              onClick={() => onOpenBible(response.recommended_scripture[0].reference)}
              className="btn-primary w-full text-sm"
            >
              <BookOpen size={16} />
              {t.openingMyBible}
            </button>
          </div>
        </div>
      )}

      {/* Scripture recommendation note */}
      {response.scripture_first_mode === 'ANSWER_WITH_SCRIPTURE_RECOMMENDATION' && response.recommended_scripture.length > 0 && (
        <p className="text-ivory-500 text-sm leading-relaxed mb-4">
          <BookOpen size={13} className="text-gold-400/60 inline shrink-0 mr-1 -mt-0.5" />
          Consider reading{' '}
          <span className="text-gold-300 font-semibold">{localizeRef(response.recommended_scripture[0].reference, translation)}</span>
          {' '}first. {response.recommended_scripture[0].reason}
        </p>
      )}

      {/* Divine revelation warning */}
      {response.divine_revelation_claim_detected && response.divine_revelation_response && (
        <div className="mb-5 pl-4 border-l-2 border-error/40">
          <div className="flex items-center gap-2 mb-2">
            <ShieldX size={15} className="text-error shrink-0" />
            <p className="text-xs uppercase tracking-[0.2em] text-error/80 font-medium">
              Scripture is the Standard
            </p>
          </div>
          <div className="space-y-2">
            {response.divine_revelation_response.split('\n\n').map((para, i) => (
              <p key={i} className={`text-ivory-200 ${scale.section} leading-relaxed`}>{para}</p>
            ))}
          </div>
          <p className="text-ivory-500 text-xs italic leading-relaxed mt-2">
            <ShieldCheck size={12} className="inline text-gold-400/60 mr-1 -mt-0.5" />
            SOLAPATH cannot authenticate private revelation. Personal impressions, circumstances, feelings, dreams, or inner thoughts should not be treated as equal to Scripture.
          </p>
        </div>
      )}

      {/* Teacher attribution blocked */}
      {response.teacher_attribution_blocked && (
        <div className="mb-4 flex items-start gap-2">
          <AlertCircle size={14} className="text-clay-400 shrink-0 mt-0.5" />
          <p className="text-ivory-400 text-xs leading-relaxed">{response.teacher_attribution_blocked}</p>
        </div>
      )}

      {/* Human support recommended */}
      {response.human_support_recommended && response.human_support_note && (
        <div className="mb-4 flex items-start gap-2">
          <Hand size={14} className="text-clay-400 shrink-0 mt-0.5" />
          <p className="text-ivory-400 text-xs leading-relaxed">{response.human_support_note}</p>
        </div>
      )}

      {/* MAIN RESPONSE — editorial reading directly on page background */}
      <div className="space-y-4">
        {/* Answer summary — the centerpiece, large serif reading text */}
        <div className="space-y-[0.7em]">
          {renderParagraphs(response.answer_summary, `font-serif ${scale.body} text-ivory-100`, onOpenBible)}
        </div>

        {/* Personal context indicator — subtle, only when memory was used */}
        {memoryEnabled && response.personal_context_items && response.personal_context_items.length > 0 && (
          <div className="pt-0.5">
            <button
              onClick={() => setShowPersonalContext(!showPersonalContext)}
              className="flex items-center gap-1.5 text-ivory-600 hover:text-gold-400/80 transition-colors text-xs no-tap-highlight"
            >
              <Sparkles size={11} />
              {askLang === 'es' ? 'Usé tu historial de estudio' : 'Used your study history'}
              {showPersonalContext ? <ChevronDown size={11} /> : <ChevronRight size={11} />}
            </button>
            {showPersonalContext && (
              <div className="mt-2.5 space-y-2 pl-3.5 border-l border-gold-500/15">
                {response.personal_context_items.map((item, i) => {
                  const friendlyType = askLang === 'es'
                    ? item.source_type === 'bookmark' || item.source_type === 'bible_bookmark' ? 'Versículo guardado'
                      : item.source_type === 'highlight' || item.source_type === 'bible_highlight' ? 'Versículo resaltado'
                      : item.source_type === 'prayer' ? 'Oración'
                      : item.source_type === 'bible_note' ? 'Nota bíblica'
                      : item.source_type === 'ask_conversation' ? 'Conversación anterior'
                      : item.source_type === 'today_walk' ? 'Estudio de hoy'
                      : item.source_type === 'bible_reading' ? 'Lectura bíblica'
                      : 'Registro de estudio'
                    : item.source_type === 'bookmark' || item.source_type === 'bible_bookmark' ? 'Saved verse'
                      : item.source_type === 'highlight' || item.source_type === 'bible_highlight' ? 'Highlighted verse'
                      : item.source_type === 'prayer' ? 'Prayer'
                      : item.source_type === 'bible_note' ? 'Bible note'
                      : item.source_type === 'ask_conversation' ? 'Previous conversation'
                      : item.source_type === 'today_walk' ? "Today's study"
                      : item.source_type === 'bible_reading' ? 'Reading history'
                      : 'Study record';
                  return (
                    <div key={i} className="text-ivory-500 text-xs">
                      <span className="text-ivory-400 font-medium">{friendlyType}</span>
                      {item.scripture_reference ? ` — ${item.scripture_reference}` : ''}
                      {item.topic ? ` — ${item.topic}` : ''}
                      <p className="text-ivory-600 mt-0.5 leading-relaxed">{item.factual_summary}</p>
                    </div>
                  );
                })}
              </div>
            )}
          </div>
        )}

        {/* Inline Scripture blocks — exact local text from active translation */}
        {response.recommended_scripture.map((rec, i) => (
          <ScriptureBlock
            key={i}
            reference={rec.reference}
            translation={translation}
            onTextStatus={onScriptureTextStatus}
            onOpenBible={onOpenBible}
          />
        ))}

        {/* Scripture testing flow — rendered as reading sections */}
        {response.scripture_testing_flow && (
          <div className="space-y-3.5 pt-3 border-t border-ink-700/15">
            {response.scripture_testing_flow.what_scripture_clearly_teaches && (
              <ReadingSection label="What Scripture Clearly Teaches" icon={BookOpen} authority="scripture" content={response.scripture_testing_flow.what_scripture_clearly_teaches} isDemo={response.is_demo} sectionClass={scale.section} />
            )}
            {response.scripture_testing_flow.what_scripture_does_not_say && (
              <ReadingSection label="What Scripture Does Not Say" icon={AlertCircle} authority="explanation" content={response.scripture_testing_flow.what_scripture_does_not_say} isDemo={response.is_demo} sectionClass={scale.section} />
            )}
            {response.scripture_testing_flow.wisdom_considerations && (
              <ReadingSection label="Wisdom Considerations" icon={HelpCircle} authority="application" content={response.scripture_testing_flow.wisdom_considerations} isDemo={response.is_demo} sectionClass={scale.section} />
            )}
            {response.scripture_testing_flow.human_counsel && (
              <ReadingSection label="Human Counsel" icon={UserCheck} authority="explanation" content={response.scripture_testing_flow.human_counsel} isDemo={response.is_demo} sectionClass={scale.section} />
            )}
            {response.scripture_testing_flow.prayer && (
              <ReadingSection label="Prayer" icon={Heart} authority="application" content={response.scripture_testing_flow.prayer} isDemo={response.is_demo} sectionClass={scale.section} />
            )}
          </div>
        )}

        {/* Additional context sections — continuous reading */}
        {response.scripture_context && !response.has_development_content && (
          <div className="pt-3 border-t border-ink-700/15">
            <ReadingSection label={askLang === 'es' ? 'Contexto bíblico' : 'Scripture Context'} icon={Scroll} authority="explanation" content={response.scripture_context} isDemo={response.is_demo} sectionClass={scale.section} />
          </div>
        )}

        {/* Historical theology moved to Sources panel only — not in main answer */}

        {response.other_christian_views && !response.has_development_content && (
          <div className="pt-3 border-t border-ink-700/15">
            <ReadingSection label={askLang === 'es' ? 'Otras vistas cristianas' : 'Other Christian Views'} icon={AlertCircle} authority="explanation" content={response.other_christian_views} isDemo={response.is_demo} sectionClass={scale.section} />
          </div>
        )}

        {response.application && !response.has_development_content && (
          <div className="pt-3 border-t border-ink-700/15">
            <ReadingSection label={askLang === 'es' ? 'Aplicación' : 'Application'} icon={Lightbulb} authority="application" content={response.application} isDemo={response.is_demo} sectionClass={scale.section} />
          </div>
        )}

        {response.prayer_guidance && !response.has_development_content && (
          <div className="pt-3 border-t border-ink-700/15">
            <ReadingSection label={askLang === 'es' ? 'Guía de oración' : 'Prayer Guidance'} icon={Heart} authority="application" content={response.prayer_guidance} isDemo={response.is_demo} sectionClass={scale.section} />
          </div>
        )}
      </div>

      {/* Memory proposals */}
      {ownerId && memoryEnabled && visibleProposals.length > 0 && (
        <div className="mt-4 flex flex-col gap-2">
          {visibleProposals.map(({proposal, idx}) => (
            <MemoryProposalCard
              key={idx}
              proposal={proposal}
              ownerId={ownerId}
              language={askLang}
              onDismiss={() => onDismissProposal(`${itemId}-${idx}`)}
            />
          ))}
        </div>
      )}

      {/* Action bar — primary evidence, secondary utility, tertiary feedback */}
      <div className="mt-5 flex items-center gap-1.5 flex-wrap">
        {/* Primary: evidence actions */}
        <button onClick={onShowBiblicalBasis} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gold-500/8 border border-gold-500/20 text-gold-300/90 text-xs font-medium hover:bg-gold-500/12 hover:border-gold-500/30 transition-all no-tap-highlight">
          <FileText size={12} />
          {t.biblicalBasis}
        </button>
        <button onClick={onShowSources} className="flex items-center gap-1.5 px-3 py-2 rounded-lg bg-gold-500/8 border border-gold-500/20 text-gold-300/90 text-xs font-medium hover:bg-gold-500/12 hover:border-gold-500/30 transition-all no-tap-highlight">
          <ShieldCheck size={12} />
          {t.sources}
        </button>
        {/* Divider */}
        <div className="w-px h-5 bg-ink-600/30 mx-0.5" />
        {/* Secondary: utility */}
        <button onClick={handleCopy} className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-ivory-500 text-xs font-medium hover:text-ivory-300 transition-all no-tap-highlight">
          {copied ? <Check size={12} className="text-sage-400" /> : <Copy size={12} />}
          {copied ? t.copied : t.copy}
        </button>
        <button onClick={onShare} className="flex items-center gap-1.5 px-2.5 py-2 rounded-lg text-ivory-500 text-xs font-medium hover:text-ivory-300 transition-all no-tap-highlight">
          <Share size={12} />
          {t.share}
        </button>
        {/* Divider */}
        <div className="w-px h-5 bg-ink-600/30 mx-0.5" />
        {/* Tertiary: feedback */}
        <button
          onClick={() => handleFeedback('up')}
          className={`flex items-center justify-center w-8 h-8 rounded-lg transition-all no-tap-highlight ${
            feedback === 'up' ? 'bg-sage-500/10 text-sage-400' : 'text-ivory-600 hover:text-ivory-400'
          }`}
          aria-label="Helpful"
        >
          <ThumbsUp size={12} />
        </button>
        <button
          onClick={() => handleFeedback('down')}
          className={`flex items-center justify-center w-8 h-8 rounded-lg transition-all no-tap-highlight ${
            feedback === 'down' ? 'bg-clay-500/10 text-clay-400' : 'text-ivory-600 hover:text-ivory-400'
          }`}
          aria-label="Not helpful"
        >
          <ThumbsDown size={12} />
        </button>
      </div>

      {/* Verification state + concern report */}
      <div className="mt-2.5 flex flex-col gap-1">
        {(() => {
          const vState: VerificationState = response.verification_state ||
            (response.source_confidence === 'verified' ? 'ALL_SOURCES_VERIFIED' :
             response.source_confidence === 'partial' ? 'PARTIALLY_VERIFIED' :
             'SOURCES_UNAVAILABLE');
          const showBadge = vState !== 'NO_EXTERNAL_SOURCES_REQUIRED';
          if (!showBadge) return null;
          const scriptureAvailable = response.recommended_scripture.some((rec) => scriptureTextStatus[`${translation}:${rec.reference}`]);
          const dotColor = scriptureAvailable || vState === 'ALL_SOURCES_VERIFIED' ? 'bg-sage-400' :
            vState === 'PARTIALLY_VERIFIED' ? 'bg-gold-400' : 'bg-ivory-600';
          const label = scriptureAvailable
            ? (askLang === 'es' ? `Texto bíblico disponible (${translation}); la explicación es de SOLAPATH` : `Scripture text available (${translation}); explanation by SOLAPATH`)
            : vState === 'SCRIPTURE_VERIFIED' ? (askLang === 'es' ? 'Fuente bíblica verificada' : 'Scripture source verified')
            : vState === 'ALL_SOURCES_VERIFIED' ? t.allSourcesVerified :
            vState === 'PARTIALLY_VERIFIED' ? t.someSourcesVerified :
            t.sourcesUnavailable;
          return (
            <div className="flex items-center gap-2">
              <div className={`w-2 h-2 rounded-full ${dotColor}`} />
              <p className="text-ivory-600 text-xs">{label}</p>
            </div>
          );
        })()}
        {!response.validation_passed && response.validation_warnings.length > 0 && (() => {
          // Hide internal validator messages from users — only show a clean error
          const hasRealSafetyIssue = response.validation_warnings.some(w =>
            w.includes('Prohibited pattern') && !w.includes('Attribution')
          );
          if (!hasRealSafetyIssue) return null;
          return (
            <div className="flex items-center gap-2">
              <ShieldX size={11} className="text-error shrink-0" />
              <p className="text-error text-xs">{askLang === 'es' ? 'Esta respuesta necesita revisión. Por favor, inténtalo de nuevo.' : 'This response needs review. Please try again.'}</p>
            </div>
          );
        })()}
        <button
          onClick={onReportConcern}
          className="flex items-center gap-1.5 mt-0.5 text-ivory-600 hover:text-clay-400 transition-colors text-xs no-tap-highlight"
        >
          <Flag size={10} />
          {t.reportConcern}
        </button>
      </div>

      {/* Follow-up suggestions — horizontal carousel with page indicator */}
      <FollowUpSuggestions suggestions={generateFollowUps(response, askLang)} onTap={onSuggestionTap} />
    </div>
  );
}

