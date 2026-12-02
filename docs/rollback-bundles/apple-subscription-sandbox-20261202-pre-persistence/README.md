# Rollback bundle: apple-subscription-sandbox (pre-persistence era)

Captured 2026-12-02 before deploying the persistence-integrated function.

These files reflect the LAST DEPLOYED behavior: index.ts WITHOUT the
persistVerifiedSample call (the deployed version ended the success path at
`return json(describeVerifiedSample(...))`). appleRoot.ts, policy.ts and
deno.json are byte-identical between eras and are included for completeness.

To roll back: restore a pre-persistence index.ts (success path ending at
`return json(describeVerifiedSample(tx..., userData.user.id));` with no
persistence call), re-add persist-free imports, and redeploy via the edge
function deploy tool. The response without the `persistence` field is fully
backward compatible, and the database table/RPC can safely remain — it is
append-only diagnostics.
