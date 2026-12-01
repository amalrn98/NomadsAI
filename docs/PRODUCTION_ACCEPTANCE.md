# Production acceptance runbook

This runbook defines the minimum live checks required before NomadsAI can be described as production-ready. Use dedicated test accounts and a separate Supabase project for destructive restore tests. Never paste secrets into GitHub issues, logs, source files, or chat.

## 1. Supabase tenant isolation (issue #13)

Use two test accounts, A and B, in the production-like project.

1. Sign in as A and create a travel memory. Record its UUID.
2. Sign in as B. Confirm B's memory list does not contain A's UUID.
3. As B, request `PATCH /api/memory/{A_MEMORY_ID}` and `DELETE /api/memory/{A_MEMORY_ID}`. Both must return 404 and must not alter A's row.
4. As A, confirm the row still exists and its contents are unchanged.
5. Repeat with B creating a row and A attempting to read, patch, and delete it.
6. Query the database as an authorized operator and verify both rows have the expected `user_id`. Do not disable RLS during this test.

Record the deployment commit, test time, result for each operation, and the Supabase project reference (not its URL or credentials). A passing unit test is not a substitute for this live check.

## 2. Account deletion and backup retention (issue #13)

Full account deletion must remove the Supabase Auth identity and rely on the `ON DELETE CASCADE` foreign key to remove `public.travel_memories`.

1. Create a disposable test account and at least one travel memory.
2. Record the Auth user UUID and memory row count.
3. After the self-service deletion route is merged and `SUPABASE_SERVICE_ROLE_KEY` is configured in Render, sign in as that disposable account and use `/account/delete`. Enter the account email and the exact confirmation phrase.
4. Verify the Auth user no longer exists and the memory row count for that UUID is zero.
5. Verify that retained manual backup files are handled under the backup retention policy. Deleting a live row does not rewrite previously created backup files.

If the self-service route is not configured, use the Supabase administrator controls only as a separate cascade test. That does not verify the self-service flow. Do not run this procedure against a real user's account. Account deletion is not considered verified until the Auth deletion, memory cascade, and retained-backup behavior are all checked.

## 3. Redis multi-client and restart behavior (issue #16)

The CI workflow starts an ephemeral Redis service and runs `backend/tests/test_redis_integration.py`. This proves atomic idempotency and account quotas across independent Redis connections, not managed-provider durability.

For the production Upstash instance:

1. Use a test account and trigger enough digest requests to exercise the account quota.
2. Restart or redeploy the backend, then confirm the quota remains enforced.
3. If a second backend instance is available, send concurrent requests through both instances and confirm only one request with a given idempotency key can enter the send phase.
4. Confirm Redis unavailability causes production digest and rate-limited routes to fail closed with 503, not silently fall back to process memory.
5. Confirm the managed Redis plan's persistence, eviction, and retention behavior in the provider dashboard.

Never use a production user's idempotency key or consume real email quota during this test.

## 4. Backup and restore drill (issue #16)

Follow [DATABASE_BACKUPS.md](DATABASE_BACKUPS.md) using a separate Supabase project. Apply migrations first, restore the table dump, restore matching Auth identities through an approved process, then repeat the two-account RLS test. Record backup timestamp, dump size, restored row count, RLS enabled state, and elapsed restore time. Keep backup files encrypted and access-controlled. The current free-tier procedure is manual and does not include Auth identities.

## 5. Gemini, streaming, and CORS smoke test (issue #17)

Configure the Render secret `SMOKE_TEST_TOKEN`, GitHub Actions secret `PRODUCTION_SMOKE_TOKEN`, and repository variables `PRODUCTION_API_BASE` and `PRODUCTION_FRONTEND_ORIGIN`. Ensure the exact frontend origin is in Render `CORS_ORIGINS`. Run the manual Production smoke test workflow after deployment. It must pass process health, configuration readiness, CORS preflight including the digest idempotency header, Gemini generation, and Gemini streaming.

A configured key or `/healthz` response alone does not prove the Gemini model is available. The smoke workflow consumes Gemini quota.

## 6. GitHub security settings (issue #19)

In repository Settings:

- Enable the Dependency graph.
- Enable Dependabot alerts and security updates.
- Enable secret scanning and push protection where available for the repository's visibility and plan.
- Protect `main`: require pull requests, require the CI and Security status checks, require branches to be up to date where practical, and block force pushes and branch deletion.
- Require conversation resolution and at least one independent review when a second maintainer is available. Do not require an unavailable reviewer on a single-maintainer repository.
- Confirm administrators are subject to the ruleset, or document the explicit bypass policy.
- Set repository variable `DEPENDENCY_GRAPH_ENABLED=true` only after the graph is enabled.

The workflows cannot enable these repository settings on their own. Verify the settings in GitHub's UI and then confirm Dependency Review runs on a test PR instead of skipping.

## 7. Digest abuse controls (issue #20)

Digest delivery requires an authenticated account with a verified email. It is restricted by IP and account quotas, uses Redis idempotency, and sends only to the account email. Provider-level daily/monthly quotas and abuse alerts must also be configured at the SMTP provider. Confirm provider quotas and alert destinations in its dashboard. The application cannot enforce an account-wide SMTP spend cap when the provider accepts mail outside the application's control.
