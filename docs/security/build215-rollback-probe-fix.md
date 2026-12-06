# Build 215 rollback probe correction

The PostgreSQL job in run 47606805301 failed at the intentionally failing rollback probe, because the inline workflow contained a single dollar delimiter rather than a valid SQL dollar-quoted block. The test did not reach its intended exception assertion. This is a test-construction failure, not evidence that the migration itself failed or that rollback is broken.

Generate the probe from a standalone Python script using an explicit tagged delimiter. The workflow still requires the exact expected exception, checks that the audit, pause and duplicate-guard tables and global RPC do not exist afterward, then applies the unchanged combined migration and runs the complete regression. No security tests are removed or bypassed. No production changes.
