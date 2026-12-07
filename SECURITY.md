# Security and data handling

## Reporting vulnerabilities

Do not open public issues for suspected vulnerabilities. Report them privately through GitHub's security advisory workflow when it is enabled, or contact the repository maintainer privately.

## Automated security checks

Pull requests and the default branch are checked with CodeQL security-extended analysis for Python and JavaScript/TypeScript, Gitleaks repository-history scanning, pip-audit for Python dependencies, and npm audit for frontend dependencies. Dependabot checks Python, npm, and GitHub Actions dependencies weekly.

Every third-party GitHub Action is pinned to a full commit SHA, with the release tag in a comment. Dependabot's github-actions updates bump the SHA and the comment together, so review those PRs like any other dependency change.

Repository settings, as checked through the GitHub API on 2026-12-05:

- Secret scanning: enabled.
- Push protection: enabled.
- The `main` ruleset requires a pull request and the `build` and `CodeQL` checks, and blocks deletion and force pushes.
- Dependency graph: not enabled (the SBOM endpoint returns 404). Dependency review stays skipped until it is enabled and the `DEPENDENCY_GRAPH_ENABLED` repository variable is `true`.

Workflow scans do not replace these repository-level protections.

## Data provenance

The application ships no static event, flight, or hotel records. AI-generated plans and answers are labelled as unverified suggestions.

Online news results include their source URL and retrieval timestamp, but remain unverified search results. Users must open the source before relying on time-sensitive details. Travel news older than 30 days is dropped.

Itinerary references carry `verified: false`, a retrieval timestamp, and a `freshness_status` taken from the publication date: `recent_unverified` (published within a year of retrieval), `stale` (older than a year; the results page says so), or `unverified` (no date, an unreadable date, or a future date). None of these labels means the content was checked.

Known limitation: venue opening hours, prices, availability and transport schedules are not confirmed by any authoritative provider. The APIs that offer this (maps, booking, and transit data) are paid or metered, which the project's free-tier budget rules out. Search references are context for the model, not citations for individual claims, and every plan says so.

The frontend sends hardening headers (nosniff, frame denial, referrer policy, permissions policy, and a CSP limited to framing, base URL, plugins and form targets). The API adds nosniff, frame denial, `Referrer-Policy: no-referrer`, and `Cache-Control: no-store` on API responses. Chat replies are rendered by a small Markdown renderer that builds React elements only and allows http(s) links only.

## Authentication and travel memory

Supabase Auth is the identity provider. The backend validates every bearer token with Supabase Auth's `/auth/v1/user` endpoint before processing memory requests. It forwards the same user access token, not a service-role key, to Supabase Data API. The database enforces ownership with row-level security policies on every read, insert, update, and delete.

The `user_id` stored on a memory is assigned from the verified Auth user, never from request input. API queries also filter by that verified subject. Deleting an Auth user cascades to their memories.

The frontend uses the Supabase publishable key only. Never expose a Supabase secret or service-role key in frontend variables or source code. Persistent memory is account-scoped; chat does not yet retrieve or write long-term memories.

Tracking: GitHub issues #13 and #16. See [DATA_PRIVACY.md](docs/DATA_PRIVACY.md) for stored fields, retention, and deletion behavior. Issue #13 remains open until cross-account isolation and account deletion are verified against the live project.

## Vulnerability triage

1. Treat confirmed critical vulnerabilities and exposed credentials as immediate incidents. Revoke or rotate exposed credentials before removing them from history.
2. Block merges that introduce known high-severity vulnerabilities unless the maintainer records a time-bounded exception and mitigation.
3. Review medium and low findings during routine dependency maintenance.
4. Record the affected package, advisory, impact, mitigation, and verification result in the relevant issue or pull request.
5. Never paste secrets into issues, logs, commits, or chat.

### Resolving findings by tool

- **CodeQL** (Security tab, Code scanning): open the alert, follow the data-flow path, and fix the sink, for example by validating a URL scheme or escaping output. Dismiss an alert as a false positive only with a written reason in the dismissal. `CodeQL` is a required check, so a new high-severity alert blocks the merge.
- **Gitleaks:** treat every hit as a real secret until proven otherwise. Rotate the credential at its provider first, then remove it from the code. Removing it from git history does not revoke it. Record a confirmed false positive by adding its fingerprint to `.gitleaksignore`, and say why in the PR.
  - The weekly scheduled run and manual runs scan the full git history; pull requests scan only their own commits. A history finding therefore shows up only on the schedule. Accepted historical findings are listed by fingerprint, with a reason, in `.gitleaksignore`. Fingerprints are used because the commit/path allowlists in `.gitleaks.toml` were not applied by gitleaks 8.24.
  - Accepted historical findings: an NVIDIA NIM API key committed on 2025-08-17 (`backend/app/services/llm_client.py`, removed from the code since; the key must stay revoked at NVIDIA), a CHANGELOG false positive, and a synthetic test key in `backend/tests/test_digest.py`.
- **pip-audit:** upgrade the package in `backend/requirements.txt` to the fixed version and run the backend tests. If no fix exists, record the advisory ID, why the vulnerable path is not reachable, and a review date in the PR, then pass `--ignore-vuln <ID>` in the workflow.
- **npm audit:** run `npm audit fix` in `frontend/` (never `--force` without reading the major-version changes), then `npm run lint` and `npm run build`. For an advisory in a transitive dependency with no fix, use an `overrides` entry in `package.json` and document it the same way.
- **Dependabot PRs:** merge only when CI is green. Read the release notes for major-version bumps.

The dependency-review workflow checks pull requests for newly introduced high-severity vulnerabilities when the repository Dependency graph is enabled and the DEPENDENCY_GRAPH_ENABLED repository variable is set to true. Python and npm audit jobs run independently of that setting. Dependabot is configured to open weekly grouped update PRs for Python, npm, and GitHub Actions dependencies. CodeQL, Gitleaks, pip-audit, and npm audit run through the existing CI/security workflows. Repository-level Dependency graph, secret scanning, push protection, and required checks must still be verified in GitHub settings. The Dependency Review action currently skips until the graph is enabled; its first run confirmed the graph is disabled.
