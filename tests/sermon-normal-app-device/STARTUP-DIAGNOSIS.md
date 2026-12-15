# Isolated normal-app startup diagnosis

December 15, 2026. This finding concerns the generated offline recovery target, not production StoreKit or paid access.

The unsigned run `6b21ae9550f74aa39577a2ea` at `9b9ad34d12c761e95693ae51e7c3ad7a0bf7071c` failed before ready. Both native targets compiled and all three then-current route/service checks passed. The isolated simulator stayed on the splash screen. Its one-second JavaScript timer never fired; the native window remained active, attached, visible and sized.

Authenticated artifact `the-way-app_2_artifacts.zip`, SHA-256 `3dcb0255b04c17ae32f83682af013813e3dbb4323351f5e279e84f2ac74644c2`, contained a WebContent sample with a 3.9 GB footprint. 255 of 256 main-thread samples were in the microtask checkpoint, including repeated Promise/generator allocations. This is evidence of a JavaScript microtask loop, not a reason to purchase a larger machine.

The generated app includes only the reviewed App/recorder/share boundaries. Vite nevertheless bundled the production secure-storage module through normal-app imports. That module eagerly calls SecureStorage.setSynchronize(false). The installed package's iOS JavaScript implementation assigns its setSynchronizeKeychain method to the Capacitor proxy. With no SecureStorage native plugin header in this isolated target, the proxy dispatches back to that JavaScript method indefinitely.

A local reproduction used the installed, real Capacitor and secure-storage code with iOS selected and no SecureStorage header. A counter inserted at the Capacitor wrapper boundary stopped safely at 26 setSynchronizeKeychain calls from one setSynchronize(false) request (one setKeyPrefix and one setSynchronize call). The unmodified production keychain remains untouched.

The fixture now replaces the production credential-storage module with an adapter that rejects all reads, writes and removals. Synthetic sessions remain in the existing in-process service fixture. It neither stores credentials in localStorage nor claims secure-storage validation. Vite's alias-resolved paths are handled explicitly, and a build-graph assertion rejects any production secure-storage or Supabase dependency entering this fixture. This is a test-target boundary repair; native qualification must still pass before signing.

No microphone, provider calls, real account credentials, Apple transaction requests or production changes are involved. The simulator result does not establish a physical-device PASS.

## Next unsigned result

Codemagic run `6b21b2aa50f74aa39577a513` at `9f5e9f6374670a25303997cc1d0f36cd3f433840` passed the initial startup stages and reached Sermon Assistant. Both JavaScript timer and frame markers fired. The native report stopped at `open-recording` before the transcript opened. The screenshot shows the normal recording list area, with the saved rows beyond the visible portion. The authenticated diagnostic archive SHA-256 is `5623f7aa33ee0439ca656eb3b7c7db2ed36d87ef7872a099f4a50a171d864573`. WebContent sampled at 42.9 MB, peak 56.7 MB. The controller job `152931340191` independently recorded terminal failure.

The harness now verifies the owner-scoped saved recording and transcript after seed and on reopen. It locates the exact title within the normal recording card and scrolls that card into view before clicking it. If lookup fails again, fixed receipt states distinguish missing persisted data, a disabled control, an on-screen error, and a missing rendered title. The reason the native run could not locate the previous control is still unverified. Signing and physical-device qualification remain pending.
