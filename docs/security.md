# Security notes

This is a local academic prototype. It is not hardened for deployment on a public network.

## Administrator accounts

- Passwords are hashed with bcrypt; the backend uses the installed `bcrypt` API directly to avoid Passlib incompatibility with bcrypt 5.
- Login issues a signed bearer JWT. Every protected request reloads the administrator from the database and checks that the account remains enabled. The role is taken from the database, not from the token's role claim.
- Create administrator accounts through initial setup or an authenticated administrative workflow. Current setup does not create a demo administrator.
- The login page offers first-admin signup only when the database has no admin account, and the API disables that route outside development/test. Do not expose a development server publicly while initial signup is available. For deployed environments, provision the first account through trusted server-side access.
- `XSS` in the frontend can access the token stored in local storage. A production deployment should use a reviewed session design, CSP, TLS, and stronger operational controls.

## Device ingestion

- Device events use a shared `DEVICE_API_KEY` header configured on the backend. It is a prototype integration boundary, not per-gateway credential management or rotation.
- Do not use the example/default key outside an isolated local environment. Provide distinct managed credentials and rate limiting before exposing ingestion publicly.
- Event payloads must not contain personal information. Request bodies and keys should not be logged.

## Database and Supabase

- The backend connects directly to the configured database. Supabase service credentials belong only in backend environment configuration and must never be placed in `frontend/.env`.
- No Supabase client is used by the browser, so browser-facing RLS policies are not part of the current access path. The API enforces public/admin/device separation.
- Supabase schema changes are tracked as forward SQL migrations under `supabase/migrations/`. Local SQLite development creates missing tables from SQLAlchemy metadata at startup; this does not alter existing columns. Apply the matching SQL migration before deploying a schema change to PostgreSQL/Supabase.

## Other controls and limitations

- CORS uses the explicit `CORS_ORIGINS` environment list.
- HTTPS termination, rate limiting, credential rotation, brute-force protection, and deployment secrets management are not implemented by this prototype.
- Set strong random JWT and device keys in local environment configuration. Never commit `.env` files.
