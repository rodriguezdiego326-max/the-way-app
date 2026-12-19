# Pending account removal · Operator guide

Internal release candidate. Use this guide only with the session-aware deletion procedure and its matching schema. The monitor has no scheduler or external destination.

## Readiness

Run [the read-only preflight](removal-status-preflight.sql) as an authorized operator. Before installation, confirm the two routine names are free, the authenticated role can already resolve the private schema, and no unexpected objects exist. Stop for review if the catalog differs. The preflight does not install the feature or authorize any change.

After installation, run [the aggregate query](pending-summary.sql) with the restricted operator connection. Never expose this query as a public endpoint. A missing table, a timeout or a permission failure means status is unknown. Do not record it as quiet.

## Interpretation

| State | Meaning | Action |
| --- | --- | --- |
| QUIET | No unresolved Auth ID appears in this snapshot. | Check the independent deletion record for any incident under review. This count alone cannot confirm completion. |
| IN_PROGRESS | Every pending ID has an active attempt. | Allow the existing attempt to finish. Read again after the attempt expires if the state persists. |
| REVIEW | At least one pending ID has no attempt or an expired attempt. | Check Auth service health and the support process. If the person asks for help, direct them to the manual confirmation screen. Do not initiate deletion for them. |
| CHECK_DATA | A pending ID has a profile or is missing its Auth parent. | Pause rollout and investigate consistency, including possible restoration from a backup. Do not clear the marker to dismiss the alert. |

Record the environment, check time, state and aggregate counts only. Share no email, account ID, access token, receipt, conversation or individual deletion record in routine alerts. The counts cover this database and cannot confirm cleanup on devices or storage providers.

## Retention and retry

A retry lock expires independently of the pending ID. Operator cleanup of expired locks cannot release the pending ID. An authenticated person can confirm deletion again after a definite sign-in removal failure. Once the Auth identity is removed, the database removes the marker by cascade. Reusing an email creates a different identity.

Before rollout, assign responsibility for unresolved attempts and approve retention for abandoned sign-ins. The candidate has no time-based purge of pending IDs. Test alert delivery, acknowledgment and recovery on the intended service. Record evidence separately for failed and repeated data deletion steps.
