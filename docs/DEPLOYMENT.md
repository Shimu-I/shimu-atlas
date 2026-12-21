# Deploying Shimu Atlas (Render + Supabase, free)

The app runs as one Docker container on Render. Its database is your Supabase project (PostgreSQL 17, Singapore).
**PDF files never go to the server**: each device keeps its own copies.

```
 phone / laptop  ──https──►  Render (this Docker image)  ──►  Supabase PostgreSQL (Singapore)
   PDFs stay here               login + sync + API              notes, progress, details, covers
```

## Safety built in

* `ATLAS_PUBLIC=true` makes the server **refuse to start** unless sign-in is on and a setup key of 16+
  characters is set. A forgotten setting cannot leave your library open.
* The owner account can only be created with the **setup key**, so a stranger who finds the address first
  cannot claim it. Wrong keys are rate limited. After the account exists, setup is closed for good.
* Cookies are `Secure` and `HttpOnly`. Every `/api` route needs the login, except the health check.
* `ATLAS_PUBLIC=true` also refuses to start unless `ATLAS_DATABASE_URL` is a PostgreSQL address, so a missing
  setting can never silently fall back to a SQLite file on a disk that is wiped on every restart.
* The server refuses PDF uploads. Nothing private goes in Git: the database address and setup key live only
  in Render's settings.

## CI/CD

| Step | Who | What |
|---|---|---|
| Check | GitHub Actions (`ci.yml`) | 6 checks on every pull request and every push to the main branches, including building and starting the Docker image |
| Deploy | Render | `autoDeployTrigger: checksPass`: a commit is deployed **only after every check passed** |

No tokens or deploy keys are stored in GitHub. Render must track the same branch as CI (`setup/init` today).

## One-time setup (you do these, I cannot sign in to your accounts)

### 1. Get the Supabase connection string (keep it private)
Use the **Session pooler** address, not the "Direct connection". Render cannot make IPv6 connections and the direct
address is IPv6-only on the free plan, so it fails from Render even with the right password.
1. Supabase dashboard, project `shimu-atlas`, **Project Settings**, **Database**, **Reset database password**.
   Choose a strong password, save it in your password manager.
2. Click **Connect**, open **Session pooler** (port 5432), and copy the `postgresql://` string.
3. Replace `[YOUR-PASSWORD]` with the password. If it has characters such as `@ : / ? #`, URL-encode them.
4. Add `?sslmode=require` at the end.
Treat the whole string like a password. Do not paste it into chat, Git or screenshots.

### 2. Create the Render service from the blueprint
1. Render dashboard, **New**, **Blueprint**.
2. Connect GitHub and choose the repository `Shimu-I/shimu-atlas`.
3. Choose the branch (`setup/init` now).
4. Render reads `render.yaml` and asks for `ATLAS_DATABASE_URL`. Paste the Supabase session-pooler string. Click **Apply**.
5. Wait for the first build (several minutes). Status becomes **Live**.

### 3. Create your account
1. In Render, open the service, **Environment**, `ATLAS_SETUP_TOKEN`, **reveal**. Copy it.
2. Open the service address (`https://shimu-atlas-….onrender.com`).
3. Choose a username and a password (10+ characters), paste the setup key. **Create account.**
4. Save the password in a password manager. There is no email reset.

### 4. Install on the phone and laptop
* Open the address on the phone, sign in, then browser menu, **Add to Home Screen** or **Install**.
* In the app, **Add books** on each device with that device's own PDFs.

## Limits, honestly

* **Free web services sleep** when idle and take about a minute to wake. 
  The local-first work (in progress) is what hides this.
* The free instance has 0.1 CPU and 512 MB of memory, plenty for one person.
* A free Render instance has no permanent disk. That is why PDFs stay on devices and covers go in the database.
* Supabase free has 500 MB of database and **pauses a project after about a week with almost no activity**. Opening the app
  a few times a week prevents it, and a paused project can be resumed from the dashboard for up to a year. A pause
  does not delete data. Run `scripts/backup.sh` on the laptop sometimes.

## Not yet

* Local-first sync in the browser (steps 3 to 7 of `LOCAL_FIRST_DESIGN.md`).

## Running the same image on your laptop (optional)

```
docker compose --profile app up --build     # then open http://127.0.0.1:8000
```
