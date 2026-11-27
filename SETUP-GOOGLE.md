# Tempo 2 — Google setup (done in Shan's Google account)

Everything in this guide is created **while signed in to Shan's Google account**, so Shan owns Tempo's backend, data and sign-in. Nothing is shared with AXIS. It takes about 30–40 minutes, once.

You'll collect these values along the way:

| Value | Where it comes from | Secret? |
|---|---|---|
| Google client ID | Step 2 | No (goes in the app) |
| Google client secret | Step 2 | **Yes** (Apps Script only) |
| Apps Script web app URL (ends in `/exec`) | Step 5 | No (goes in the app) |
| Square application ID and secret | Step 8 (optional) | Secret is **yes** |

Secrets only ever go into **Apps Script › Project Settings › Script Properties**. Never put them in GitHub.

---

## 1. Create the Google Cloud project

1. Go to **console.cloud.google.com** (signed in as Shan).
2. Project menu at the top → **New project** → name it **Tempo** → Create. Make sure **Tempo** is selected afterwards.
3. Search for **Google Calendar API** → **Enable**.

## 2. Sign-in screen and client

1. Search for **Google Auth Platform** (older screens call it **OAuth consent screen**) → **Get started**.
   - App name: **Tempo** · User support email: Shan's email.
   - Audience: **External**.
   - Contact email: Shan's email → Create.
2. **Data access** (or **Scopes**) → **Add or remove scopes** → add `.../auth/calendar.events.readonly` → Save.
3. **Audience** → **Publish app** (moves it to "In production").
   - Why: in "Testing" mode Google ends Calendar connections every 7 days.
   - Because Tempo isn't reviewed by Google, the first time each person connects Google Calendar Google shows **"Google hasn't verified this app."** They tap **Advanced → Go to Tempo** once. Plain sign-in shows no warning. This is normal for a private app with a few users.
4. **Clients** → **Create client** → type **Web application** → name **Tempo web**.
   - **Authorized JavaScript origins:** `https://kd2littlejohn.github.io`
   - **Authorized redirect URIs:** leave for now (you'll add the web app URL in step 5).
   - Create, then copy the **Client ID** and **Client secret**.

## 3. Create the Apps Script project

1. Go to **script.google.com** → **New project**. Rename it **Tempo backend**.
2. Delete everything in `Code.gs` and paste in the whole of `apps-script/Code.gs` from the Tempo repo.
3. **Project Settings** (gear) → tick **Show "appsscript.json" manifest file in editor**. Back in the editor, open `appsscript.json` and replace it with `apps-script/appsscript.json` from the repo.
4. **Project Settings › Google Cloud Platform (GCP) Project** → **Change project** → enter the **project number** of the Tempo Cloud project (shown on the Cloud console dashboard) → Set project. This makes the backend use Tempo's own sign-in screen.

## 4. Script Properties

**Project Settings › Script Properties › Add script property**, one per row:

| Property | Value |
|---|---|
| `CLIENT_ID` | the client ID from step 2 |
| `CLIENT_SECRET` | the client secret from step 2 |
| `OWNER_EMAIL` | Shan's Google email |
| `APP_URL` | `https://kd2littlejohn.github.io/tempo/` (exact, with the slash at the end) |

Then in the editor, pick **setup** in the function list and click **Run**. Approve the permissions (it's Shan's own script asking Shan). The log shows links to the new **Tempo Data** folder and the **Tempo Data (do not share)** sheet in Shan's Drive. **Don't share that sheet or folder with anyone.**

## 5. Deploy the web app

1. **Deploy → New deployment** → gear → **Web app**.
   - Description: `Tempo 2.0`
   - Execute as: **Me (Shan)**
   - Who has access: **Anyone**
2. Deploy → copy the **Web app URL** (ends in `/exec`).
3. Add one more Script Property: `WEB_APP_URL` = that URL.
4. Back in **Google Cloud › Clients › Tempo web** → **Authorized redirect URIs** → add the same `/exec` URL → Save.
   - Needed for Google Calendar connections and for signing in on iPhone/iPad home-screen apps.

"Anyone" only means the web address can be reached. Every request is checked by the backend: Google sign-in is verified, the account must be on Tempo's list, and each person can only ever touch her own entries.

## 6. Connect the app (pick one)

- **Built in (recommended):** send Kevin the client ID and the `/exec` URL. He puts them in `config.js` in the repo, and every device is connected automatically.
- **Per device (like AXIS):** on each device, open Tempo → More › Account & sync → paste both values → **Connect this device**. After that, **Copy setup link** makes a link that connects any other device in one tap.

## 7. Add Tashana

Shan signs in to Tempo first (she's the owner automatically), then More › **People who can use Tempo** → add Tashana's Google email → send her the setup link (or just the app address, if the values are built in).

## 8. Square (optional, Shan only)

1. **developer.squareup.com** → sign in with Shan's Square account → **Create an application** named **Tempo**.
2. In the app → **OAuth** (Production) → **Redirect URL** = the `/exec` URL from step 5 → Save.
3. Copy the **Application ID** and **Application secret** (Production) into Script Properties: `SQ_APP_ID`, `SQ_APP_SECRET`.
4. Add `SQUARE_VERSION` = the API version shown at the top of the app's page in Square's dashboard (a date like `2025-01-23`).
5. In Tempo: My day › Calendars › **Connect Square**.

Tempo asks Square only for permission to read appointments, and only passes back times and status, never customer names or notes.

## Updating the backend later

Paste the new `Code.gs`, then **Deploy → Manage deployments → ✏️ → Version: New version → Deploy**. The `/exec` URL stays the same.

## Emergencies

- **Lost phone:** that person opens Tempo elsewhere → More › Account & sync › **Signed-in devices** → Sign out next to the lost device. Or Shan runs **signEveryoneOut** in the Apps Script editor.
- **Remove someone:** More › People › Remove. They're signed out everywhere at once.
- **Server backups:** a copy of everyone's synced entries is saved daily to **Tempo Data › Backups** (the last 14 days per person). Each file is a normal Tempo backup and can be imported in the app. **Back up everyone to Drive now** on the People card makes one immediately.
- **Overwritten edit:** if two devices changed the same day at once, the older copy is kept in the **Conflicts** tab of the sheet.

## Privacy facts

- The sheet and Drive folder live in Shan's Google account, so Shan could open them directly in Google Drive. Inside Tempo, nobody can see anyone else's entries.
- The cycle log never leaves the device. The server refuses it even if asked.
- Google Calendar and Square access is read-only. Each person connects her own Google Calendar and can disconnect any time (a Calendar connection can also be removed at myaccount.google.com › Security › Third-party connections).
