# Codemagic API delivery for SOLAPATH Staging

Verified December 14, 2026: [GitHub API verification run 49293500282](https://github.com/rodriguezdiego326-max/the-way-app/actions/runs/49293500282) passed all 12 tests, authenticated with the saved repository secret, and read the completed Build 332 delivery through API v3. The recorded Apple result was VALID, INTERNAL_ONLY and IN_BETA_TESTING, with one existing owner and zero individual assignments. This verification created no Codemagic build and uploaded nothing to Apple. The sanitized record is in [codemagic-api-332-verification.json](evidence/codemagic-api-332-verification.json). Build triggering is configured and covered by offline request tests; this live check used only GET requests because delivery was already complete.

The GitHub Actions workflow codemagic-api-332.yml bypasses Codemagic's browser branch picker. It uses the repository secret CODEMAGIC_API_TOKEN, available only to its two API steps. Put the token in repository Settings → Secrets and variables → Actions → New repository secret. Never put it in this repository, a workflow input, a repository variable, an artifact, or a chat message.

Find the personal token at https://codemagic.io/settings under API token → Show. In the Codemagic menu, the email/avatar opens this account page. The separate Settings entry opens team integrations and does not contain this token. Keep the token in https://github.com/rodriguezdiego326-max/the-way-app/settings/secrets/actions as CODEMAGIC_API_TOKEN.

Build 332 was already delivered by Codemagic run 6b1fdc196ec480f3788e8c57 at 2026-12-14T12:40:52Z. The transfer branch was retired after verification. The current request includes existingBuildId for that run: the launcher reads the existing build and its sanitized delivery receipt without creating a build, uploading an IPA, or needing the deleted package key. Do not remove existingBuildId to repeat this completed delivery.

The workflow is restricted to codex/codemagic-api-332. It accepts no arbitrary app, branch or workflow. The launcher pins the delivery control commit and passes it as reviewed_commit; the Codemagic scripts independently check the actual checkout, signed IPA, and existing single-owner TestFlight audience. It does not compile a new app.

API v3 uses https://codemagic.io as declared by the current OpenAPI schema. The api.codemagic.io host in the support example returned HTTP 404 for the v3 app lookup. Credentials are sent only to the fixed schema-declared origin with redirects disabled.

For a newly reviewed package, the procedure is to inspect the Apple inventory, then deliver the approved existing package. Build 332 is complete and its request is fixed to read its existing run. A new package needs its own reviewed allowlist and package receipt. Use a unique request ID for each distinct action. A repeat of the same request resumes its existing Codemagic run. API POST requests are never retried automatically. An uncertain acceptance must be reconciled by the request label before another launch.

The API only returns completed step logs. The Codemagic preparation step therefore creates a new RSA key pair, keeps its private key on the worker, and finishes after logging its public challenge. The GitHub launcher validates that challenge and publishes a sanitized handoff artifact. The authorized operator/agent verifies the build ID, branch, commit and artifact, seals the locally retained package key to that public key, and commits only the sealed response as the sole child of the reviewed delivery commit. No plaintext package key crosses Git or needs to be pasted by the owner.

The second Codemagic step consumes its private-key file, authenticates the response, verifies the existing IPA, uploads once, and checks Apple's processed build and owner-group relationship. GitHub resumes monitoring after publishing the handoff and requires the explicit OWNER_ONLY_TESTFLIGHT_DELIVERED receipt. A successful build status alone is insufficient.

The token controls Codemagic builds and is separate from the package encryption key. Future package versions require a newly reviewed allowlist and package receipt. Production and Android workflows are not supported by this launcher.

References: https://codemagic.io/api/v3/schema and https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets
