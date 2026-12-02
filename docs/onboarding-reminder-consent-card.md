# Optional onboarding reminder consent card

Implementation prepared on a feature branch; no merge, deployment, build
number change, native sync, rollout change, real enrollment or send.

## User behavior

The name step now includes an optional English/Spanish reminder card on
supported native iPhones. Web and Android do not attempt APNs enrollment.
The card is independent of the required seven-step onboarding form: an
error, loading state or decision not to opt in never blocks Continue.

- Reads the signed-in account's reminder status on entry and app resume.
- Only an explicit Enable reminders action can request system permission
  or call enroll_onboarding_reminder. A denied prompt performs no enrollment
  writes and does not change activity-push preferences.
- Existing consent uses refresh_onboarding_reminder_device for resume/token
  rotation. Refusal or failure never falls back to enrollment. This endpoint
  was separately approved and applied in PR #3.
- Withdrawal calls withdraw_onboarding_reminder account-wide. It reports off
  only after a successful response. Uncertain results show Retry/Turn off,
  rather than claiming that a timed-out write did not commit.
- Disabled/invalidated devices show paused and require explicit opt-in to
  register again. Permission revocation deregisters only the reminder device.
- Completed accounts stop the lifecycle. Existing notification tap routing
  and profile creation/completion logic are unchanged.

## Account, device and request isolation

Each controller is tied to its initiating account. Actions are serialized;
late permission, token and request results cannot update an unmounted view.
Every RPC checks the current account, then uses a fixed token provider on a
separate Supabase client with no Auth instance or persisted session. It cannot
adopt a replacement account's credentials mid-request. Tokens are held in
memory only and are not logged or placed in browser storage.

RPCs receive cancelling signals and a 10-second cap. Native registration
attaches both listeners before register(), has a 15-second limit, and removes
listeners even after late bridge callbacks. The app reuses the existing secure
installation ID and app-build helpers; those helpers are exported without
changing their implementations. No private table is queried from the client.

Sign-out cancels pending reminder work before best-effort device deregistration
while still signed in, then proceeds with existing activity-push cleanup.
Offline cleanup remains best effort. Cancellation cannot undo a server-side
commit that already began; native permission dialogs also cannot be dismissed
programmatically. No absolute prevention of cross-account delivery or
exactly-once notification delivery is claimed. The server's consent, completion,
registration-version and pre-dispatch checks remain mandatory.

## Changed source

- src/App.tsx: scope controller to onboarding/account; sign-out cleanup.
- src/components/Onboarding.tsx: optional card on the name step.
- src/components/OnboardingReminderCard.tsx: bilingual presentation/actions.
- src/hooks/useOnboardingReminders.ts: React lifetime and current-account state.
- src/lib/onboardingReminders.ts: native/runtime/session adapters.
- src/lib/onboardingReminders/controller.ts: serialized consent lifecycle.
- src/lib/onboardingReminders/nativeRegistration.ts: cancellable native bridge.
- src/lib/onboardingReminders/rpc.ts: account-bound, abortable RPC adapter.
- src/lib/pushNotifications.ts: export two existing helpers only.

## Verification actually run

```sh
node --test scripts/test-onboarding-reminder-client.mjs scripts/test-onboarding-reminder-ui.mjs scripts/test-onboarding-reminder-runtime.mjs
./node_modules/.bin/tsc --noEmit -p tsconfig.app.json
./node_modules/.bin/eslint src/lib/onboardingReminders.ts src/lib/onboardingReminders/*.ts src/hooks/useOnboardingReminders.ts src/components/OnboardingReminderCard.tsx src/components/Onboarding.tsx src/App.tsx src/lib/pushNotifications.ts
node scripts/test-language-contract.mjs
git diff --check
```

40/40 automated tests pass (28 controller/native/RPC, 7 rendered DOM UI,
5 runtime/sign-out integration). App TypeScript, changed-source ESLint,
language contract and whitespace checks pass.

Network and native APIs are mocked. RPC adapter tests use the real installed
Supabase 2.57.4 client with mocked fetch. UI tests render the actual card and
wizard with React/JSDOM, with language-context/native utility stubs. Test-only
esbuild bundles are not a full app production build.

No live Supabase calls, APNs sends, device permissions, physical iPhone layout,
actual token rotation, real activity-push regression or TestFlight delivery
were exercised. Those remain unverified. No full app build or native build ran.

## Later device verification

After review/merge and a separately requested compatible TestFlight build:

1. Confirm the deployed database still has rollout disabled before enrollment
   tests. Keep cron absent and do not invoke the sender yet.
2. With dedicated test accounts, verify English/Spanish card, denied permission,
   explicit opt-in, reload, withdrawal, paused device, and continued onboarding.
3. Verify permission/token callbacks across sign-out, account switch, app resume,
   and completion; verify activity-push preferences and delivery independently.
4. Real reminder sending needs a separately authorized test-only rollout with
   an allowlisted account. Sender PR #2 must be reviewed/included and the
   function separately deployed before that test. No production enablement is
   part of this feature branch.

Reverting these app changes requires no database rollback; the additive refresh
endpoint may remain. Retain server-side rollout disabled while addressing failures.
