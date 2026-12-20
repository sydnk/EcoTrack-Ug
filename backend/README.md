# EcoTrack backend

FastAPI service for EcoTrack. The API uses MySQL in deployment; SQLite is used
only by the automated tests.

## Local setup (Windows PowerShell)

From the repository root:

```powershell
Copy-Item backend\.env.example backend\.env
Set-Location backend
py install 3.14
py -3.14 -m venv .venv-py314
.\.venv-py314\Scripts\python.exe -m pip install -r requirements-dev.txt
```

Set `DATABASE_URL` in `backend\.env` to a MySQL database and replace
`AUTH_TOKEN_SECRET` with a random secret of at least 32 characters. For example:

```powershell
python -c "import secrets; print(secrets.token_urlsafe(48))"
```

In MySQL Workbench, connect to your local MySQL Server and run this as an
administrator, replacing the example password with a strong unique one:

```sql
CREATE DATABASE ecotrack
  CHARACTER SET utf8mb4
  COLLATE utf8mb4_unicode_ci;
CREATE USER 'ecotrack_app'@'127.0.0.1' IDENTIFIED BY 'REPLACE_WITH_A_STRONG_PASSWORD';
GRANT SELECT, INSERT, UPDATE, DELETE ON ecotrack.* TO 'ecotrack_app'@'127.0.0.1';
```

Apply `migrations\001_initial_schema.sql`, `migrations\002_notifications.sql`,
and `migrations\003_waste_classification.sql` to the `ecotrack` database, in
that order, using the administrator account. The application account
intentionally does not have schema-creation privileges. Then update
`DATABASE_URL` in `backend\.env`, for example:

If you already applied migrations 001 and 002, apply only 003 now.

```text
mysql+pymysql://ecotrack_app:YOUR_PASSWORD@127.0.0.1:3306/ecotrack?charset=utf8mb4
```

Use a URL-safe password or percent-encode special characters in the connection
URL. Restart the API after changing `.env`, then check
`http://127.0.0.1:8000/api/health/database`.

Start the API:

```powershell
.\.venv-py314\Scripts\python.exe -m uvicorn app.main:app --reload
```

The API is available at `http://127.0.0.1:8000`; interactive endpoint
documentation is at `/docs`. `GET /api/health` does not require MySQL;
`GET /api/health/database` does.

Serve the frontend from the repository root in a second terminal, for example
with `python -m http.server 5500`. The default CORS list allows localhost ports
5500 and 8000. If the API is hosted elsewhere, set
`window.ECOTRACK_API_BASE_URL` before `auth-api.js` loads on the login and signup
pages, and configure that frontend origin in `FRONTEND_ORIGINS`.

Resident photos are kept outside MySQL in the private `backend\uploads` folder
by default. This is suitable for local development; a deployed service needs
private persistent object storage and a configured upload adapter.

## Authentication endpoints

- `POST /api/auth/register` creates resident, collector, or organization accounts.
  Residents are approved immediately. Collector and organization accounts remain
  pending until approved; public registration cannot create admins.
- `POST /api/auth/login` accepts an identity, password, and role. Successful
  sign-in returns a short-lived bearer token.
- `GET /api/auth/me` returns the authenticated account when sent
  `Authorization: Bearer <token>`.
- `POST /api/pickups` stores a resident pickup request and its photo.
- `POST /api/classify` classifies an uploaded resident waste photo with the
  server-side TFLite model and returns its label, EcoTrack category, confidence,
  and model version.
- `GET /api/pickups` lists the signed-in resident's requests or the collector's
  open and assigned requests.
- `PATCH /api/pickups/{id}/status` lets a collector accept, flag, or complete
  an allowed pickup transition.
- `GET /api/pickups/{id}/photo` serves the photo only to its resident or an
  eligible collector.
- `GET /api/notifications` lists incoming pickup and message updates for the
  signed-in resident or collector. Opening the notification center marks them
  as read.
- `GET` and `POST /api/pickups/{id}/messages` provide a conversation between a
  resident and the collector assigned to that request.

The signed-in resident dashboard sends photos to the backend classifier before
scheduling. It uses the 224×224 RGB model input and the model's embedded
`[-1, 1]` rescaling layer. On pickup creation, the server runs inference again;
when the resident confirms the CNN suggestion, the server-selected category is
saved, otherwise the resident's manual category is preserved alongside the
prediction label, confidence, and model version.

The model at the repository root is used by default. Relative
`WASTE_MODEL_PATH` entries in `backend\.env` are resolved from the repository
root. Runtime inference uses LiteRT, not TensorFlow training libraries.
The class mapping is Cardboard → Paper, Food Organics/Vegetation → Organic,
Textile Trash → Textile, and Miscellaneous Trash → Mixed; the other model labels
map to their matching categories. Confidence is the model's softmax score, not
a calibrated guarantee of correctness.

Passwords are hashed with Argon2id. Never commit `backend\.env` or use the
example token secret in a deployed environment.

Run backend tests from this directory:

```powershell
.\.venv-py314\Scripts\python.exe -m pytest tests
```
