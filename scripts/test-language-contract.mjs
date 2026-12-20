import fs from 'node:fs';

function read(path) {
  return fs.readFileSync(path, 'utf8');
}

function assert(condition, message) {
  if (!condition) {
    console.error(`LANGUAGE CONTRACT FAILED: ${message}`);
    process.exitCode = 1;
  }
}

const i18n = read('src/lib/i18n.tsx');
const app = read('src/App.tsx');
const you = read('src/screens/YouScreen.tsx');
const ask = read('src/screens/AskScreen.tsx');
const today = read('src/screens/TodayScreen.tsx');
const bibleTypes = read('src/lib/bibleTypes.ts');
const bibleEngine = read('src/lib/bibleEngine.ts');
const bibleScreen = read('src/screens/BibleScreen.tsx');
const reflectionEngine = read('src/lib/reflectionEngine.ts');
const sermonClient = read('src/lib/sermonInsights.ts');
const sermonHook = read('src/hooks/useSermonInsights.ts');
const sermonFn = read('supabase/functions/generate-sermon-insights/index.ts');
const parentGuideScreen = read('src/screens/ParentGuideScreen.tsx');
const parentGuideEs = read('src/lib/parentGuideContent.es.ts');
const catechismScreen = read('src/screens/CatechismScreen.tsx');
const profileHub = read('src/screens/ProfileHubScreen.tsx');
const profileEditor = read('src/components/ProfileEditor.tsx');
const westminsterEs = read('src/lib/catechismWestminster.es.ts');
const heidelbergEs = read('src/lib/catechismHeidelberg.es.ts');

const dictionarySection = i18n.slice(0, i18n.indexOf('interface LanguageContextValue'));
const keyMatches = [...dictionarySection.matchAll(/^\s*(['"])(.*?)\1\s*:/gm)]
  .map((match) => match[2].replace(/\\'/g, "'"));
const duplicateKeys = [...new Set(keyMatches.filter((key, index) => keyMatches.indexOf(key) !== index))];

assert(duplicateKeys.length === 0, `duplicate Spanish dictionary keys: ${duplicateKeys.join(', ')}`);
assert(i18n.includes("localStorage.setItem(SCRIPTURE_STORAGE_KEY, next === 'es' ? 'RV1909' : 'WEB')"),
  'app language switch must choose a matching bundled Scripture default');
assert(i18n.includes('<LanguageBoundary key={language}>{children}</LanguageBoundary>'),
  'language switch must remount clean React content');
assert(!/originalText|restoreText|restoreTree|reverseTranslat/i.test(i18n),
  'crash-prone DOM restoration code must not return');

assert(app.includes("loadedProfile.preferred_translation === 'RV1909' || loadedProfile.preferred_translation === 'WEB'"),
  'profile load must honor the saved preferred Bible translation independently of app language');

const translationHandler = app.match(/async function handleTranslationChange\(tr: BibleTranslation\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
assert(translationHandler.includes("preferred_translation: tr"),
  'Bible version changes must persist only the preferred translation');
assert(!translationHandler.includes('app_language') && !translationHandler.includes('setLanguage('),
  'Bible version changes must not change or remount the app language');
assert(!bibleScreen.includes("setTranslation(t.id);\n                    setTranslation(t.id);"),
  'Bible version picker must not dispatch duplicate translation changes');
assert(!/setTranslation\(t\.id\);[\s\S]{0,160}loadChapter\(book, chapter\)/.test(bibleScreen),
  'Bible version picker must not immediately reload with stale translation state');

assert(you.includes("preferred_translation: next === 'es' ? 'RV1909' : 'WEB'"),
  'Settings language switch must persist matching Scripture translation');

assert(ask.includes("askLang === 'es' ? 'Spanish' : 'English'"),
  'Ask must send the selected response language to intelligence');
assert(ask.includes("response_language: askLang === 'es' ? 'es' : 'en'"),
  'Ask messages must record their response language');

assert(today.includes("const { language } = useLanguage()"),
  'Today must read the app language independently of Bible translation');
assert(today.includes('const reflLang = language;') && today.includes('responseLanguage: language'),
  'Today UI and reflection intelligence must follow app language, not Bible translation');
assert(reflectionEngine.includes("responseLanguage: 'en' | 'es'"),
  'reflection intelligence must accept app response language independently of Scripture version');
assert(reflectionEngine.includes('response_language: responseLanguage'),
  'saved Today reflection responses must record the app response language');
const reflectionHydrate = today.match(/async function hydrate\(\) \{[\s\S]*?\n    \}/)?.[0] ?? '';
assert(/const matches = ai\?\.passage_reference === walkPassage &&\s*ai\?\.response_language === language;/.test(reflectionHydrate)
  && /setReflectionResponse\(matches && ai\?\.structured\s*\? ai\.structured as StructuredTheologicalResponse : null\)/.test(reflectionHydrate),
  'Today hydration must display cached AI only for the matching passage and app language');
const reflectionEdit = today.match(/async function handleSaveEditedReflection\(\) \{[\s\S]*?\n  \}/)?.[0] ?? '';
assert(/setReflectionResponse\(verified\.body === original\.body &&\s*ai\?\.passage_reference === todayWalk\.passage_reference && ai\.response_language === language\s*&& ai\.structured \? ai\.structured as StructuredTheologicalResponse : null\)/.test(reflectionEdit),
  'Today edit readback must suppress cached AI unless authored body, passage and language still match');

assert(bibleTypes.includes("export type BibleTranslation = 'WEB' | 'RV1909'"),
  'only installed bundled Bible translations should drive the language contract');
assert(bibleEngine.includes("case 'RV1909'") && bibleEngine.includes('localRV1909Provider'),
  'RV1909 must use the bundled Spanish provider');

assert(sermonClient.includes("responseLanguage: 'English' | 'Spanish'"),
  'sermon insights client must send response language');
assert(sermonHook.includes("responseLanguage: language === 'es' ? 'Spanish' : 'English'"),
  'sermon insight generation must follow app language');
assert(sermonHook.includes('stored.language === language'),
  'cached sermon insights may be displayed only in their generated language');
assert(sermonFn.includes('responseLanguage: "English" | "Spanish"'),
  'sermon insights Edge Function must validate response language');
assert(sermonFn.includes('Write every generated prose field in the requested response language'),
  'sermon insights prompt must pin all generated prose to requested language');

assert(parentGuideScreen.includes("language === 'es' ? parentGuidesEs : parentGuides"),
  'Parent Guide must switch its built-in teaching content with app language');
assert((parentGuideEs.match(/id:\s*["']/g) || []).length === 11,
  'Spanish Parent Guide must contain all 11 curated topics');

assert(catechismScreen.includes('westminsterShorterCatechismEs')
  && catechismScreen.includes('heidelbergCatechismEs'),
  'Catechism screen must switch both historic catechism sets with app language');
assert((westminsterEs.match(/number:\s*\d+/g) || []).length === 25,
  'Spanish Westminster content must contain questions 1–25');
assert((heidelbergEs.match(/number:\s*\d+/g) || []).length === 15,
  'Spanish Heidelberg content must contain questions 1–15');

assert(profileHub.includes("const { t } = useLanguage()")
  && profileHub.includes("{t('Life & Faith Profile')}")
  && profileHub.includes("{t(s)}")
  && profileHub.includes("{t(a)}")
  && profileHub.includes("{t(g)}"),
  'Profile Hub must explicitly localize Life & Faith labels and saved profile chips');
assert(profileEditor.includes("const { t } = useLanguage()")
  && profileEditor.includes("{t('Life Stage (select all that apply)')}")
  && profileEditor.includes("{t('Preferred Study Depth')}")
  && profileEditor.includes("{t(f.label)}")
  && profileEditor.includes("{t(opt.desc)}"),
  'Life & Faith Profile editor must explicitly localize labels, options, and descriptions');

// The helper has no runtime imports and keeps the explicit choice in memory
// across the language boundary remount. The pinned Node 22.24/24.24 runtimes
// support native type stripping: exercise the actual helper, not a duplicate.
const login = await import('../src/lib/signInLanguage.ts');
login.clearSignInLanguage();
login.beginSignInLanguage('first@example.invalid');
assert(login.requestedSignInLanguage('first@example.invalid') === null, 'no explicit login choice must preserve the saved profile preference');
login.selectWelcomeLanguage('en');
const firstAttempt = login.beginSignInLanguage(' First@Example.invalid ');
assert(login.requestedSignInLanguage('first@example.invalid') === 'en', 'English choice must survive authentication');
assert(login.requestedSignInLanguage('second@example.invalid') === null, 'choice must not apply to another account');
assert(login.requestedSignInLanguage(undefined) === null, 'choice must not apply without matching account identity');
login.cancelSignInLanguage(firstAttempt);
assert(login.requestedSignInLanguage('first@example.invalid') === null, 'failed authentication must discard the pending choice');
login.selectWelcomeLanguage('es');
const secondAttempt = login.beginSignInLanguage('second@example.invalid');
login.cancelSignInLanguage(firstAttempt);
assert(login.requestedSignInLanguage('second@example.invalid') === 'es', 'stale failure must not cancel a newer Spanish selection');
login.cancelSignInLanguage(secondAttempt);
assert(login.requestedSignInLanguage('second@example.invalid') === null, 'current attempt cancellation must clear the choice');
login.selectWelcomeLanguage('es');
login.beginSignInLanguage('second@example.invalid');
login.clearSignInLanguage();
assert(login.requestedSignInLanguage('second@example.invalid') === null, 'successful profile load or sign-out clears the pending choice');
login.beginSignInLanguage('first@example.invalid');
assert(login.requestedSignInLanguage('first@example.invalid') === null, 'subsequent sign-in must not reuse the previous choice');
const welcome = read('src/components/WelcomeScreen.tsx');
const auth = read('src/components/AuthForm.tsx');
assert(welcome.includes('selectWelcomeLanguage(next)') && welcome.includes("chooseLanguage('en')") && welcome.includes("chooseLanguage('es')"),
  'welcome selector must record either explicit choice');
assert(auth.indexOf('beginSignInLanguage(email)') < auth.indexOf('supabase.auth[mode') && auth.includes('cancelSignInLanguage(languageAttempt)'),
  'auth must capture the choice before authentication and cancel failures');
assert(app.includes('requestedSignInLanguage(session.user.email)') && app.includes('app_language: requested') && app.includes(".eq('id', userId)") && app.includes('updated.app_language !== requested'),
  'profile load must persist the selected language to the matching account before rendering');
assert(app.includes('profileLanguageError || !session') && app.includes('Could not save your language'),
  'a failed preference write must show retry instead of silently restoring the old language');

if (!process.exitCode) {
  console.log('Language contract: PASS');
}
