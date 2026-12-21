# SOLAPATH — isolated atomic database CI review
December 20, 2026, Central. **Not yet published, not yet run. No release authority.**

This standalone tree reuses the exact synthetic operator and 56-case native PostgreSQL harness from SOLAPATH-Multilineage-Atomic-Operator-Review.zip. No real records, hosted URLs, credentials, app source, Codemagic configuration, or Apple integrations are included.

## Prepared CI
- One explicitly named qualification branch, one standard Ubuntu Linux job, ten-minute timeout, read-only GITHUB_TOKEN and no persisted credentials.
- Integrity manifest covers lab inputs and workflow. The checkout action is SHA-pinned; PostgreSQL 17 Bookworm is a major-version tag, so the workflow records the resolved image digest and runtime version, not a pre-verified immutable digest. The Docker image gets Python during build; execution has networking disabled, read-only source and root filesystem, a private writable temporary filesystem, a non-root PostgreSQL user, dropped capabilities and no published ports.
- Runs all seven harness checks then the 56 database cases. Actual evidence must be captured from the completed job and inspected; no release gate is cleared by a green workflow alone.
- The branch must be isolated from the integration branch; do not merge this standalone review tree. Before publication confirm that unrelated repository integrations or build webhooks cannot dispatch work. Do not trigger Codemagic or Apple activity.

## Current verified result
Seven of seven local harness tests passed again; YAML, exact branch and job constraints, credential-free workflow, integrity manifest, and local isolation flags checked. Native PostgreSQL and Docker are not available in this workspace, so **zero of 56 database cases have executed**. No GitHub branch/commit, hosted database access, build, or paid service was used to prepare this package. No new release readiness claim.

Next: one approved, isolated GitHub Actions standard Linux run, only if no paid services or other CI workflows would be triggered. If that cannot be verified, use a local disposable PostgreSQL 17 host instead. Stop on any failure and leave distribution blocked.
