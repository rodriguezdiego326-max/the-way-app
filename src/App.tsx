import { watchCustomerRecovery } from '@/lib/customerAppleSubscriptions';
import { trackLogin } from '@/lib/sameLogin';
import { watchAudioCleanup } from '@/lib/watchAudioCleanup';
import { resumeDeletedSession, sweepUserDrafts } from '@/lib/productionEngine';
import { useOnboardingReminders } from '@/hooks/useOnboardingReminders';
import { cancelOnboardingReminderWork, releaseOnboardingRemindersForSignOut } from '@/lib/onboardingReminders';
import { lazy, Suspense, useCallback, useEffect, useRef, useState, type ReactNode } from 'react';
import { supabase } from '@/lib/supabase';
import type { Profile, Walk } from '@/lib/types';
import type { OnboardingData } from '@/components/Onboarding';
import SplashScreen from '@/components/SplashScreen';
import Onboarding from '@/components/Onboarding';
import { finishSetup, PendingProfileRemoval } from '@/lib/onboardingSetup';
import { useOwnerLibraryAccess } from '@/hooks/useOwnerLibraryAccess';
import BottomNav, { type Tab } from '@/components/BottomNav';
import OverlayHomeButton from '@/components/OverlayHomeButton';
import TodayScreen from '@/screens/TodayScreen';
import BibleScreen from '@/screens/BibleScreen';
import BibleModeScreen from '@/screens/BibleModeScreen';
import { parsePassageReference } from '@/lib/passageParser';
import AskScreen from '@/screens/AskScreen';
import PrayerScreen from '@/screens/PrayerScreen';
import YouScreen from '@/screens/YouScreen';
import ProfileHubScreen from '@/screens/ProfileHubScreen';
import FamilyScreen from '@/screens/FamilyScreen';
import ReachScreen from '@/screens/ReachScreen';
import LibrarySearchScreen from '@/screens/LibrarySearchScreen';
import { isDevOverlayType } from '@/lib/devOverlayTypes';
import ErrorBoundary from '@/components/ErrorBoundary';
import OfflineReadingBoundary from '@/components/OfflineReadingBoundary';
import OfflineBibleScreen from '@/screens/OfflineBibleScreen';
import WelcomeScreen from '@/components/WelcomeScreen';
import BrandMark from '@/components/BrandMark';
import type { BibleTranslation } from '@/lib/bibleTypes';
import type { AskHandoffContext, ChildAskedHandoff, SermonAskHandoff } from '@/lib/askHandoff';
import { OPEN_SERMON_RECORDER_EVENT, useSermonRecording } from '@/hooks/sermonRecordingContext';
import InviteRoutePreview from '@/components/invite/InviteRoutePreview';
import { clearPendingInvite, loadInviteRoute, startInviteLinkListener, type InviteRoute } from '@/lib/inviteRouter';
import { LanguageProvider, useLanguage } from '@/lib/i18n';
import { clearSignInLanguage, requestedSignInLanguage } from '@/lib/signInLanguage';
import AppGuideScreen from '@/screens/AppGuideScreen';
import PurposeFilmPlayer, { PURPOSE_FILM_SOURCES } from '@/components/PurposeFilmPlayer';

const DevOverlayRenderer = import.meta.env.DEV
  ? lazy(() => import('@/components/DevOverlayRenderer'))
  : null;

function getInitialTranslation(): BibleTranslation {
  if (typeof localStorage === 'undefined') return 'WEB';
  const saved = localStorage.getItem('solapath_translation');
  return saved === 'RV1909' ? 'RV1909' : 'WEB';
}

// Phase 8 imports
import TogetherScreen from '@/screens/TogetherScreen';
import ActivityScreen from '@/screens/ActivityScreen';
import AnnouncementsScreen from '@/screens/AnnouncementsScreen';
import ActivityPreferencesSheet from '@/components/ActivityPreferencesSheet';
import JoinCircleScreen from '@/screens/JoinCircleScreen';
import CircleHomeScreen from '@/screens/CircleHomeScreen';
import CircleSermonDiscussionsScreen from '@/screens/CircleSermonDiscussionsScreen';
import CircleSermonDiscussionDetailScreen from '@/screens/CircleSermonDiscussionDetailScreen';
import FamilySermonDiscussionsScreen from '@/screens/FamilySermonDiscussionsScreen';
import FamilySermonDiscussionDetailScreen from '@/screens/FamilySermonDiscussionDetailScreen';
import CreateCircleScreen from '@/screens/CreateCircleScreen';
import PrayerTogetherScreen from '@/screens/PrayerTogetherScreen';
import ScriptureTogetherScreen from '@/screens/ScriptureTogetherScreen';
import CheckInScreen from '@/screens/CheckInScreen';
import EncouragementScreen from '@/screens/EncouragementScreen';
import AccountabilityScreen from '@/screens/AccountabilityScreen';
import MyChurchScreen from '@/screens/MyChurchScreen';
import AdminApprovalCenterScreen from '@/screens/AdminApprovalCenterScreen';
import SundayModeScreen from '@/screens/SundayModeScreen';
import SermonNotesScreen from '@/screens/SermonNotesScreen';
import SermonAssistantScreen from '@/screens/SermonAssistantScreen';
import LiveSermonTranslatorScreen from '@/screens/LiveSermonTranslatorScreen';
import ChurchLiveTranslationScreen from '@/screens/ChurchLiveTranslationScreen';
import SermonRecordingScreen from '@/screens/SermonRecordingScreen';
import SermonRecordingDetailScreen from '@/screens/SermonRecordingDetailScreen';
import SermonFollowUpScreen from '@/screens/SermonFollowUpScreen';
import ContinueSundayScreen from '@/screens/ContinueSundayScreen';
import SermonCompanionScreen from '@/screens/SermonCompanionScreen';
import AskMyPastorScreen from '@/screens/AskMyPastorScreen';
import ChurchStudiesScreen from '@/screens/ChurchStudiesScreen';
import ManageChurchStudiesScreen from '@/screens/ManageChurchStudiesScreen';
import SmallGroupModeScreen from '@/screens/SmallGroupModeScreen';
import ChurchPrayerScreen from '@/screens/ChurchPrayerScreen';
import type { Circle, CircleSermonDiscussion, Sermon } from '@/lib/togetherTypes';
import type { ActivityItem } from '@/lib/activityTypes';
import { loadCircleForActivity, resolveActivityDestination } from '@/lib/activityRouter';
import { useActivityUnread } from '@/hooks/useActivityUnread';
import { refreshPushState, releasePushForSignOut, startPushRuntime } from '@/lib/pushNotifications';
import { fetchActivityById, markActivityRead } from '@/lib/activityEngine';
import type { ScriptureResume } from '@/screens/ScriptureTogetherScreen';
import type { FamilySermonDiscussion } from '@/lib/familyTypes';

// Phase 9 imports
import LegacyHomeScreen from '@/screens/LegacyHomeScreen';
import MyJourneyScreen from '@/screens/MyJourneyScreen';
import LifeSeasonsScreen from '@/screens/LifeSeasonsScreen';
import GodsFaithfulnessScreen from '@/screens/GodsFaithfulnessScreen';
import PrayerHistoryScreen from '@/screens/PrayerHistoryScreen';
import ScriptureThatCarriedMeScreen from '@/screens/ScriptureThatCarriedMeScreen';
import TestimonyScreen from '@/screens/TestimonyScreen';
import FamilyLegacyScreen from '@/screens/FamilyLegacyScreen';
import LettersScreen from '@/screens/LettersScreen';
import MilestonesScreen from '@/screens/MilestonesScreen';
import LegacyVaultScreen from '@/screens/LegacyVaultScreen';
import YearInReviewScreen from '@/screens/YearInReviewScreen';
import LegacySearchScreen from '@/screens/LegacySearchScreen';
import BuildLegacyScreen from '@/screens/BuildLegacyScreen';

// Phase 10 imports
import { regularAccountExport } from '@/lib/regularAccountExport';
import PrivacyCenterScreen from '@/screens/PrivacyCenterScreen';
import BetaFeedbackScreen from '@/screens/BetaFeedbackScreen';

// Phase 11 imports

type AppState = 'splash' | 'onboarding' | 'app';

// Both isolated TestFlight targets deliberately disable realtime, native push
// and receipt recovery. Keep the customer fixture's distinct Vite mode and
// auth namespace; do not enable a transport that its package explicitly denies.
const stagingCustomerDevice = import.meta.env?.MODE === 'staging-customer-device';
const stagingRecovery = import.meta.env?.MODE === 'staging-recovery' || stagingCustomerDevice;

// A restart during sign-out must not restore private screens. This local
// marker can only require an explicit retry. It never authorizes a logout.
const pendingExitKey = 'solapath_pending_exit_v1';
async function exitDigest(owner: string) {
  const input = new TextEncoder().encode('solapath-exit-v1/' + owner);
  const bytes = new Uint8Array(await crypto.subtle.digest('SHA-256', input));
  return Array.from(bytes, n => n.toString(16).padStart(2, '0')).join('');
}
function pendingExit() {
  try { return window.localStorage.getItem(pendingExitKey); }
  catch { return null; }
}

// Missing profiles include brand-new users and interrupted deletions.
// This is a routing hint only. The database separately enforces deletion.
async function pendingProfileRemoval(): Promise<boolean> {
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<false>(resolve => {
      timer = setTimeout(() => { resolve(false); controller.abort(); }, 4000);
    });
    const result = await Promise.race([
      supabase.rpc('my_account_removal_pending_v1').abortSignal(controller.signal),
      deadline,
    ]);
    return result !== false && !result.error && result.data === true;
  } catch {
    // Older services and offline sessions retain the manual Account options path.
    return false;
  } finally {
    clearTimeout(timer);
  }
}

async function readEntryProfile(userId: string) {
  const query = supabase.from('profiles').select('*').eq('id', userId);
  if (!stagingRecovery) return query.maybeSingle();

  // Include session lookup in the deadline. A transport timeout alone cannot
  // catch a stall that happens before fetch. Late replies must not route the app.
  const controller = new AbortController();
  let timer: ReturnType<typeof setTimeout> | undefined;
  try {
    const deadline = new Promise<never>((_, reject) => {
      timer = setTimeout(() => {
        reject(new Error('staging_profile_timeout'));
        controller.abort();
      }, 15000);
    });
    return await Promise.race([query.abortSignal(controller.signal).maybeSingle(), deadline]);
  } finally {
    clearTimeout(timer);
  }
}

export type Overlay =
  | { type: 'none' }
  | { type: 'bible-mode'; walk: Walk; mode: 'physical' | 'in-app' }
  | { type: 'bible-reader'; walk: Walk }
  | { type: 'bible-reference'; book: string; chapter: number; verseStart: number | null; verseEnd: number | null; returnTo?: 'church_studies'; returnOverlay?: Overlay }
  | { type: 'profile_hub' }
  | { type: 'family' }
  | { type: 'reach' }
  | { type: 'library_search' }
  | { type: 'admin_sources' }
  | { type: 'retrieval_debug' }
  | { type: 'rag_tests' }
  | { type: 'phase6_tests' }
  | { type: 'qa_dashboard' }
  | { type: 'source_batches' }
  | { type: 'release_gate' }
  | { type: 'production_status' }
  // Phase 8 overlays
  | { type: 'together' }
  | { type: 'activity' }
  | { type: 'notifications' }
  | { type: 'announcements' }
  | { type: 'together_join_code' }
  | { type: 'circle_home'; circle: Circle }
  | { type: 'circle_sermon_discussions'; circle: Circle }
  | { type: 'circle_sermon_discussion'; circle: Circle; discussion: CircleSermonDiscussion }
  | { type: 'family_sermon_discussions' }
  | { type: 'family_sermon_discussion'; discussion: FamilySermonDiscussion }
  | { type: 'create_circle' }
  | { type: 'prayer_together'; circle?: Circle }
  | { type: 'scripture_together'; circle?: Circle; resume?: ScriptureResume }
  | { type: 'check_in'; circle?: Circle }
  | { type: 'encouragement'; circle?: Circle; pickedCircle?: Circle }
  | { type: 'accountability'; circle?: Circle }
  | { type: 'my_church' }
  | { type: 'admin_approval_center' }
  | { type: 'sunday_mode' }
  | { type: 'sermon_notes' }
  | { type: 'sermon_assistant' }
  | { type: 'live_sermon_translator' }
  | { type: 'church_live_translation' }
  | { type: 'sermon_recording' }
  | { type: 'sermon_recording_detail'; recordingId: string; fresh: boolean; interrupted: boolean; initialView?: 'details' | 'insights' }
  | { type: 'sermon_follow_up'; sermon: Sermon }
  | { type: 'continue_sunday' }
  | { type: 'sermon_companion'; sermon: Sermon }
  | { type: 'ask_my_pastor'; sermon: Sermon }
  | { type: 'church_studies' }
  | { type: 'manage_church_studies' }
  | { type: 'small_groups' }
  | { type: 'church_prayer' }
  | { type: 'purpose_film' }
  | { type: 'app_guide' }
  | { type: 'phase8_tests' }
  // Phase 9 overlays
  | { type: 'legacy_home' }
  | { type: 'legacy_journey' }
  | { type: 'legacy_seasons' }
  | { type: 'legacy_faithfulness' }
  | { type: 'legacy_prayer_history' }
  | { type: 'legacy_scripture' }
  | { type: 'legacy_testimony' }
  | { type: 'legacy_family' }
  | { type: 'legacy_letters' }
  | { type: 'legacy_milestones' }
  | { type: 'legacy_vault' }
  | { type: 'legacy_year_review' }
  | { type: 'legacy_search' }
  | { type: 'legacy_build' }
  | { type: 'phase9_tests' }
  // Phase 10 overlays
  | { type: 'privacy_center' }
  | { type: 'system_health' }
  | { type: 'ai_usage' }
  | { type: 'beta_feedback' }
  | { type: 'feature_flags' }
  | { type: 'legal_placeholders' }
  | { type: 'production_readiness' }
  | { type: 'phase10_tests' }
  // Phase 11 overlays
  | { type: 'phase11_tests' }
  | { type: 'mobile_build_guide' };

function AppContent({ onReadOfflineBible }: { onReadOfflineBible: () => void }) {
  const { language, setLanguage } = useLanguage();
  const [appState, setAppState] = useState<AppState>('splash');
  const [activeTab, setActiveTab] = useState<Tab>('today');
  const [profile, setProfile] = useState<Profile | null>(null);
  const [overlay, setOverlay] = useState<Overlay>({ type: 'none' });
  const [inviteRoute, setInviteRoute] = useState<InviteRoute | null>(loadInviteRoute);

  useEffect(() => startInviteLinkListener(setInviteRoute), []);

  useEffect(() => {
    const openRecorder = () => setOverlay({ type: 'sermon_recording' });
    window.addEventListener(OPEN_SERMON_RECORDER_EVENT, openRecorder);
    return () => window.removeEventListener(OPEN_SERMON_RECORDER_EVENT, openRecorder);
  }, []);
  const [session, setSession] = useState<{ user: { id: string; email?: string } | null } | null>(null);
  const exitRef = useRef<{ owner: string; busy: boolean } | null>(null);
  const exitDigestRef = useRef<string | null>(null);
  const [exitState, setExitState] = useState<'idle' | 'working' | 'retry' | 'reading'>('idle');
  const { recorder: { setOwner: setRecordingOwner } } = useSermonRecording();
  useEffect(() => {
    setRecordingOwner(session?.user?.id ?? null);
    return () => setRecordingOwner(null);
  }, [session?.user?.id, setRecordingOwner]);
  useEffect(() => {
    const owner = session?.user?.id;
    if (!owner) return;
    return watchAudioCleanup(owner);
  }, [session?.user?.id]);

  const [authLoading, setAuthLoading] = useState(true);
  // Bind child callbacks to the render that supplied them. Capturing the
  // generation only when a delayed child callback finally fires would bind
  // the old profile/notification to the new login instead.
  const authGenerationRef = useRef(0);
  const renderAuthGeneration = authGenerationRef.current;
  const currentView = () => renderAuthGeneration === authGenerationRef.current;
  const { counts: activityCounts, refresh: refreshActivity } = useActivityUnread(
    stagingRecovery || authLoading ? null : session?.user?.id ?? null,
    renderAuthGeneration,
  );
  const [profileLoading, setProfileLoading] = useState(false);
  const [profileLanguageError, setProfileLanguageError] = useState(false);
  const [profileLoadError, setProfileLoadError] = useState(false);
  const [setupLanguage, setSetupLanguage] = useState<'en'|'es'|null>(null);
  const [askContext, setAskContext] = useState<string | AskHandoffContext | ChildAskedHandoff | SermonAskHandoff | null>(null);
  const [sermonAskRecordingId, setSermonAskRecordingId] = useState<string | null>(null);
  const [activeAskConversationId, setActiveAskConversationId] = useState<string | null>(null);
  const [askKeyboardOpen, setAskKeyboardOpen] = useState(false);
  const [activeChurchId, setActiveChurchId] = useState<string | null>(null);
  const [globalTranslation, setGlobalTranslation] = useState<BibleTranslation>(getInitialTranslation);

  async function handleTranslationChange(tr: BibleTranslation) {
    if (authLoading || !currentView()) return;
    // Bible translation is an in-reader preference. It must not change the
    // app UI language or remount/restart the application.
    setGlobalTranslation(tr);
    if (typeof localStorage !== 'undefined') {
      localStorage.setItem('solapath_translation', tr);
    }

    if (profile?.id) {
      const { error } = await supabase
        .from('profiles')
        .update({ preferred_translation: tr })
        .eq('id', profile.id);
      if (!currentView()) return;
      if (error) {
        console.error('[App] preferred Bible translation sync failed', error);
      } else {
        setProfile((current) => currentView() && current?.id === profile.id
          ? { ...current, preferred_translation: tr } : current);
      }
    }
  }

  const loadProfile = useCallback(async () => {
    if (authLoading || profileLoading) return;
    if (renderAuthGeneration !== authGenerationRef.current || !session?.user?.id) return;
    const gen = renderAuthGeneration;
    setProfileLoading(true);
    setProfileLoadError(false);
    const userId = session.user.id;
    try {
    const { data, error } = await readEntryProfile(userId);

    if (gen !== authGenerationRef.current) return;

    if (error) {
      console.error('[App] loadProfile error', { code: error.code });
      setProfileLoadError(true);
      return;
    }

    if (data) {
      let loadedProfile = data as Profile;
      const requested = requestedSignInLanguage(session.user.email);
      if (requested && requested !== loadedProfile.app_language) {
        // Persist the explicit sign-in choice before loading the signed-in UI.
        // Scope the write to the authenticated account and verify the returned row.
        const { data: updated, error: languageError } = await supabase
          .from('profiles')
          .update({ app_language: requested, preferred_translation: requested === 'es' ? 'RV1909' : 'WEB' })
          .eq('id', userId)
          .select('*')
          .maybeSingle();
        if (gen !== authGenerationRef.current) return;
        if (languageError || !updated || updated.app_language !== requested) {
          setProfileLanguageError(true);
          setProfileLoading(false);
          return;
        }
        loadedProfile = updated as Profile;
      }
      clearSignInLanguage();
      setProfileLanguageError(false);
      const loadedLanguage = loadedProfile.app_language === 'es' ? 'es' : 'en';
      const loadedTranslation: BibleTranslation =
        loadedProfile.preferred_translation === 'RV1909' || loadedProfile.preferred_translation === 'WEB'
          ? loadedProfile.preferred_translation
          : loadedLanguage === 'es' ? 'RV1909' : 'WEB';
      setProfile(loadedProfile);
      setGlobalTranslation(loadedTranslation);
      setLanguage(loadedLanguage);
      // setLanguage sets a bundled default; restore the account's actual Bible
      // preference afterwards, including when it differs from the UI language.
      if (typeof localStorage !== 'undefined') {
        localStorage.setItem('solapath_translation', loadedTranslation);
      }
      if (!loadedProfile.onboarding_completed) {
        setAppState('onboarding');
      } else {
        setAppState('app');
        // Intro and full guide are available on Today and Explore, never a launch gate.
      }
    } else {
      const pending = await pendingProfileRemoval();
      if (gen !== authGenerationRef.current) return;
      if (pending) {
        const requested = requestedSignInLanguage(session.user.email);
        if (requested) setLanguage(requested);
        setOnboardingError('account_closure_pending');
      }
      clearSignInLanguage();
      setProfile(null);
      setAppState('onboarding');
    }
    } catch {
      if (gen === authGenerationRef.current) setProfileLoadError(true);
    } finally {
      if (gen === authGenerationRef.current) setProfileLoading(false);
    }
  }, [authLoading, profileLoading, renderAuthGeneration, session, setLanguage]);

  useEffect(() => {
    if (authLoading || appState !== 'app' || profile || profileLoading || profileLoadError || profileLanguageError || !session) return;
    loadProfile();
  }, [authLoading, appState, profile, profileLoading, profileLoadError, profileLanguageError, session, loadProfile]);

  const [onboardingSaving, setOnboardingSaving] = useState(false);
  const [onboardingError, setOnboardingError] = useState<string | null>(null);
  const onboardingLock = useRef(false);

  useEffect(() => {
    let active = true;
    let receivedEvent = false;
    let currentUserId: string | null = null;
    // The last observed login is retained in memory only. An ordinary JWT
    // refresh stays in the same session; a new session to the same profile
    // must retire private UI and outstanding profile work just like a switch.
    let currentLogin: ReturnType<typeof trackLogin> | null = null;
    let revision = 0;
    const receiveSession = (next: typeof session) => {
      const stamp = ++revision;
      const owner = next?.user?.id;
      if (!owner) {
        setSession(null);
        setAuthLoading(false);
        return;
      }
      // Resolve the key before exposing a session. This makes recording
      // the user's sign-out intent synchronous, even on immediate close.
      void exitDigest(owner).catch(() => null).then(digest => {
        if (!active || stamp !== revision || exitRef.current) return;
        exitDigestRef.current = digest;
        const stored = pendingExit();
        if (stored && (!digest || stored === digest)) {
          exitRef.current = { owner, busy: false };
          setSession(null);
          setExitState('retry');
        } else {
          setSession(next);
        }
        setAuthLoading(false);
      });
    };
    const invalidateProfileWork = () => { authGenerationRef.current++; };
    supabase.auth.getSession().then(({ data: { session: s } }) => {
      // A later Auth event takes precedence over a delayed startup read.
      if (!active || receivedEvent) return;
      currentUserId = s?.user.id ?? null;
      currentLogin = s ? trackLogin(s) : null;
      receiveSession(s);
    }).catch(() => {
      // Keep the public offline reader reachable if stored-session recovery fails.
      // This does not sign out, synthesize a profile, or complete onboarding.
      if (active && !receivedEvent) setAuthLoading(false);
    });
    const { data: sub } = supabase.auth.onAuthStateChange((event, s) => {
      if (!active) return;
      receivedEvent = true;
      const signedOut = event === 'SIGNED_OUT' || !s;
      const nextUserId = signedOut ? null : s.user.id;
      if (exitRef.current && nextUserId) {
        // A refresh cannot reopen the session being removed. A different
        // login cancels the old cleanup before it can sign out that user.
        if (exitRef.current.owner === nextUserId) return;
        exitRef.current = null;
        setExitState('idle');
      }
      // A direct switch or a new login to the same profile invalidates the
      // old private views and pending confirmations. Keep a same-profile
      // recording owner intact: sending it through null would finalize an
      // active native capture. The loading boundary hides private screens
      // until the replacement login has passed the existing identity check.
      const profileChanged = currentUserId !== null && currentUserId !== nextUserId;
      const loginReplaced = !signedOut && currentLogin !== null && !currentLogin(s);
      if (signedOut || profileChanged || loginReplaced) {
        if (signedOut || profileChanged) setSession(null);
        if (!signedOut) setAuthLoading(true);
        if (event === 'SIGNED_OUT') clearSignInLanguage();
        setProfileLanguageError(false);
        setProfileLoadError(false);
        setSetupLanguage(null);
        cancelOnboardingReminderWork();
        invalidateProfileWork();
        setAppState('app');
        setProfile(null);
        setProfileLoading(false);
        setOverlay({ type: 'none' });
        setActiveTab('today');
        onboardingLock.current = false;
        setOnboardingSaving(false);
        setOnboardingError(null);
        setAskContext(null);
        setActiveAskConversationId(null);
        setSermonAskRecordingId(null);
        setActiveChurchId(null);
        setAskKeyboardOpen(false);
        setInviteRoute(loadInviteRoute());
        setPendingPushActivityId(null);
      }
      currentUserId = nextUserId;
      currentLogin = !signedOut && s ? trackLogin(s) : null;
      receiveSession(signedOut ? null : s);
    });
    return () => {
      active = false;
      exitRef.current = null;
      invalidateProfileWork();
      sub.subscription.unsubscribe();
    };
  }, []);

  const signedInUserId = session?.user?.id ?? null;
  useEffect(() => {
    if (stagingRecovery || !signedInUserId) return;
    return watchCustomerRecovery(signedInUserId);
  }, [signedInUserId]);
  useEffect(() => {
    if (!signedInUserId) return;
    const sweep = () => sweepUserDrafts(signedInUserId);
    const onVisible = () => { if (document.visibilityState === 'visible') sweep(); };
    sweep();
    document.addEventListener('visibilitychange', onVisible);
    return () => document.removeEventListener('visibilitychange', onVisible);
  }, [signedInUserId]);

  const ownerLibraryScope = overlay.type === 'library_search' ? 'search' : overlay.type === 'none' && activeTab === 'explore' ? 'explore' : null;
  const ownerLibraryAccess = useOwnerLibraryAccess(signedInUserId, ownerLibraryScope);
  const reminders = useOnboardingReminders(signedInUserId, appState === 'onboarding', setupLanguage ?? language);
  const [pendingPushActivityId, setPendingPushActivityId] = useState<string | null>(null);
  const refreshActivityRef = useRef(refreshActivity);
  refreshActivityRef.current = refreshActivity;

  useEffect(() => {
    let cancelled = false;
    let stop: (() => void) | undefined;
    void startPushRuntime({
      onTap: (activityId) => setPendingPushActivityId(activityId),
      onForeground: () => void refreshActivityRef.current(),
    }).then((off) => {
      if (cancelled) off();
      else stop = off;
    });
    return () => {
      cancelled = true;
      stop?.();
    };
  }, []);

  useEffect(() => {
    if (signedInUserId) void refreshPushState().catch(() => undefined);
  }, [signedInUserId]);

  useEffect(() => {
    if (authLoading || !currentView() || !pendingPushActivityId || !signedInUserId || !profile || inviteRoute) return;
    const activityId = pendingPushActivityId;
    const generation = renderAuthGeneration;
    setPendingPushActivityId(null);
    void (async () => {
      const item = await fetchActivityById(activityId).catch(() => null);
      if (generation !== authGenerationRef.current) return;
      setOverlay({ type: 'activity' });
      if (!item) return;
      await markActivityRead([item.id]).catch(() => undefined);
      if (generation !== authGenerationRef.current) return;
      void refreshActivityRef.current();
      await handleOpenActivity(item);
    })();
  }, [pendingPushActivityId, signedInUserId, profile, inviteRoute, authLoading, renderAuthGeneration]);

  async function handleOpenActivity(item: ActivityItem) {
    if (authLoading || !currentView() || !signedInUserId) return;
    const destination = resolveActivityDestination(item);
    if (!destination) return;
    if (destination.kind === 'family') {
      setOverlay({ type: 'family' });
      return;
    }
    try {
      const circle = await loadCircleForActivity(destination.circleId);
      if (currentView() && circle) setOverlay({ type: 'circle_home', circle });
    } catch {
      // Stay on the Activity feed if the Circle cannot be loaded.
    }
  }

  async function handleSignOut() {
    if (!currentView()) return;
    const owner = exitRef.current?.owner ?? signedInUserId;
    if (!owner || exitRef.current?.busy) return;
    const exit = { owner, busy: true };
    exitRef.current = exit;
    const digest = exitDigestRef.current;
    try {
      if (digest) window.localStorage.setItem(pendingExitKey, digest);
    } catch { /* Still attempt server and secure session removal. */ }
    setExitState('working');
    // Unmount private screens and stop purchase recovery before awaiting
    // cleanup. The welcome screen requires confirmed session removal.
    authGenerationRef.current++;
    onboardingLock.current = false;
    setOnboardingSaving(false);
    setOnboardingError(null);
    setSession(null);
    clearSignInLanguage();
    setProfileLanguageError(false);
    setProfileLoadError(false);
    setSetupLanguage(null);
    setPendingPushActivityId(null);
    setProfileLoading(false);
    setAuthLoading(false);
    setAppState('app');
    setProfile(null);
    setOverlay({ type: 'none' });
    setActiveTab('today');
    setInviteRoute(loadInviteRoute());
    try {
      await releaseOnboardingRemindersForSignOut(owner);
      if (exitRef.current !== exit) return;
      await releasePushForSignOut();
      if (exitRef.current !== exit) return;
      const before = await supabase.auth.getSession();
      if (exitRef.current !== exit) return;
      if (before.error || (before.data.session && before.data.session.user.id !== owner)) throw Error('session_changed');
      const result = await supabase.auth.signOut();
      if (exitRef.current !== exit) return;
      if (result.error) throw Error('sign_out_failed');
      const after = await supabase.auth.getSession();
      if (exitRef.current !== exit) return;
      if (after.error || after.data.session) throw Error('session_remains');
      if (digest && pendingExit() === digest) window.localStorage.removeItem(pendingExitKey);
      exitRef.current = null;
      setExitState('idle');
    } catch {
      if (exitRef.current !== exit) return;
      exit.busy = false;
      setExitState('retry');
    }
  }

  async function handleOnboardingComplete(data: OnboardingData) {
    if (authLoading || !currentView() || onboardingLock.current || onboardingSaving) return;
    const userId = session?.user?.id;
    const current = currentView;
    const fail = () => setOnboardingError(data.app_language === 'es' ? 'No se pudo confirmar el perfil. Verifica tu conexión e inténtalo de nuevo.' : 'Could not confirm your profile. Check your connection and try again.');
    if (!userId) { fail(); return; }
    onboardingLock.current = true;
    setOnboardingSaving(true);
    setOnboardingError(null);
    try {
      const created = await finishSetup({
        read: async () => {
          const r = await supabase.from('profiles').select('*').eq('id', userId).maybeSingle();
          return { data: r.data as Profile | null, error: r.error };
        },
        insert: async payload => {
          const r = await supabase.from('profiles').insert({ ...payload, id: userId, guide_completed_at: null }).select('*').maybeSingle();
          return { data: r.data as Profile | null, error: r.error };
        },
        updateIncomplete: async payload => {
          const r = await supabase.from('profiles').update(payload).eq('id', userId).eq('onboarding_completed', false).select('*').maybeSingle();
          return { data: r.data as Profile | null, error: r.error };
        },
      }, userId, data, current);
      if (!current()) return;
      // Profile preferences are sufficient. Do not create duplicate memory
      // copies, change AI consent, or call the welcome sender here.
      const savedLanguage = created.app_language === 'es' ? 'es' : 'en';
      const savedTranslation: BibleTranslation = created.preferred_translation === 'RV1909' || created.preferred_translation === 'WEB' ? created.preferred_translation : savedLanguage === 'es' ? 'RV1909' : 'WEB';
      clearSignInLanguage();
      setProfile(created);
      setAppState('app');
      setActiveTab('today');
      setOverlay({ type: 'none' });
      setGlobalTranslation(savedTranslation);
      setLanguage(savedLanguage);
      try { localStorage.setItem('solapath_translation', savedTranslation); } catch { /* preference already saved on profile */ }
    } catch (error) {
      if (current()) {
        if (error instanceof PendingProfileRemoval) setOnboardingError('account_closure_pending');
        else fail();
      }
    } finally {
      // A replacement login may already have started its own setup.
      if (current()) {
        onboardingLock.current = false;
        setOnboardingSaving(false);
      }
    }
  }

  async function handleGuideComplete() {
    if (authLoading || !currentView()) return;
    if (profile?.id && profile.id === session?.user?.id) {
      const completedAt = new Date().toISOString();
      const { data: updated, error } = await supabase
        .from('profiles')
        .update({ guide_completed_at: completedAt })
        .eq('id', profile.id)
        .select('*')
        .maybeSingle();
      if (!currentView()) return;
      if (error) {
        console.error('[App] guide completion save failed', error);
      } else if (updated?.id === profile.id && typeof updated.guide_completed_at === 'string') {
        // The guide updates only this field. Do not replace newer preferences
        // with a full profile snapshot returned by the earlier request.
        setProfile(current => currentView() && current?.id === profile.id
          ? { ...current, guide_completed_at: updated.guide_completed_at } : current);
      }
    }
    if (currentView()) setOverlay({ type: 'none' });
  }

  function handleStartWalk(walk: Walk) {
    setOverlay({ type: 'bible-mode', walk, mode: 'physical' });
  }

  function handleReadInApp(walk: Walk) {
    setOverlay({ type: 'bible-reader', walk });
  }

  function handleOpenChurchStudyPassage(passageReference: string): boolean {
    const parsed = parsePassageReference(passageReference);
    if (!parsed) return false;
    setOverlay({ type: 'bible-reference', book: parsed.book, chapter: parsed.chapter, verseStart: parsed.verseStart, verseEnd: parsed.verseEnd, returnTo: 'church_studies' });
    return true;
  }

  function handleOpenBibleReference(book: string, chapter: number, verseStart: number | null, verseEnd: number | null) {
    setOverlay({
      type: 'bible-reference', book, chapter, verseStart, verseEnd,
      returnOverlay: overlay.type === 'sermon_recording_detail' ? overlay : undefined,
    });
  }

  function handleOpenDiscussionScripture(reference: string, detail: Overlay): boolean {
    const parsed = parsePassageReference(reference);
    if (!parsed) return false;
    setOverlay({ type: 'bible-reference', book: parsed.book, chapter: parsed.chapter, verseStart: parsed.verseStart, verseEnd: parsed.verseEnd, returnOverlay: detail });
    return true;
  }

  function handleExitBibleMode() {
    setOverlay({ type: 'none' });
  }

  function handleReflectionComplete() {
    setOverlay({ type: 'none' });
    setActiveTab('today');
  }

  function handleHelpMeUnderstand(walk: Walk) {
    setOverlay({ type: 'none' });
    setActiveTab('ask');
    setAskContext(walk.passage_reference);
  }

  function handleProfileUpdate() {
    loadProfile();
  }

  function handleOverlayHome() {
    setOverlay({ type: 'none' });
    setActiveTab('today');
  }

  function renderOverlayWithHome(content: ReactNode) {
    return (
      <ErrorBoundary>
        <>
          {content}
          <OverlayHomeButton onHome={handleOverlayHome} />
        </>
      </ErrorBoundary>
    );
  }

  // Keep the retry state mounted while reading. The ordinary offline entry
  // point remounts the signed-in shell when the reader returns.
  if (exitState === 'reading') {
    return <ErrorBoundary><OfflineBibleScreen onReturnToApp={() => setExitState('retry')} /></ErrorBoundary>;
  }
  if (exitState !== 'idle') {
    const es = language === 'es';
    return <div className="app-container bg-ink-950 min-h-screen flex flex-col items-center justify-center px-6 gap-4">
      {exitState === 'working'
        ? <p role="status">{es ? 'Cerrando sesión…' : 'Signing out…'}</p>
        : <>
          <p role="alert" className="text-ivory-300 text-sm text-center">{es
            ? 'No pudimos confirmar el cierre de sesión. Revisa tu conexión y vuelve a intentarlo antes de compartir este dispositivo.'
            : 'We couldn’t confirm sign-out. Check your connection and try again before sharing this device.'}</p>
          <button type="button" className="btn-primary" onClick={() => void handleSignOut()}>{es ? 'Reintentar cerrar sesión' : 'Try signing out again'}</button>
          <button type="button" className="btn-secondary" onClick={() => setExitState('reading')}>{es ? 'Leer la Biblia sin conexión' : 'Read Bible offline'}</button>
        </>}
    </div>;
  }

  if (appState === 'splash') {
    return <SplashScreen onComplete={() => setAppState('app')} />;
  }

  // The first render with a restored session precedes the profile effect.
  // Keep Today unmounted until the current login's profile has determined the route.
  const awaitingProfile = session && !profileLoadError && !profileLanguageError;
  if (authLoading || (appState === 'app' && !profile && (profileLoading || awaitingProfile))) {
    return (
      <ErrorBoundary>
        <div className="app-container bg-ink-950 bg-parchment min-h-screen flex flex-col items-center justify-center px-6">
          <div className="w-16 h-16 rounded-2xl overflow-hidden mx-auto mb-6 animate-pulse">
            <BrandMark size={64} />
          </div>
          <h1 className="font-serif text-3xl text-ivory-50 tracking-tight mb-2">SOLAPATH</h1>
          <p className="text-ivory-500 text-sm">Loading...</p>
          <button type="button" className="btn-secondary mt-6" onClick={onReadOfflineBible}>
            {language === 'es' ? 'Leer la Biblia sin conexión' : 'Read Bible offline'}
          </button>
        </div>
      </ErrorBoundary>
    );
  }

  if (!session) {
    return <WelcomeScreen onAuthed={loadProfile} onReadOfflineBible={onReadOfflineBible} />;
  }

  if (profileLoadError && !profile) {
    return <div className="app-container bg-ink-950 bg-parchment min-h-screen flex flex-col items-center justify-center px-6 gap-4">
      <h1 className="font-serif text-2xl text-ivory-50">{language === 'es' ? 'No se pudo cargar tu perfil' : 'Could not load your profile'}</h1>
      <p role="alert" className="text-ivory-400 text-sm text-center">{language === 'es' ? 'No se ha confirmado el estado de tu perfil. Verifica tu conexión e inténtalo de nuevo.' : 'Your profile status could not be confirmed. Check your connection and try again.'}</p>
      <button type="button" className="btn-primary w-full" disabled={profileLoading} onClick={() => void loadProfile()}>{language === 'es' ? 'Reintentar' : 'Try again'}</button>
      <button type="button" className="btn-secondary w-full" onClick={onReadOfflineBible}>{language === 'es' ? 'Leer la Biblia sin conexión' : 'Read Bible offline'}</button>
      <button type="button" className="btn-secondary w-full" onClick={() => void handleSignOut()}>{language === 'es' ? 'Cerrar sesión' : 'Sign out'}</button>
    </div>;
  }

  if (profileLanguageError && !profile) {
    return <div className="app-container bg-ink-950 bg-parchment min-h-screen flex flex-col items-center justify-center px-6 gap-4">
      <h1 className="font-serif text-2xl text-ivory-50">{language === 'es' ? 'No se pudo guardar el idioma' : 'Could not save your language'}</h1>
      <p role="alert" className="text-ivory-400 text-sm text-center">{language === 'es' ? 'Tu cuenta está segura. Intenta guardar de nuevo el idioma seleccionado antes de continuar.' : 'Your account is secure. Retry saving your selected language before continuing.'}</p>
      <button type="button" className="btn-primary w-full" onClick={() => { setProfileLanguageError(false); void loadProfile(); }}>{language === 'es' ? 'Reintentar' : 'Try again'}</button>
      <button type="button" className="btn-secondary w-full" onClick={onReadOfflineBible}>{language === 'es' ? 'Leer la Biblia sin conexión' : 'Read Bible offline'}</button>
      <button type="button" className="btn-secondary w-full" onClick={() => void handleSignOut()}>{language === 'es' ? 'Cerrar sesión' : 'Sign out'}</button>
    </div>;
  }

  if (appState === 'onboarding') {
    return <Onboarding key={signedInUserId} account={session.user} onSignOut={handleSignOut}
      existingProfile={profile} onLanguageChoice={setSetupLanguage} reminders={reminders}
      onComplete={handleOnboardingComplete} saving={onboardingSaving} error={onboardingError} />;
  }

  // Optional introductory film; never intercept a completed profile at launch.
  if (overlay.type === 'purpose_film' && profile) {
    const filmLanguage = profile.app_language === 'es' ? 'es' : 'en';
    const closeFilm = () => setOverlay({ type: 'none' });
    return (
      <ErrorBoundary>
        <div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col safe-top safe-bottom">
          <PurposeFilmPlayer
            src={PURPOSE_FILM_SOURCES[filmLanguage]}
            title={filmLanguage === 'es' ? '¿Qué es SOLAPATH?' : 'What is SOLAPATH?'}
            autoPlay
            onEnded={closeFilm}
            onBack={closeFilm}
            backLabel={filmLanguage === 'es' ? 'Omitir' : 'Skip'}
          />
        </div>
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'app_guide' && profile) {
    return (
      <ErrorBoundary>
        <AppGuideScreen
          onFinish={() => void handleGuideComplete()}
          onClose={() => setOverlay({ type: 'none' })}
        />
      </ErrorBoundary>
    );
  }

  if (inviteRoute && profile) {
    return (
      <ErrorBoundary>
        <InviteRoutePreview
          route={inviteRoute}
          onTerminal={clearPendingInvite}
          onClose={() => setInviteRoute(null)}
          onOpenFamily={() => {
            setInviteRoute(null);
            setOverlay({ type: 'family' });
          }}
          onOpenCircle={(circle) => {
            setInviteRoute(null);
            setOverlay({ type: 'circle_home', circle });
          }}
          onOpenTogether={() => {
            setInviteRoute(null);
            setOverlay({ type: 'together' });
          }}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'bible-mode') {
    return (
      <ErrorBoundary>
        <BibleModeScreen
          walk={overlay.walk}
          mode={overlay.mode}
          theologicalDepth={profile?.theological_depth || 'simple'}
          onExit={handleExitBibleMode}
          onReflectionComplete={handleReflectionComplete}
          onHelpMeUnderstand={handleHelpMeUnderstand}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'bible-reader') {
    const parsed = parsePassageReference(overlay.walk.passage_reference);
    return (
      <ErrorBoundary>
        <BibleScreen
          onStartWalk={handleStartWalk}
          translation={globalTranslation}
          onTranslationChange={handleTranslationChange}
          onAskScripture={(b, c, vs, ve) => {
            const ref = vs === ve ? `${b} ${c}:${vs}` : `${b} ${c}:${vs}\u2013${ve}`;
            setOverlay({ type: 'none' });
            setActiveTab('ask');
            setAskContext(ref);
          }}
          initialReference={parsed}
          onBack={() => setOverlay({ type: 'none' })}
        />
      </ErrorBoundary>
    );
  }

  const studyDetail = overlay.type === 'sermon_recording_detail'
    ? overlay
    : overlay.type === 'bible-reference' && overlay.returnOverlay?.type === 'sermon_recording_detail'
      ? overlay.returnOverlay
      : null;

  if (overlay.type === 'bible-reference' || studyDetail) {
    const bibleLayer = overlay.type === 'bible-reference' ? (
      <BibleScreen
        onStartWalk={handleStartWalk}
        translation={globalTranslation}
        onTranslationChange={handleTranslationChange}
        onAskScripture={(b, c, vs, ve) => {
          const ref = vs === ve ? `${b} ${c}:${vs}` : `${b} ${c}:${vs}\u2013${ve}`;
          setOverlay({ type: 'none' });
          setActiveTab('ask');
          setAskContext(ref);
        }}
        initialReference={{ book: overlay.book, chapter: overlay.chapter, verseStart: overlay.verseStart, verseEnd: overlay.verseEnd }}
        onBack={() => setOverlay(overlay.returnOverlay ?? (overlay.returnTo === 'church_studies' ? { type: 'church_studies' } : { type: 'none' }))}
      />
    ) : null;

    if (!studyDetail) {
      const returnType = overlay.type === 'bible-reference' ? overlay.returnOverlay?.type : undefined;
      const fromTogetherOrChurch =
        overlay.type === 'bible-reference'
        && (
          overlay.returnTo === 'church_studies'
          || returnType === 'scripture_together'
          || returnType === 'encouragement'
          || returnType === 'circle_sermon_discussion'
        );
      return fromTogetherOrChurch
        ? renderOverlayWithHome(bibleLayer)
        : <ErrorBoundary>{bibleLayer}</ErrorBoundary>;
    }

    return renderOverlayWithHome(
      <div>
        <div hidden={overlay.type !== 'sermon_recording_detail'}>
          <SermonRecordingDetailScreen
            recordingId={studyDetail.recordingId}
            fresh={studyDetail.fresh}
            interrupted={studyDetail.interrupted}
            initialView={studyDetail.initialView}
            onDone={() => setOverlay({ type: 'sermon_assistant' })}
            onOpenBible={handleOpenBibleReference}
            profile={profile}
            onViewSharedDiscussion={(circle, discussion) => setOverlay({ type: 'circle_sermon_discussion', circle, discussion })}
            onOpenFamilyDiscussion={(discussion) => setOverlay({ type: 'family_sermon_discussion', discussion })}
            onContinueInAsk={(handoff) => {
              setSermonAskRecordingId(studyDetail.recordingId);
              setActiveAskConversationId(null);
              localStorage.removeItem('solapath_active_ask_conv');
              localStorage.removeItem('solapath_ask_return_conv');
              setOverlay({ type: 'none' });
              setActiveTab('ask');
              setAskContext(handoff);
            }}
          />
        </div>
        {bibleLayer}
      </div>,
    );
  }

  if (overlay.type === 'profile_hub' && profile) {
    return (
      <ErrorBoundary>
        <ProfileHubScreen
          profile={profile}
          onBack={() => setOverlay({ type: 'none' })}
          onProfileUpdate={handleProfileUpdate}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'family') {
    return (
      <ErrorBoundary>
        <>
          <FamilyScreen
            onClose={() => setOverlay({ type: 'none' })}
            onOpenSermonDiscussions={() => setOverlay({ type: 'family_sermon_discussions' })}
            onAskHandoff={(handoff) => {
              setActiveAskConversationId(null);
              localStorage.removeItem('solapath_active_ask_conv');
              localStorage.removeItem('solapath_ask_return_conv');
              setOverlay({ type: 'none' });
              setActiveTab('ask');
              setAskContext(handoff);
            }}
          />
          <BottomNav
            active={activeTab}
            onChange={(tab) => {
              setOverlay({ type: 'none' });
              setActiveTab(tab);
            }}
            badges={{ explore: activityCounts?.total ?? 0 }}
            helpGuideId="family"
          />
        </>
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'reach') {
    return (
      <ErrorBoundary>
        <ReachScreen onBack={() => setOverlay({ type: 'none' })} />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'library_search') {
    if (ownerLibraryAccess !== 'allowed') {
      return <ErrorBoundary><div className="app-container bg-ink-950 bg-parchment h-[100dvh] flex flex-col justify-center gap-4 px-6 safe-top safe-bottom">
        <h1 className="font-serif text-2xl text-ivory-50">{language === 'es' ? 'Biblioteca teológica' : 'Theological Library'}</h1>
        <p role="status" className="text-ivory-400 text-sm">{ownerLibraryAccess === 'checking' ? (language === 'es' ? 'Verificando acceso del propietario…' : 'Checking App Owner access…') : (language === 'es' ? 'Esta vista previa solo está disponible para el propietario de la aplicación.' : 'This preview is available only to the App Owner.')}</p>
        <button type="button" className="btn-secondary w-full" onClick={() => setOverlay({ type: 'none' })}>{language === 'es' ? 'Volver' : 'Go back'}</button>
      </div></ErrorBoundary>;
    }
    return <ErrorBoundary><LibrarySearchScreen key={signedInUserId} onBack={() => setOverlay({ type: 'none' })} /></ErrorBoundary>;
  }
  if (import.meta.env.DEV && DevOverlayRenderer && isDevOverlayType(overlay.type)) {
    return (
      <Suspense fallback={null}>
        <DevOverlayRenderer overlay={overlay} profile={profile} onNavigate={setOverlay} />
      </Suspense>
    );
  }

  // Phase 8 overlays
  if (overlay.type === 'announcements' && session?.user?.id) {
    return <ErrorBoundary><AnnouncementsScreen key={session.user.id} onClose={() => setOverlay({ type: 'none' })} onOpenPreferences={() => setOverlay({ type: 'notifications' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'notifications' && session?.user?.id) {
    return <ErrorBoundary><ActivityPreferencesSheet key={session.user.id} userId={session.user.id} presentation="screen" onClose={() => setOverlay({ type: 'none' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'activity' && session?.user?.id) {
    return (
      <ErrorBoundary>
        <ActivityScreen
          userId={session.user.id}
          onBack={() => setOverlay({ type: 'none' })}
          onOpenItem={handleOpenActivity}
          onReadStateChanged={() => { if (currentView()) void refreshActivity(); }}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'together' && profile) {
    return renderOverlayWithHome(
      <TogetherScreen
        profile={profile}
        onBack={() => setOverlay({ type: 'none' })}
        onOpenCircle={(circle) => setOverlay({ type: 'circle_home', circle })}
        onOpenCreateCircle={() => setOverlay({ type: 'create_circle' })}
        onOpenJoinCircle={() => setOverlay({ type: 'together_join_code' })}
        onOpenPrayer={(circle) => setOverlay({ type: 'prayer_together', circle })}
        onOpenScripture={(circle) => setOverlay({ type: 'scripture_together', circle })}
        onOpenCheckIn={(circle) => setOverlay({ type: 'check_in', circle })}
        onOpenEncouragement={() => setOverlay({ type: 'encouragement' })}
        onOpenAccountability={() => setOverlay({ type: 'accountability' })}
      />,
    );
  }

  if (overlay.type === 'together_join_code' && profile) {
    return renderOverlayWithHome(
      <JoinCircleScreen
        onBack={() => setOverlay({ type: 'together' })}
        onJoined={() => setOverlay({ type: 'together' })}
      />,
    );
  }

  if (overlay.type === 'circle_sermon_discussions' && profile) {
    return renderOverlayWithHome(
      <CircleSermonDiscussionsScreen
        profile={profile}
        circle={overlay.circle}
        onBack={() => setOverlay({ type: 'circle_home', circle: overlay.circle })}
        onOpenDiscussion={(discussion) => setOverlay({ type: 'circle_sermon_discussion', circle: overlay.circle, discussion })}
      />,
    );
  }

  if (overlay.type === 'family_sermon_discussions') {
    return (
      <ErrorBoundary>
        <FamilySermonDiscussionsScreen
          onBack={() => setOverlay({ type: 'family' })}
          onOpenDiscussion={(discussion) => setOverlay({ type: 'family_sermon_discussion', discussion })}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'family_sermon_discussion') {
    return (
      <ErrorBoundary>
        <FamilySermonDiscussionDetailScreen
          discussion={overlay.discussion}
          onBack={() => setOverlay({ type: 'family_sermon_discussions' })}
          onDeleted={() => setOverlay({ type: 'family_sermon_discussions' })}
          onOpenScripture={(reference) => handleOpenDiscussionScripture(reference, overlay)}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'circle_sermon_discussion' && profile) {
    return renderOverlayWithHome(
      <CircleSermonDiscussionDetailScreen
        profile={profile}
        circle={overlay.circle}
        discussion={overlay.discussion}
        onBack={() => setOverlay({ type: 'circle_sermon_discussions', circle: overlay.circle })}
        onDeleted={() => setOverlay({ type: 'circle_sermon_discussions', circle: overlay.circle })}
        onOpenScripture={(reference) => handleOpenDiscussionScripture(reference, overlay)}
      />,
    );
  }

  if (overlay.type === 'circle_home' && profile) {
    return renderOverlayWithHome(
      <CircleHomeScreen
        profile={profile}
        circle={overlay.circle}
        onBack={() => setOverlay({ type: 'together' })}
        onDeleted={() => setOverlay({ type: 'together' })}
        onOpenPrayer={(circle) => setOverlay({ type: 'prayer_together', circle })}
        onOpenScripture={(circle) => setOverlay({ type: 'scripture_together', circle })}
        onOpenCheckIn={(circle) => setOverlay({ type: 'check_in', circle })}
        onOpenEncouragement={(circle) => setOverlay({ type: 'encouragement', circle })}
        onOpenAccountability={(circle) => setOverlay({ type: 'accountability', circle })}
        onOpenSermonDiscussions={(circle) => setOverlay({ type: 'circle_sermon_discussions', circle })}
      />,
    );
  }

  if (overlay.type === 'create_circle' && profile) {
    return renderOverlayWithHome(
      <CreateCircleScreen
        onBack={() => setOverlay({ type: 'together' })}
        onCreated={() => setOverlay({ type: 'together' })}
      />,
    );
  }

  if (overlay.type === 'prayer_together' && profile) {
    return renderOverlayWithHome(
      <PrayerTogetherScreen
        profile={profile}
        circle={overlay.circle}
        onBack={() => setOverlay(overlay.circle ? { type: 'circle_home', circle: overlay.circle } : { type: 'together' })}
      />,
    );
  }

  if (overlay.type === 'scripture_together' && profile) {
    return renderOverlayWithHome(
      <ScriptureTogetherScreen
        profile={profile}
        circle={overlay.circle}
        resume={overlay.resume}
        onBack={() => setOverlay(overlay.circle ? { type: 'circle_home', circle: overlay.circle } : { type: 'together' })}
        onReadPassage={(reference, studyCircle, study) => handleOpenDiscussionScripture(reference, { type: 'scripture_together', circle: overlay.circle, resume: { circle: studyCircle, study } })}
      />,
    );
  }

  if (overlay.type === 'check_in' && profile) {
    return renderOverlayWithHome(
      <CheckInScreen
        profile={profile}
        circle={overlay.circle}
        onBack={() => setOverlay(overlay.circle ? { type: 'circle_home', circle: overlay.circle } : { type: 'together' })}
      />,
    );
  }

  if (overlay.type === 'encouragement' && profile) {
    return renderOverlayWithHome(
      <EncouragementScreen
        profile={profile}
        circle={overlay.circle}
        initialPickedCircle={overlay.pickedCircle}
        onBack={() => setOverlay(overlay.circle ? { type: 'circle_home', circle: overlay.circle } : { type: 'together' })}
        onOpenScripture={(reference, pickedCircle) => handleOpenDiscussionScripture(reference, { type: 'encouragement', circle: overlay.circle, pickedCircle })}
      />,
    );
  }

  if (overlay.type === 'accountability' && profile) {
    return renderOverlayWithHome(
      <AccountabilityScreen profile={profile} onBack={() => setOverlay({ type: 'none' })} />,
    );
  }

  if (overlay.type === 'admin_approval_center' && profile) {
    return (
      <ErrorBoundary>
        <AdminApprovalCenterScreen
          currentProfileId={profile.id}
          onBack={() => setOverlay({ type: 'none' })}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'my_church' && profile) {
    return renderOverlayWithHome(
      <MyChurchScreen
        profile={profile}
        activeChurchId={activeChurchId}
        onActiveChurchChange={setActiveChurchId}
        onBack={() => setOverlay({ type: 'none' })}
        onOpenSundayMode={() => setOverlay({ type: 'sunday_mode' })}
        onOpenSermonNotes={() => setOverlay({ type: 'sermon_notes' })}
        onOpenSermonAssistant={() => setOverlay({ type: 'sermon_assistant' })}
        onOpenLiveTranslation={() => setOverlay({ type: 'church_live_translation' })}
        onOpenChurchStudies={() => setOverlay({ type: 'church_studies' })}
        onOpenManageChurchStudies={() => setOverlay({ type: 'manage_church_studies' })}
        onOpenChurchPrayer={() => setOverlay({ type: 'church_prayer' })}
        onOpenSmallGroups={() => setOverlay({ type: 'small_groups' })}
      />,
    );
  }

  if (overlay.type === 'sunday_mode' && profile) {
    return renderOverlayWithHome(
      <SundayModeScreen
        profile={profile}
        onBack={() => setOverlay({ type: 'my_church' })}
        onOpenSermonNotes={() => setOverlay({ type: 'sermon_notes' })}
      />,
    );
  }

  if (overlay.type === 'sermon_notes' && profile) {
    return renderOverlayWithHome(
      <SermonNotesScreen
        profile={profile}
        onBack={() => setOverlay({ type: 'my_church' })}
        onOpenSermonFollowUp={(sermon) => setOverlay({ type: 'sermon_follow_up', sermon })}
        onOpenContinueSunday={() => setOverlay({ type: 'continue_sunday' })}
        onOpenSermonCompanion={(sermon) => setOverlay({ type: 'sermon_companion', sermon })}
        onOpenAskMyPastor={(sermon) => setOverlay({ type: 'ask_my_pastor', sermon })}
      />,
    );
  }

  if (overlay.type === 'church_live_translation' && profile) {
    return renderOverlayWithHome(
      <ChurchLiveTranslationScreen
        profileId={profile.id}
        churchId={activeChurchId}
        onBack={() => setOverlay({ type: 'my_church' })}
        onOpenMicrophoneTranslator={() => setOverlay({ type: 'live_sermon_translator' })}
      />,
    );
  }

  if (overlay.type === 'sermon_assistant' && profile) {
    return renderOverlayWithHome(
      <SermonAssistantScreen
        profile={profile}
        onBack={() => setOverlay({ type: 'my_church' })}
        onRecord={() => setOverlay({ type: 'sermon_recording' })}
        onLiveTranslate={() => setOverlay({ type: 'live_sermon_translator' })}
        onOpenRecording={(recordingId) => setOverlay({ type: 'sermon_recording_detail', recordingId, fresh: false, interrupted: false })}
      />,
    );
  }

  if (overlay.type === 'live_sermon_translator' && profile) {
    return renderOverlayWithHome(
      <LiveSermonTranslatorScreen
        onBack={() => setOverlay({ type: 'sermon_assistant' })}
      />,
    );
  }

  if (overlay.type === 'sermon_recording' && profile) {
    return (
      <ErrorBoundary>
        <SermonRecordingScreen
          profileId={profile.id}
          onExit={() => setOverlay({ type: 'sermon_assistant' })}
          onTakeNotes={() => setOverlay({ type: 'sermon_notes' })}
          onCaptured={(recordingId, interrupted) => setOverlay({ type: 'sermon_recording_detail', recordingId, fresh: true, interrupted })}
        />
      </ErrorBoundary>
    );
  }

  if (overlay.type === 'sermon_follow_up') {
    return renderOverlayWithHome(
      <SermonFollowUpScreen sermon={overlay.sermon} onBack={() => setOverlay({ type: 'sermon_notes' })} />,
    );
  }

  if (overlay.type === 'continue_sunday' && profile) {
    return renderOverlayWithHome(
      <ContinueSundayScreen
        profile={profile}
        onBack={() => setOverlay({ type: 'my_church' })}
        onStartWalk={() => setOverlay({ type: 'none' })}
      />,
    );
  }

  if (overlay.type === 'sermon_companion') {
    return renderOverlayWithHome(
      <SermonCompanionScreen sermon={overlay.sermon} onBack={() => setOverlay({ type: 'sermon_notes' })} />,
    );
  }

  if (overlay.type === 'ask_my_pastor') {
    return renderOverlayWithHome(
      <AskMyPastorScreen sermon={overlay.sermon} onBack={() => setOverlay({ type: 'sermon_notes' })} />,
    );
  }

  if (overlay.type === 'church_studies' && profile) {
    return renderOverlayWithHome(
      <ChurchStudiesScreen
        profile={profile}
        churchId={activeChurchId}
        onBack={() => setOverlay({ type: 'my_church' })}
        onOpenBible={handleOpenChurchStudyPassage}
      />,
    );
  }

  if (overlay.type === 'manage_church_studies' && profile) {
    return renderOverlayWithHome(
      <ManageChurchStudiesScreen profile={profile} churchId={activeChurchId} onBack={() => setOverlay({ type: 'my_church' })} />,
    );
  }

  if (overlay.type === 'small_groups' && profile) {
    return renderOverlayWithHome(
      <SmallGroupModeScreen profile={profile} activeChurchId={activeChurchId} onBack={() => setOverlay({ type: 'my_church' })} />,
    );
  }

  if (overlay.type === 'church_prayer' && profile) {
    return renderOverlayWithHome(
      <ChurchPrayerScreen profile={profile} activeChurchId={activeChurchId} onBack={() => setOverlay({ type: 'my_church' })} />,
    );
  }

  // Phase 9 overlays
  if (overlay.type === 'legacy_home' && profile) {
    return (
      <ErrorBoundary>
        <LegacyHomeScreen profile={profile} onBack={() => setOverlay({ type: 'none' })}
          onOpenJourney={() => setOverlay({ type: 'legacy_journey' })}
          onOpenSeasons={() => setOverlay({ type: 'legacy_seasons' })}
          onOpenFaithfulness={() => setOverlay({ type: 'legacy_faithfulness' })}
          onOpenPrayerHistory={() => setOverlay({ type: 'legacy_prayer_history' })}
          onOpenScripture={() => setOverlay({ type: 'legacy_scripture' })}
          onOpenTestimony={() => setOverlay({ type: 'legacy_testimony' })}
          onOpenFamilyLegacy={() => setOverlay({ type: 'legacy_family' })}
          onOpenLetters={() => setOverlay({ type: 'legacy_letters' })}
          onOpenMilestones={() => setOverlay({ type: 'legacy_milestones' })}
          onOpenVault={() => setOverlay({ type: 'legacy_vault' })}
          onOpenYearReview={() => setOverlay({ type: 'legacy_year_review' })}
          onOpenSearch={() => setOverlay({ type: 'legacy_search' })}
          onOpenBuildLegacy={() => setOverlay({ type: 'legacy_build' })}
        />
      </ErrorBoundary>
    );
  }
  if (overlay.type === 'legacy_journey' && profile) {
    return <ErrorBoundary><MyJourneyScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} onOpenBuildLegacy={() => setOverlay({ type: 'legacy_build' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_seasons' && profile) {
    return <ErrorBoundary><LifeSeasonsScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_faithfulness' && profile) {
    return <ErrorBoundary><GodsFaithfulnessScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_prayer_history' && profile) {
    return <ErrorBoundary><PrayerHistoryScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_scripture' && profile) {
    return <ErrorBoundary><ScriptureThatCarriedMeScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_testimony' && profile) {
    return <ErrorBoundary><TestimonyScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_family' && profile) {
    return <ErrorBoundary><FamilyLegacyScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_letters' && profile) {
    return <ErrorBoundary><LettersScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_milestones' && profile) {
    return <ErrorBoundary><MilestonesScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_vault' && profile) {
    return <ErrorBoundary><LegacyVaultScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_year_review' && profile) {
    return <ErrorBoundary><YearInReviewScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_search' && profile) {
    return <ErrorBoundary><LegacySearchScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }
  if (overlay.type === 'legacy_build' && profile) {
    return <ErrorBoundary><BuildLegacyScreen profile={profile} onBack={() => setOverlay({ type: 'legacy_home' })} /></ErrorBoundary>;
  }

  // Phase 10 overlays
  if (overlay.type === 'privacy_center' && profile) {
    return <ErrorBoundary><PrivacyCenterScreen {...regularAccountExport} profile={profile} onBack={() => setOverlay({ type: 'none' })} onProfileUpdate={handleProfileUpdate} /></ErrorBoundary>;
  }
  if (overlay.type === 'beta_feedback' && profile) {
    return <ErrorBoundary><BetaFeedbackScreen profile={profile} onBack={() => setOverlay({ type: 'none' })} /></ErrorBoundary>;
  }

  return (
    <ErrorBoundary>
    <>
      {activeTab === 'today' && (
        <TodayScreen
          profile={profile}
          onOpenProfile={() => setOverlay({ type: 'profile_hub' })}
          onDiscover={destination => {
            if (destination === 'walk') { document.getElementById('today-walk-start')?.scrollIntoView({ behavior: 'smooth', block: 'start' }); return; }
            if (destination === 'bible' || destination === 'ask' || destination === 'prayer') { if (destination === 'ask') setAskContext(null); setActiveTab(destination); return; }
            if (destination === 'family' || destination === 'together' || destination === 'my_church' || destination === 'reach' || destination === 'app_guide' || destination === 'purpose_film') setOverlay({ type: destination });
          }}
          onProfileUpdate={handleProfileUpdate}
          onStartWalk={handleStartWalk}
          onReadInApp={handleReadInApp}
          onContinueInAsk={(handoff) => {
            setActiveTab('ask');
            setAskContext(handoff);
          }}
        />
      )}
      {activeTab === 'bible' && <BibleScreen onStartWalk={handleStartWalk} translation={globalTranslation} onTranslationChange={handleTranslationChange} onAskScripture={(b, c, vs, ve) => {
        const ref = vs === ve ? `${b} ${c}:${vs}` : `${b} ${c}:${vs}\u2013${ve}`;
        setActiveTab('ask');
        setAskContext(ref);
      }} />}
      {activeTab === 'ask' && <AskScreen theologicalDepth={profile?.theological_depth || 'simple'} profile={profile} onProfileUpdate={handleProfileUpdate} onOpenBibleReference={handleOpenBibleReference} initialContext={askContext} onContextConsumed={() => setAskContext(null)} onKeyboardVisibilityChange={setAskKeyboardOpen} activeConversationId={activeAskConversationId} onConversationChange={setActiveAskConversationId} translation={globalTranslation} onTranslationChange={handleTranslationChange} onBackToFamily={() => setOverlay({ type: 'family' })} onBackToSermon={sermonAskRecordingId ? () => setOverlay({ type: 'sermon_recording_detail', recordingId: sermonAskRecordingId, fresh: false, interrupted: false, initialView: 'insights' }) : undefined} />}

      {activeTab === 'prayer' && <PrayerScreen profile={profile} />}
      {activeTab === 'explore' && <YouScreen ownerLibraryAllowed={ownerLibraryAccess === 'allowed'} profile={profile} onProfileUpdate={handleProfileUpdate} session={session} onSignOut={handleSignOut} onOpenFamily={() => setOverlay({ type: 'family' })} onOpenReach={() => setOverlay({ type: 'reach' })} onOpenLibrarySearch={() => { if (ownerLibraryAccess === 'allowed') setOverlay({ type: 'library_search' }); }} onOpenTogether={() => setOverlay({ type: 'together' })} onOpenActivity={() => setOverlay({ type: 'activity' })} onOpenNotifications={() => setOverlay({ type: 'notifications' })} onOpenAnnouncements={() => setOverlay({ type: 'announcements' })} activityCounts={activityCounts} onOpenMyChurch={() => setOverlay({ type: 'my_church' })} onOpenAppGuide={() => setOverlay({ type: 'app_guide' })} onOpenAdminApprovalCenter={() => setOverlay({ type: 'admin_approval_center' })} onOpenLegacy={() => setOverlay({ type: 'legacy_home' })} onOpenPrivacyCenter={() => setOverlay({ type: 'privacy_center' })} onOpenBetaFeedback={() => setOverlay({ type: 'beta_feedback' })} {...(import.meta.env.DEV ? { onOpenAdminSources: () => setOverlay({ type: 'admin_sources' }), onOpenRetrievalDebug: () => setOverlay({ type: 'retrieval_debug' }), onOpenRAGTests: () => setOverlay({ type: 'rag_tests' }), onOpenPhase6Tests: () => setOverlay({ type: 'phase6_tests' }), onOpenQADashboard: () => setOverlay({ type: 'qa_dashboard' }), onOpenSourceBatches: () => setOverlay({ type: 'source_batches' }), onOpenReleaseGate: () => setOverlay({ type: 'release_gate' }), onOpenProductionStatus: () => setOverlay({ type: 'production_status' }), onOpenPhase8Tests: () => setOverlay({ type: 'phase8_tests' }), onOpenPhase9Tests: () => setOverlay({ type: 'phase9_tests' }), onOpenProductionReadiness: () => setOverlay({ type: 'production_readiness' }), onOpenPhase10Tests: () => setOverlay({ type: 'phase10_tests' }) } : {})} />}

      {!(activeTab === 'ask' && askKeyboardOpen) && <BottomNav active={activeTab} onChange={setActiveTab} badges={{ explore: activityCounts?.total ?? 0 }} />}
    </>
    </ErrorBoundary>
  );
}

// Keep restored sessions, push handlers and receipt recovery unmounted until
// local work from a confirmed account deletion has settled.
function AccountStartup({ onReadOfflineBible }: { onReadOfflineBible: () => void }) {
  const { language } = useLanguage();
  const es = language === 'es';
  const [state, setState] = useState<'checking' | 'retry' | 'ready'>('checking');
  const [reading, setReading] = useState(false);
  useEffect(() => {
    if (state !== 'checking') return;
    let active = true;
    void resumeDeletedSession().catch(() => 'retry' as const).then(result => {
      if (active) setState(result);
    });
    return () => { active = false; };
  }, [state]);
  if (reading) return <ErrorBoundary><OfflineBibleScreen onReturnToApp={() => setReading(false)} /></ErrorBoundary>;
  if (state === 'ready') return <AppContent onReadOfflineBible={onReadOfflineBible} />;
  return <div className="app-container bg-ink-950 min-h-screen flex flex-col items-center justify-center px-6 gap-4">
    {state === 'checking'
      ? <p role="status">{es ? 'Comprobando este dispositivo…' : 'Checking this device…'}</p>
      : <>
        <p role="alert" className="text-ivory-300 text-sm text-center">{es
          ? 'No pudimos completar la limpieza de este dispositivo. Desbloquéalo, revisa tu conexión y vuelve a intentarlo.'
          : 'We couldn’t finish device cleanup. Unlock your device, check your connection and try again.'}</p>
        <button type="button" className="btn-primary" onClick={() => setState('checking')}>{es ? 'Reintentar la limpieza' : 'Retry cleanup'}</button>
      </>}
    <button type="button" className="btn-secondary" onClick={() => setReading(true)}>{es ? 'Leer la Biblia sin conexión' : 'Read Bible offline'}</button>
  </div>;
}

function CustomerDeviceStartupGuard({ children }: { children: ReactNode }) {
  const { language } = useLanguage();
  const safeFallback = language === 'es'
    ? { title: 'No se pudo iniciar SOLAPATH', message: 'Intenta abrir la aplicación de nuevo. Si el problema persiste, comunícate con soporte.', retry: 'Reintentar' }
    : { title: 'Could not start SOLAPATH', message: 'Try opening the app again. If the problem continues, contact support.', retry: 'Try again' };
  return <ErrorBoundary safeFallback={safeFallback}>{children}</ErrorBoundary>;
}

export default function App() {
  const startup = <OfflineReadingBoundary renderApp={(onReadOfflineBible) => <AccountStartup onReadOfflineBible={onReadOfflineBible} />} />;
  return (
    <LanguageProvider>
      {stagingCustomerDevice ? <CustomerDeviceStartupGuard>{startup}</CustomerDeviceStartupGuard> : startup}
    </LanguageProvider>
  );
}
