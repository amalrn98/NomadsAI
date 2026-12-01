# Data, retention, and deletion

## Data stored

When a signed-in user saves a travel memory, NomadsAI stores these fields in Supabase PostgreSQL:

- Supabase Auth user ID (ownership key)
- Title, text content, destination
- Optional image URL, mood, weather, and companion labels
- Creation timestamp

The application does not store a user's password. Supabase Auth handles credentials. The frontend uses a publishable key; backend memory requests validate the Supabase access token and pass that token to Supabase PostgREST so row-level security is enforced.

## Access controls

Every memory read, create, update, and delete operation is scoped to the authenticated subject. The database has RLS policies that require `auth.uid() = user_id`. The API derives `user_id` from the verified token and does not accept it from the request body.

## Retention

There is no automatic age-based deletion or scheduled retention window. A memory remains stored until the user deletes it or the account is deleted by a project administrator. The database foreign key uses `ON DELETE CASCADE`, so deleting the corresponding Supabase Auth user also deletes that user's travel-memory rows.

## User deletion controls

- Individual memories can be deleted from the travel journal.
- The application exposes a self-service deletion page at `/account/delete`. The signed-in user must provide the verified account email and type `DELETE MY ACCOUNT`.
- The backend derives the Auth user ID from the validated Supabase session. It never accepts a user ID from the request body.
- The backend uses `SUPABASE_SERVICE_ROLE_KEY` only on the server to call the Supabase Admin delete-user endpoint. This secret must never be exposed to the browser.
- Supabase Auth deletion cascades to that user's `public.travel_memories` rows through the foreign key.
- The endpoint is disabled and fails closed until `SUPABASE_SERVICE_ROLE_KEY` is configured in Render.
- Manual database backups can retain deleted memory data until those backup files are securely removed under the backup operator's retention policy. See [DATABASE_BACKUPS.md](DATABASE_BACKUPS.md).

## Verification status

Automated tests cover token-derived ownership, user-scoped API filters, deletion confirmation, and server-only use of the Admin API credential. Live cross-account isolation and the Auth deletion cascade still require verification against the production Supabase project using disposable test accounts. Do not treat those live checks as complete until they pass.
