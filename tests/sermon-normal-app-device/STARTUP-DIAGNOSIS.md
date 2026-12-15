# Isolated normal-app startup diagnosis

December 15, 2026. This finding concerns the generated offline recovery target, not production StoreKit or paid access.

The unsigned run `6b21ae9550f74aa39577a2ea` at `9b9ad34d12c761e95693ae51e7c3ad7a0bf7071c` failed before ready. Both native targets compiled and all three then-current route/service checks passed. The isolated simulator stayed on the splash screen. Its one-second JavaScript timer never fired; the native window remained active, attached, visible and sized.

Authenticated artifact `the-way-app_2_artifacts.zip`, SHA-256 `3dcb0255b04c17ae32f83682af013813e3dbb4323351f5e279e84f2ac74644c2`, contained a WebContent sample with a 3.9 GB footprint. 255 of 256 main-thread samples were in the microtask checkpoint, including repeated Promise/generator allocations. This is evidence of a JavaScript microtask loop, not a reason to purchase a larger machine.

The generated app includes only the reviewed App/recorder/share boundaries. Vite nevertheless bundled the production secure-storage module through normal-app imports. That module eagerly calls SecureStorage.setSynchronize(false). The installed package's iOS JavaScript implementation assigns its setSynchronizeKeychain method to the Capacitor proxy. With no SecureStorage native plugin header in this isolated target, the proxy dispatches back to that JavaScript method indefinitely.

A local reproduction used the installed, real Capacitor and secure-storage code with iOS selected and no SecureStorage header. A counter inserted at the Capacitor wrapper boundary stopped safely at 26 setSynchronizeKeychain calls from one setSynchronize(false) request (one setKeyPrefix and one setSynchronize call). The unmodified production keychain remains untouched.

The fixture now replaces the production credential-storage module with an adapter that rejects all reads, writes and removals. Synthetic sessions remain in the existing in-process service fixture. It neither stores credentials in localStorage nor claims secure-storage validation. Vite's alias-resolved paths are handled explicitly, and a build-graph assertion rejects any production secure-storage or Supabase dependency entering this fixture. This is a test-target boundary repair; native qualification must still pass before signing.

No microphone, provider calls, real account credentials, Apple transaction requests or production changes are involved. The simulator result does not establish a physical-device PASS.
