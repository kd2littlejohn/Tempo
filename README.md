# Tempo 2.0

**Get things done. Love on yourself.** A daily planner home-screen app: morning-hour routine timer, My five, an automatic timeline, reschedule, check-in, month and week planning, meals and groceries, 75 Hard, and a private cycle log.

Tempo 2 keeps every Tempo 1 feature and look, and adds Google sign-in, sync across phone, tablet and computer, a tablet/desktop layout, and live read-only Google Calendar and Square. It is fully independent of AXIS: its own repo, Apps Script, Sheet, Drive folder and sign-in client.

## How it fits together

| Part | Where | Owner |
|---|---|---|
| App (this repo) | GitHub Pages: `https://kd2littlejohn.github.io/tempo/` | Kevin's GitHub |
| Backend | Google Apps Script web app (`apps-script/Code.gs`) | Shan's Google account |
| Database | Google Sheet "Tempo Data (do not share)" | Shan |
| Files | Drive folder "Tempo Data" (photos, daily backups) | Shan |
| Sign-in | Google Cloud project "Tempo" (client ID) | Shan |

- **Works without an account:** entries stay on the device (same as Tempo 1).
- **Signed in:** every change is saved on the device first, then synced. Offline changes sync when the connection returns. If two devices edit the same day, the most recent edit wins and the other copy is kept in the sheet's Conflicts tab.
- **Cycle log:** device-only, never synced.

## Files

```
index.html, main.js, config.js        app entry and optional built-in connection values
core/        storage & sync, API, Google sign-in, calendars, scheduler, state
modules/     one file per screen: today, day, checkin, plan, more, profile, dialogs
styles/      design system (colors, type, spacing, layouts)
sw.js, manifest.webmanifest, icons/   home-screen app
apps-script/ backend: Code.gs and appsscript.json (pasted into Shan's Apps Script)
tests/       backend tests (Node) and browser tests (Playwright)
```

Adding a feature: make a new file in `modules/` that exports a view and its `actions`/`forms`, add it to `core/app.js`, and list it in `sw.js`.

## Deploying the app (GitHub Pages)

1. Create a new **public** repository named **`tempo`** on GitHub (free Pages sites must be public; no secrets are in this code).
2. Upload everything in this folder to it (keep the folder structure, including the empty `.nojekyll` file).
3. Repo **Settings › Pages** → Source: **Deploy from a branch** → Branch **main**, folder **/ (root)** → Save. After a minute the app is at `https://kd2littlejohn.github.io/tempo/`.
4. Optional but easiest: once Shan has finished `SETUP-GOOGLE.md`, put the `/exec` URL and client ID into `config.js` so every device is connected automatically.
5. **Updating later:** change the files, and bump `VERSION` in `sw.js` (e.g. `tempo2-v2`) so phones pick up the update.

Then follow **SETUP-GOOGLE.md** (Shan's part) and **MIGRATION.md** (moving entries from Tempo 1).

## Tests

```
node --test tests/backend.test.js        # 17 backend tests against the real Code.gs
node tests/server.js &                    # local stand-in backend for browser tests
python3 -m http.server 8000 &             # serve the app
python3 tests/e2e.py /tmp/shots           # 65 end-to-end checks (needs Tempo 1 on :8001)
```
