# Codemagic API delivery for SOLAPATH Staging

The GitHub Actions workflow codemagic-api-332.yml bypasses Codemagic's browser branch picker. It uses the repository secret CODEMAGIC_API_TOKEN, available only to its two API steps. Put the token in repository Settings → Secrets and variables → Actions → New repository secret. Never put it in this repository, a workflow input, a repository variable, an artifact, or a chat message.

The workflow is restricted to codex/codemagic-api-332. It accepts no arbitrary app, branch or workflow. The launcher pins the delivery control commit and passes it as reviewed_commit; the Codemagic scripts independently check the actual checkout, signed IPA, and existing single-owner TestFlight audience. It does not compile a new app.

Change .github/codemagic-332-request.json to inspect for a read-only Apple inventory, then deliver for the approved existing package. Use a unique request ID for each distinct action. A repeat of the same request resumes its existing Codemagic run. API POST requests are never retried automatically. An uncertain acceptance must be reconciled by the request label before another launch.

The API only returns completed step logs. The Codemagic preparation step therefore creates a new RSA key pair, keeps its private key on the worker, and finishes after logging its public challenge. The GitHub launcher validates that challenge and publishes a sanitized handoff artifact. The authorized operator/agent verifies the build ID, branch, commit and artifact, seals the locally retained package key to that public key, and commits only the sealed response as the sole child of the reviewed delivery commit. No plaintext package key crosses Git or needs to be pasted by the owner.

The second Codemagic step consumes its private-key file, authenticates the response, verifies the existing IPA, uploads once, and checks Apple's processed build and owner-group relationship. GitHub resumes monitoring after publishing the handoff and requires the explicit OWNER_ONLY_TESTFLIGHT_DELIVERED receipt. A successful build status alone is insufficient.

The token controls Codemagic builds and is separate from the package encryption key. Future package versions require a newly reviewed allowlist and package receipt. Production and Android workflows are not supported by this launcher.

References: https://codemagic.io/api/v3/schema and https://docs.github.com/en/actions/how-tos/write-workflows/choose-what-workflows-do/use-secrets
