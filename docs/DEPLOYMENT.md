# Deploying Shimu Atlas (Render + Neon, free)

The app runs as one Docker container on Render. Its database is your Neon project.
**PDF files never go to the server**: each device keeps its own copies.

```
 phone / laptop  ──https──►  Render (this Docker image)  ──►  Neon PostgreSQL (Singapore)
   PDFs stay here               login + sync + API              notes, progress, details, covers
```

## Safety built in

* `ATLAS_PUBLIC=true` makes the server **refuse to start** unless sign-in is on and a setup key of 16+
  characters is set. A forgotten setting cannot leave your library open.
* The owner account can only be created with the **setup key**, so a stranger who finds the address first
  cannot claim it. Wrong keys are rate limited. After the account exists, setup is closed for good.
* Cookies are `Secure` and `HttpOnly`. Every `/api` route needs the login, except the health check.
* The server refuses PDF uploads. Nothing private goes in Git: the database address and setup key live only
  in Render's settings.

## CI/CD

| Step | Who | What |
|---|---|---|
| Check | GitHub Actions (`ci.yml`) | 6 checks on every pull request and every push to the main branches, including building and starting the Docker image |
| Deploy | Render | `autoDeployTrigger: checksPass`: a commit is deployed **only after every check passed** |

No tokens or deploy keys are stored in GitHub. Render must track the same branch as CI (`setup/init` today).

## One-time setup (you do these, I cannot sign in to your accounts)

**Do this after the "covers in the database" change is merged** (see Not yet, below).

### 1. Get the Neon connection string (keep it private)
1. Neon console, your project `shimu-atlas`, branch `production`.
2. Click **Connect**. Pick database `neondb` and the owner role.
3. Turn **Connection pooling off** (we want the direct address).
4. Copy the string that starts with `postgresql://`. Treat it like a password. Do not paste it into chat, Git or screenshots.

### 2. Create the Render service from the blueprint
1. Render dashboard, **New**, **Blueprint**.
2. Connect GitHub and choose the repository `Shimu-I/shimu-atlas`.
3. Choose the branch (`setup/init` now).
4. Render reads `render.yaml` and asks for `ATLAS_DATABASE_URL`. Paste the Neon string. Click **Apply**.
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

* **Free web services sleep** when idle and take about a minute to wake. Neon also suspends when idle.
  The local-first work (in progress) is what hides this.
* The free instance has 0.1 CPU and 512 MB of memory, plenty for one person.
* A free Render instance has no permanent disk. That is why PDFs stay on devices and covers go in the database.
* Neon free has 1 GB of storage and a 6-hour restore window. Run `scripts/backup.sh` on the laptop sometimes.

## Not yet

* Covers are still saved on the server's disk. **Moving them into the database is the next change**, so they
  survive restarts. Until then do not deploy.
* Local-first sync in the browser (steps 3 to 7 of `LOCAL_FIRST_DESIGN.md`).

## Running the same image on your laptop (optional)

```
docker compose --profile app up --build     # then open http://127.0.0.1:8000
```
