# Using Shimu Atlas on your phone

Your library stays on your laptop. Your phone reaches it through **Tailscale**, a private network between your own devices. Nothing is put on the public internet.

```
Phone (Tailscale app) ──private, encrypted──▶ Laptop: tailscale serve (HTTPS) ──▶ Atlas on 127.0.0.1:8000
```

**Limit:** the laptop must be on, awake and connected for the phone to reach it. If it sleeps, the app on the phone shows "Cannot reach your Atlas server" with a Try again button.

## One-time setup

### 1. Start Atlas on the laptop
Follow *Setup (Ubuntu)* in the README once, then:

```bash
scripts/start.sh            # builds the app if needed, runs migrations, starts Atlas
```
It listens on `127.0.0.1:8000` only, so nothing else on your network can reach it directly.

### 2. Install Tailscale on the laptop and the phone
- Laptop: `curl -fsSL https://tailscale.com/install.sh | sh`, then `sudo tailscale up`.
- Phone: install the Tailscale app (App Store or Google Play) and sign in with **the same account**.
- In the Tailscale admin console, make sure **MagicDNS** and **HTTPS certificates** are enabled for your tailnet (the Tailscale docs have "Set up MagicDNS" and "Set up HTTPS certificates" pages). HTTPS is required so the phone can install the app and keep your login secure.

### 3. Share Atlas over HTTPS inside your tailnet
On the laptop:

```bash
tailscale serve --bg --https=443 localhost:8000
tailscale serve status        # shows your address, like https://<laptop-name>.<tailnet>.ts.net/
```
`--bg` keeps it running after reboots. If your Tailscale version uses different flags, `tailscale serve --help` lists them (checked against Tailscale's reference page, not on your machine).

> **Never run `tailscale funnel` for this app.** Serve stays inside your private tailnet; Funnel publishes to the whole internet.

### 4. Tell Atlas it is on HTTPS
Only if you turned the optional password on: set `ATLAS_COOKIE_SECURE=true` in `.env` and restart Atlas. With no password (the default) you can skip this step.

> **No login means anyone on your Tailscale network can open Atlas.** That is only your own signed-in devices unless you share your tailnet. Never use `tailscale funnel`.

### 5. Open it on the phone
Open the address from step 3 in the phone's browser (there is no login screen; Tailscale is what keeps it private).

### 6. Install it like an app
- **Android (Chrome):** menu (⋮) → **Install app**. Or open *Settings → Use on your phone* in Atlas and tap **Install Shimu Atlas**.
- **iPhone (Safari only):** Share → **Add to Home Screen**.

## Start automatically (optional)
`scripts/shimu-atlas.service` is a ready-made systemd user service; install steps are at the top of that file. Also check your laptop's power settings so it does not sleep while plugged in (Settings → Power).

## What is and is not stored on the phone
- The app's own files (so it opens instantly) are cached.
- **Your books, covers, PDFs, notes and login session are never cached by the app.** Every request for them goes to your laptop and needs your login. This is checked by an automated test.
- Offline, you get the app shell and a clear message. Reading without the laptop is not supported yet.

## Troubleshooting

| Symptom | What to check |
|---------|---------------|
| "Cannot reach your Atlas server" | Laptop on and awake? Tailscale connected on both devices? Is `scripts/start.sh` running? Then tap Try again |
| No Install option on Android | Must be the HTTPS address, not an IP. Settings → Use on your phone says whether the connection is secure |
| iPhone has no Install button | Normal. Use Share → Add to Home Screen in Safari |
| Asked to sign in | Only if `ATLAS_AUTH_REQUIRED=true` is set. With it on, `ATLAS_COOKIE_SECURE=true` only works over the https:// address |
| Certificate or HTTPS error | Enable HTTPS certificates in the Tailscale admin console, then rerun the `tailscale serve` command |
| Page looks old after an update | Fully close and reopen the app; it updates itself on the next online visit |

## What has been verified
Automated tests and an emulated Pixel 7 and iPhone 14 (phone sizes, touch, installability check, offline behaviour, no Content-Security-Policy violations). **Not yet tried on a real phone with real Tailscale**, so please tell me what you see.
