# Setup Guide (Windows)

## Prerequisites

1. **Python 3.11+** — Download from [python.org](https://www.python.org/downloads/)
2. **Node.js 18+** — Download from [nodejs.org](https://nodejs.org/)
3. **Git** — Download from [git-scm.com](https://git-scm.com/)

## Backend Setup

### 1. Create Virtual Environment
```powershell
cd backend
python -m venv venv
.\venv\Scripts\Activate.ps1
```

### 2. Install Dependencies
```powershell
pip install -r requirements-dev.txt
```

If you encounter build errors (missing Rust/C compiler for some packages), try:
```powershell
pip install --only-binary :all: -r requirements.txt
```

### 3. Configure Environment
```powershell
copy .env.example .env
```
The checked-in example defaults to SQLite and works for local development without external services. Replace the placeholder JWT and device keys before using the application.

### 4. Create the First Administrator and Register Real Data

For an existing local SQLite database, run the additive migration first. For PostgreSQL/Supabase, apply the forward SQL files in `supabase/migrations/` in timestamp order before creating an admin.

```powershell
python create_admin.py
```

The command prompts for an email, display name, and password without echoing the password. After creating the first account, sign in at `http://localhost:5173/admin/login`. Existing administrators can create additional administrator accounts from the protected API. Add actual buses from **Bus Management**. The legacy `python seed.py` command is disabled and inserts no records. After applying the database migrations, preview old seed rows with `python cleanup_seed_data.py`; use `--apply` only after reviewing the exact IDs.

### Import an attributed GTFS feed

For local SQLite, from `backend/`, choose SQLite explicitly if your `.env` points to another database, then run the importer with the correct source and license details:

```powershell
$env:DATABASE_URL = 'sqlite+aiosqlite:///./data/smart_bus.db'
python import_gtfs.py ..\path\to\feed.zip `
  --source-name 'Publisher and feed catalog name' `
  --source-url 'https://source.example/feed' `
  --license-name 'License identifier' `
  --data-quality-note 'Known coverage or accuracy limitations' `
  --activate
Remove-Item Env:DATABASE_URL
```

The importer validates before writing, retains feed attribution and version metadata, and commits all supported GTFS records in one transaction. For PostgreSQL/Supabase, apply `20261130000000_transit_gtfs_tables.sql` after prior migrations and configure the importer’s database URL deliberately. The supplied BMTC community feed is under ODbL per its publisher; retain attribution and the share-alike notice if redistributing an adapted database. Its schedule caveat is displayed in the public Routes pages.

Alternatively, in a local `APP_ENV=development` setup, use **Create the initial admin account** from the admin login page. This one-time signup is disabled outside development/test environments and closes automatically after the first admin is created.

### 5. Run the Server
```powershell
uvicorn app.main:app --reload --port 8000
```

To view the GTFS feed imported into the local SQLite database, set `$env:DATABASE_URL = 'sqlite+aiosqlite:///./data/smart_bus.db'` in that same PowerShell session before starting Uvicorn. The populated local database is stored at `backend/data/smart_bus.db`. The remote PostgreSQL import attempt failed on disk capacity and its migration state is not visible through the current backend connection. Do not switch to PostgreSQL expecting this feed to be loaded; resolve the database target and capacity, then apply/verify the migration and import.

The API is now available at `http://localhost:8000`. Visit `http://localhost:8000/docs` for Swagger UI.

## Frontend Setup

### 1. Install Dependencies
```powershell
cd frontend
npm install
```

### 2. Configure Environment
```powershell
copy .env.example .env
```

### 3. Run Dev Server
```powershell
npm run dev
```

The frontend is available at `http://localhost:5173`.

## Troubleshooting

| Issue | Solution |
|-------|----------|
| `pip install` fails with build errors | Use `--only-binary :all:` flag |
| Python version too old | Ensure Python 3.11+ is installed |
| Port 8000 in use | Change `APP_PORT` in `.env` |
| Port 5173 in use | Vite will auto-select next available port |
| CORS errors | Ensure `CORS_ORIGINS` in backend `.env` includes frontend URL |
| "Module not found" in Python | Ensure venv is activated and you're in the `backend/` directory |

## Using Supabase (Optional)

For PostgreSQL instead of SQLite, create a new Supabase project and apply the baseline schema in `supabase/migrations/20261121000000_initial_schema.sql` to its empty database. The baseline is a one-time schema creation script, not a repeatable migration runner.

1. Create a project at [supabase.com](https://supabase.com)
2. Get the connection string from Settings → Database
3. Update `DATABASE_URL` in `backend/.env`:
   ```
   DATABASE_URL=postgresql+asyncpg://postgres:PASSWORD@db.PROJECT.supabase.co:5432/postgres
   ```
4. Set the backend `DATABASE_URL` to the connection string. The backend will create missing tables at startup; use the checked-in baseline schema for a new Supabase database and reviewed migrations for future schema changes.
