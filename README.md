# NomadsAI

**AI-powered travel planning, generated dynamically with Google Gemini.**

NomadsAI turns a natural-language travel brief into a structured itinerary. Describe the origin, destination, duration, dates, travel style, interests, and constraints in ordinary language. The application uses Gemini server-side to interpret the request and generate the plan.

The product direction is deliberately AI-first: Gemini is the sole AI provider, and itinerary content is generated for the request rather than selected from a pre-filled destination catalogue or curated itinerary library. Users should be able to describe destinations naturally, including common spelling errors, without being required to know internal destination codes.

> **Trust boundary:** An AI-generated itinerary is a planning suggestion, not a booking confirmation. Search references provide context, not proof. Venue access, opening hours, prices, transport schedules, weather, and availability must be verified with the relevant primary provider before purchase or travel.

## Product principles

- **Natural-language input:** accept complete travel briefs rather than requiring destination codes or rigid templates.
- **Dynamic generation:** use Gemini to interpret and generate itinerary content for the user's request. Do not add hardcoded destination aliases, prewritten itineraries, or a second AI provider as substitutes for model reasoning.
- **Evidence-aware output:** distinguish generated suggestions from facts verified by an authoritative provider. A search snippet is not a booking or availability check.
- **User control:** clearly communicate uncertainty, avoid implying that bookings have been made, and let users review a plan before relying on it.
- **Privacy by design:** keep AI credentials server-side, authenticate protected user operations, and enforce per-user database access.
- **Operational honesty:** report configuration, liveness, readiness, and live upstream checks as distinct states.

## Current status

NomadsAI is actively developed and deployed using managed services. The repository includes production-oriented security controls and operational workflows, but deployment does not mean every integration or control has completed end-to-end production verification.

| Area | Current implementation | Verification boundary |
| --- | --- | --- |
| Web application | Next.js App Router, React, TypeScript | Frontend build and deployment status are tracked separately |
| API | FastAPI, Python 3.11+ | `/healthz` is process liveness only |
| AI | Google Gemini, server-side | A configured key does not prove successful generation |
| Travel planning | Dynamic Gemini-generated itinerary | Generated content and search references are not authoritative verification |
| Identity | Supabase Auth, PKCE | Signup, callback, and session behavior require deployment testing |
| Persistent memories | Supabase PostgreSQL with row-level security | Cross-account isolation and deletion require live verification |
| Rate limiting | SlowAPI with Redis-backed shared storage in production | Redis connectivity and multi-instance behavior require operational checks |
| Email | Optional SMTP integration | Delivery must be tested with the configured provider |
| Hosting | Vercel frontend, Render backend | Free-tier quotas, sleep behavior, and provider limits apply |

This project does not claim enterprise certification, regulatory compliance, guaranteed availability, or verified booking inventory. Review the security, privacy, deployment, and backup documentation before operating a production instance.

## Architecture

```text
Browser
  |
  v
Next.js frontend (Vercel)
  |                         Supabase Auth
  |                         Supabase PostgreSQL
  v
FastAPI backend (Render)
  |          |          |
  v          v          v
Gemini     Redis      SMTP (optional)
```

### Technology

- **Frontend:** Next.js App Router, React, TypeScript.
- **Backend:** FastAPI, Python 3.11+, Pydantic.
- **AI provider:** Google Gemini, accessed only from backend services.
- **Authentication and persistence:** Supabase Auth and PostgreSQL.
- **Authorization:** Supabase row-level security for user-owned records.
- **Rate limiting:** SlowAPI with Redis storage in production.
- **Hosting:** Vercel for the frontend and Render for the API.
- **Optional email:** SMTP-compatible provider.

### Repository map

| Path | Responsibility |
| --- | --- |
| `frontend/` | Next.js application, pages, components, and browser-side Supabase integration |
| `backend/app/routers/` | FastAPI route handlers |
| `backend/app/services/` | Gemini integration, itinerary generation, search, email, and supporting services |
| `backend/app/auth.py` | Supabase access-token validation |
| `backend/app/rate_limit.py` | Rate-limit configuration and client identification |
| `backend/tests/` | Backend behavior, validation, authentication, and security tests |
| `supabase/migrations/` | Versioned database schema and access-control migrations |
| `.github/workflows/` | CI and security automation |
| `docs/` | Architecture, deployment, privacy, backups, development, and troubleshooting |
| `render.yaml` | Render service configuration |
| `CLAUDE.md` | Coding-agent project context |

## Quick start

### Prerequisites

- Git
- Python 3.11 or newer
- Node.js 22 or newer
- npm
- A Supabase project
- A Google Gemini API key

Redis and SMTP are optional for local development. Production rate limiting is designed to use shared Redis storage.

### 1. Clone the repository

```bash
git clone https://github.com/amalrn98/NomadsAI.git
cd NomadsAI
```

### 2. Configure and run the backend

```bash
cd backend
python -m venv .venv
```

Activate the virtual environment:

```bash
# macOS / Linux
source .venv/bin/activate

# Windows PowerShell
.venv\\Scripts\\Activate.ps1
```

Install dependencies and create the local environment file:

```bash
python -m pip install --upgrade pip
pip install -r requirements-dev.txt
cp .env.example .env
```

On Windows Command Prompt, use `copy .env.example .env`.

Set the required values in `backend/.env`:

```dotenv
GEMINI_API_KEY=your_gemini_api_key
GEMINI_MODEL=gemini-3.8-flash
CORS_ORIGINS=http://localhost:3000
SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Start the API from the `backend/` directory:

```bash
uvicorn app.main:app --reload --host 127.0.0.1 --port 8000
```

Backend endpoints:

| Endpoint | Purpose |
| --- | --- |
| `/` | API service information |
| `/docs` | Interactive OpenAPI documentation |
| `/healthz` | Process liveness |
| `/readyz` | Required production configuration check |
| `/api/ai-status` | AI provider configuration status |
| `/api/plan/` | Itinerary generation from structured fields |
| `/api/plan/brief` | Itinerary generation from a free-text trip brief |
| `/api/chat/stream` | Streaming travel Q&A |

Liveness and readiness do not prove that a live Gemini generation or other upstream operation succeeds. The protected `/internal/smoke/gemini` endpoint is reserved for the production smoke workflow and is not exposed in the public OpenAPI schema.

### 3. Configure Supabase

1. Create a Supabase project.
2. Set the project URL and publishable key in the backend environment.
3. Apply the SQL files in `supabase/migrations/` in ascending filename order.
4. Configure the required Auth sign-in methods and redirect URLs.
5. For local development, allow `http://localhost:3000/**` as an Auth redirect URL and set the local Site URL accordingly.

The migrations define user-owned travel memory data and row-level security policies. Do not disable RLS or broaden policies to work around an authorization failure. Use a separate Supabase project for a fork or independent deployment.

### 4. Configure and run the frontend

Open another terminal from the repository root:

```bash
cd frontend
npm ci
```

Create `frontend/.env.local`:

```dotenv
NEXT_PUBLIC_API_BASE=http://127.0.0.1:8000
NEXT_PUBLIC_SUPABASE_URL=https://YOUR_PROJECT_REF.supabase.co
NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY=your_supabase_publishable_key
```

Start the development server:

```bash
npm run dev
```

Open http://localhost:3000.

Only public configuration belongs in `NEXT_PUBLIC_*` variables. Never expose Gemini keys, SMTP credentials, Redis credentials, or Supabase service-role keys to the browser.

## Configuration reference

The backend template is `backend/.env.example`. Create frontend configuration in `frontend/.env.local`.

| Variable | Scope | Purpose |
| --- | --- | --- |
| `GEMINI_API_KEY` | Backend secret | Google Gemini API credential |
| `GEMINI_MODEL` | Backend | Gemini model identifier |
| `SUPABASE_URL` | Backend | Supabase project URL |
| `SUPABASE_PUBLISHABLE_KEY` | Backend | Publishable key used for Auth validation and user-scoped access |
| `SUPABASE_SERVICE_ROLE_KEY` | Backend secret | Admin credential used for confirmed account deletion flows |
| `CORS_ORIGINS` | Backend | Comma-separated allowed browser origins |
| `CORS_ORIGIN_REGEX` | Backend | Optional narrowly scoped preview-origin pattern |
| `RATE_LIMIT_STORAGE_URI` | Backend secret | Redis connection URI for shared rate-limit storage |
| `REDIS_URL` | Backend secret | Alternative Redis connection URI |
| `ALLOW_IN_MEMORY_RATE_LIMIT` | Backend | Explicit override for process-local rate limits; unsuitable for multi-instance production |
| `TRUSTED_PROXY_HOPS` | Backend | Trusted proxy configuration for client IP extraction |
| `SMOKE_TEST_TOKEN` | Backend secret | Token for protected production Gemini smoke checks |
| `DIGEST_GLOBAL_DAILY_LIMIT` | Backend | Application-wide UTC daily digest ceiling |
| `SMTP_HOST`, `SMTP_PORT`, `SMTP_USER`, `SMTP_PASS`, `FROM_EMAIL` | Backend | Optional email delivery |
| `NEXT_PUBLIC_API_BASE` | Frontend | FastAPI base URL |
| `NEXT_PUBLIC_SUPABASE_URL` | Frontend | Supabase project URL |
| `NEXT_PUBLIC_SUPABASE_PUBLISHABLE_KEY` | Frontend | Supabase publishable key |

Use strong, unique secrets in each environment. Do not commit local environment files or production credentials.

## Security and privacy

Security-sensitive behavior must be preserved during feature work:

1. Validate Supabase bearer tokens on protected backend routes.
2. Derive the authenticated user identity from the validated token, never from a client-supplied user ID.
3. Keep row-level security enabled for user-owned database records.
4. Keep service-role credentials and all provider secrets on the server.
5. Keep CORS origins and trusted proxy settings narrowly scoped to the actual deployment.
6. Use shared Redis rate limiting in production. Process-local memory is not a substitute for shared limits across instances.
7. Do not log access tokens, API keys, passwords, or unnecessary personal data.
8. Treat generated travel information and external search results as unverified until checked with authoritative sources.

Read [SECURITY.md](SECURITY.md), [Data privacy](docs/DATA_PRIVACY.md), and [Architecture](docs/ARCHITECTURE.md) before changing authentication, data access, or request trust boundaries.

## Tests and quality gates

Backend tests, from `backend/`:

```bash
python -m pytest -q
```

Frontend checks, from `frontend/`:

```bash
npm ci
npm run lint
npm run build
```

GitHub Actions provides repository CI and security checks. A passing CI run validates the checks configured in that workflow, not every production integration. Review the actual workflow results for the commit being released.

## Deployment and operations

- [Deployment guide](docs/DEPLOYMENT.md)
- [Architecture and trust boundaries](docs/ARCHITECTURE.md)
- [Local development](docs/LOCAL_DEVELOPMENT.md)
- [Troubleshooting](docs/TROUBLESHOOTING.md)
- [Database backup and restore](docs/DATABASE_BACKUPS.md)
- [Data privacy](docs/DATA_PRIVACY.md)
- [Security policy](SECURITY.md)

Operational requirements:

- Verify production environment variables before deployment.
- Keep Redis configured for shared production rate limiting.
- Run the protected Gemini generation and streaming smoke workflow after relevant backend changes.
- Verify authentication, RLS isolation, account deletion, and backup restoration with dedicated test accounts and procedures.
- Monitor provider quotas, latency, errors, and managed-service limits.
- Treat Render filesystems as ephemeral. Persistent user data belongs in managed storage.
- Test recovery procedures instead of assuming that configured backups are restorable.

## Contributing

See [CONTRIBUTING.md](CONTRIBUTING.md). Changes should include focused tests, preserve the security invariants above, and document operational implications. Do not introduce hardcoded destination catalogues, prewritten itinerary content, or another AI provider without an explicit product decision.

## License

See [LICENSE](LICENSE).
