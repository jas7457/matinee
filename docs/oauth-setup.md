# Sign-in setup (Google and Apple)

Matinee uses [Better Auth](https://www.better-auth.com) with **Google** and **Apple** sign-in only (no passwords, no allowlist: anyone with a Google or Apple account can sign in).

Until the keys below exist, the site works exactly as before for signed-out visitors: no "Sign in" button, `/sign-in` says it isn't set up. Each provider shows up on its own as soon as its env vars are set, and a **redeploy** has happened (Vercel env vars only apply to new deployments).

## 0. Env vars (Vercel → Project → Settings → Environment Variables, and `.env.local` for local dev)

| Variable | Needed for | Value |
|---|---|---|
| `BETTER_AUTH_SECRET` | everything | Long random string that signs session cookies. Generate: `openssl rand -base64 32`. **Must be set in Vercel too** (without it accounts stay off). Changing it signs everybody out. |
| `BETTER_AUTH_URL` | optional on Vercel | The site's public origin, no trailing slash: `https://matinee-topaz.vercel.app` (locally `http://localhost:3000`). On Vercel it falls back to the project's production domain, so you can leave it unset. **Set it if you add a custom domain**, or if you run the dev server on another port. Sign-in only works from this origin. |
| `GOOGLE_CLIENT_ID`, `GOOGLE_CLIENT_SECRET` | Google | From step 1. |
| `APPLE_CLIENT_ID` | Apple | The **Services ID** (step 2), e.g. `com.jas7457.matinee.web`. |
| `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` | Apple | From step 2. The app signs Apple's client secret itself from these, so there is nothing to renew. |
| `APPLE_CLIENT_SECRET` | Apple (alternative) | A pre-made client-secret JWT, used only if the three variables above are not set. **Expires after at most 6 months** and must then be replaced by hand: prefer the three variables. |

The sync job (GitHub Actions) needs none of these.

## 1. Google

1. Go to <https://console.cloud.google.com> and create a project (name: `Matinee`).
2. **APIs & Services → OAuth consent screen** (newer UI: *Google Auth Platform*). Click *Get started* / configure:
   - App name `Matinee`, user support email = yours.
   - Audience / user type: **External**.
   - Contact email = yours.
   - Scopes: only the defaults `openid`, `email`, `profile` (these need no Google review).
   - Then **Publish app** (Audience → *Publish app*, status "In production"). While it is in "Testing", only people you list as test users can sign in, which would lock everyone else out.
   - "Authorized domains" can stay empty (Google doesn't accept `vercel.app`; it is only needed for homepage/privacy-policy links).
3. **APIs & Services → Credentials → Create credentials → OAuth client ID**:
   - Application type: **Web application**, name `Matinee web`.
   - **Authorized JavaScript origins** (add both):
     - `https://matinee-topaz.vercel.app`
     - `http://localhost:3000`
   - **Authorized redirect URIs** (add both):
     - `https://matinee-topaz.vercel.app/api/auth/callback/google`
     - `http://localhost:3000/api/auth/callback/google`
   - Create. Copy the **Client ID** → `GOOGLE_CLIENT_ID` and the **Client secret** → `GOOGLE_CLIENT_SECRET`.
4. Add the three variables (with `BETTER_AUTH_SECRET`) to Vercel (Production, and Preview if you want it there) and redeploy.

A custom domain later: add its origin and `…/api/auth/callback/google` to the same client, and set `BETTER_AUTH_URL`.

## 2. Apple (needs the paid Apple Developer Program, US$99/year)

Apple does **not** allow `http://localhost` (or any non-HTTPS URL) as a return URL, so Sign in with Apple can only be tried on the deployed site (or a local HTTPS tunnel whose domain you also register below).

In <https://developer.apple.com/account> → **Certificates, Identifiers & Profiles**:

1. **App ID** (Identifiers → **+** → *App IDs* → *App*):
   - Description `Matinee`, Bundle ID **explicit**, reverse-DNS, e.g. `com.jas7457.matinee`.
   - Capabilities: tick **Sign In with Apple**. Continue → Register.
2. **Services ID** (Identifiers → **+** → *Services IDs*):
   - Description `Matinee Web`, Identifier e.g. `com.jas7457.matinee.web` (different from the App ID). Continue → Register.
   - Open it, tick **Sign In with Apple**, click **Configure**:
     - Primary App ID: the App ID from step 1.
     - Domains and Subdomains: `matinee-topaz.vercel.app` (no `https://`, no slash).
     - Return URLs: `https://matinee-topaz.vercel.app/api/auth/callback/apple`
     - Next → Done → Continue → Save.
   - This Services ID is your **`APPLE_CLIENT_ID`**.
3. **Key** (Keys → **+**):
   - Name `Matinee sign-in`, tick **Sign In with Apple**, Configure → choose the primary App ID → Save → Continue → Register.
   - **Download the `.p8` file now: Apple lets you download it only once.** Its contents go into `APPLE_PRIVATE_KEY`.
   - The 10-character **Key ID** shown on that page → `APPLE_KEY_ID`.
4. **Team ID**: 10 characters, top right of the developer portal, or Membership details → `APPLE_TEAM_ID`.
5. Set in Vercel: `APPLE_CLIENT_ID`, `APPLE_TEAM_ID`, `APPLE_KEY_ID`, `APPLE_PRIVATE_KEY` = the whole `.p8` file, including the `-----BEGIN PRIVATE KEY-----` / `-----END PRIVATE KEY-----` lines (Vercel's value box accepts multiple lines; in `.env.local` put it in double quotes with `\n` for line breaks). Redeploy.

### How the client secret works (and why nothing expires on you)

Apple does not use a fixed secret: the "client secret" is a JWT signed with the `.p8` key (`iss` = Team ID, `sub` = Services ID, `aud` = `https://appleid.apple.com`, ES256, `kid` = Key ID) and Apple rejects any that expires more than **6 months** out. Matinee (`src/lib/auth.ts`) signs a fresh JWT valid for 90 days from the key whenever the server needs one (cached in memory for a day), so there is **no renewal chore**. The key itself does not expire; only revoking it in the portal, or losing the `.p8`, would break sign-in (then create a new key and replace `APPLE_KEY_ID` / `APPLE_PRIVATE_KEY`).

If you instead paste a pre-made JWT into `APPLE_CLIENT_SECRET`, you must regenerate it at least every 6 months (set a calendar reminder), or Apple sign-in silently stops working.

### Apple quirks to know

- Apple sends the user's **name only the first time** they authorize, and only if they share it; otherwise the account is named "Movie fan" (editable in Settings).
- With "Hide My Email" the account's email is a `…@privaterelay.appleid.com` address. Matinee doesn't send email today. If email notifications are added later, register the sending domain/address under *Certificates, Identifiers & Profiles → Services → Sign in with Apple for Email Communication*, or Apple drops the mail.
- The same email from Google and Apple is treated as one person (accounts are linked); a relay address creates a separate account.
