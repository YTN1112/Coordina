# Coordina

Coordina is a group scheduling app: an organizer proposes a few days and a time window, everyone paints when they are free, and the overlap shows the best time to meet.

**Live demo:** https://coordina-livid.vercel.app (click **Try the demo**, no sign-up needed)

<!-- TODO: record a short GIF (create event → paint availability → heatmap → confirm), save it as docs/demo.gif, then add: ![Coordina demo](docs/demo.gif) -->

## What it does

Coordina works like when2meet:

1. **Create an event.** The organizer picks candidate days, a daily time window and a slot length (15, 30 or 60 minutes). The timezone comes from the browser.
2. **Paint your availability.** Each participant presses and drags over a grid to mark slots as **Optimal** (works best for me, green) or **Could work** (I can make it if needed, yellow). It works with a mouse or a touch screen.
3. **See the group heatmap.** Every slot is shaded by how many people can attend. Hovering or tapping a slot shows who is free, split by level.
4. **Best time highlighted.** Slots are ranked by how many people can attend, then by how many marked them Optimal. The top slots are highlighted.
5. **Organizer confirms.** The organizer confirms a slot. The event becomes *scheduled* and the confirmed time is shown to everyone.

Sign-in uses Microsoft accounts (Microsoft Entra ID).

## Tech stack

| Layer | Technology |
|---|---|
| Frontend | Angular 20 (standalone components), TypeScript, MSAL Angular (Microsoft sign-in) |
| Backend | Node.js, Express 5, TypeScript, Mongoose 8 |
| Database | MongoDB (MongoDB Atlas free tier in production) |
| Hosting | Vercel: Angular build on the CDN, Express API as one Vercel Function |
| Testing | Jest, Supertest (backend) |

## Architecture

```mermaid
flowchart LR
    User([Browser])

    subgraph Vercel["Vercel project (one URL)"]
        CDN["CDN: Angular build<br/>frontend/dist/frontend/browser<br/>SPA fallback to index.html"]
        Fn["Vercel Function: api/index.ts<br/>Express app (backend/app.ts)"]
    end

    Atlas[("MongoDB Atlas<br/>free cluster")]
    Entra["Microsoft Entra ID<br/>(sign-in)"]

    User -- "/, /event/:id, assets" --> CDN
    User -- "/api/*" --> Fn
    Fn -- "Mongoose (cached connection)" --> Atlas
    User -- "MSAL redirect login" --> Entra
```

- `vercel.json` rewrites `/api/*` (and `/test`) to the single function in `api/index.ts`, which re-exports the Express app from `backend/app.ts`. Every other path serves the Angular build, with a fallback to `index.html` so client-side routes such as `/event/123` work on reload.
- The frontend calls the API with the relative URL `/api`, so in production everything is same-origin (no CORS needed).
- `backend/server.ts` is only for local development: it connects to MongoDB and calls `app.listen`.
- The MongoDB connection is cached across requests handled by the same function instance (see `backend/configuration/db.ts`).

```
.
├── api/index.ts           # Vercel Function entry: re-exports the Express app
├── backend/               # Express + Mongoose API (own package.json)
│   ├── app.ts             # builds the Express app (no listen)
│   ├── server.ts          # local dev entry: connect DB + listen
│   └── configuration/db.ts
├── frontend/              # Angular app (own package.json)
├── docs/                  # design notes
├── package.json           # root helper scripts only (no dependencies)
├── tsconfig.json          # compiler options for api/ (Vercel compiles it)
└── vercel.json            # Vercel build + routing config
```

## Run it locally

### Prerequisites

- Node.js 24 (Node 20.19+ or 22.12+ also work)
- A MongoDB database: either a free MongoDB Atlas cluster (see [Set up MongoDB Atlas](#1-set-up-mongodb-atlas-free)) or MongoDB Community Server running locally (`mongodb://127.0.0.1:27017/coordina`)

### 1. Install dependencies

```bash
npm run install:all
# same as: npm install --prefix backend && npm install --prefix frontend
```

### 2. Configure the backend

```bash
cp backend/.env.example backend/.env
```

Edit `backend/.env`. The important values for local development:

| Variable | What to put |
|---|---|
| `MONGO_URI` | Your Atlas connection string, or `mongodb://127.0.0.1:27017/coordina` for a local MongoDB |
| `SESSION_SECRET` | Any long random string |
| `CORS_ORIGINS` | `http://localhost:4200` (the default, so it can be left out) |
| `PORT` | `5001` (the frontend's development config expects this port) |

Every variable is described in [`backend/.env.example`](backend/.env.example).

### 3. Start the backend and the frontend

In two terminals:

```bash
npm run dev:backend    # Express API on http://localhost:5001
npm run dev:frontend   # Angular dev server on http://localhost:4200
```

Open http://localhost:4200. In development the frontend calls `http://localhost:5001/api` (see `frontend/src/environments/environment.ts`).

### Tests

```bash
npm test               # backend Jest tests
```

## Deploying to Vercel

This section assumes you have never used Vercel or MongoDB Atlas. Everything below fits in the free tiers (Vercel Hobby plan, Atlas M0 free cluster). Plan for 20–30 minutes.

### 1. Set up MongoDB Atlas (free)

1. Go to https://www.mongodb.com/cloud/atlas/register and sign up (a Google account works).
2. When asked to deploy a cluster, choose the **Free** tier (M0). Pick a cloud provider and a region close to Vercel's default function region, Washington, D.C. (`iad1`), for example **AWS / N. Virginia (us-east-1)**. Name it anything, for example `coordina`, and create it.
3. **Create a database user.** Atlas usually prompts you right away; otherwise open **Security → Database Access → Add New Database User**.
   - Authentication method: **Password**.
   - Username: for example `coordina-app`. Click **Autogenerate Secure Password** and copy the password somewhere safe.
   - Role: **Read and write to any database**.
4. **Allow network access.** Open **Security → Network Access → Add IP Address → Allow Access from Anywhere**. This adds `0.0.0.0/0`.
   - Why: Vercel Functions do not have fixed IP addresses (static IPs are a paid add-on), so Atlas cannot be limited to "Vercel's IPs". The database is still protected by the username and the strong password from the previous step. Never commit that password.
5. **Get the connection string.** Open **Database → Clusters → Connect → Drivers**, choose **Node.js**, and copy the string. It looks like:

   ```
   mongodb+srv://coordina-app:<db_password>@coordina.abcde.mongodb.net/?retryWrites=true&w=majority&appName=coordina
   ```

   Replace `<db_password>` with the password from step 3. Add the database name `coordina` after the host, before the `?`:

   ```
   mongodb+srv://coordina-app:YOUR_PASSWORD@coordina.abcde.mongodb.net/coordina?retryWrites=true&w=majority&appName=coordina
   ```

   If the password contains special characters such as `@`, `:` or `/`, URL-encode them, or generate a password made only of letters and digits.

This full string is your `MONGO_URI`.

### 2. Put the code on GitHub

Vercel deploys from a Git repository. Make sure this repository (your fork) is on your GitHub account.

### 3. Import the project into Vercel

1. Go to https://vercel.com/signup and choose **Continue with GitHub**. Choose the **Hobby** (free) plan.
2. On the dashboard, click **Add New… → Project**, find this repository and click **Import**. If it is not listed, click **Adjust GitHub App Permissions** to give Vercel access to it.
3. On the **Configure Project** screen:
   - **Root Directory:** leave it as the repository root (`./`). Do not pick `frontend` or `backend`.
   - **Framework Preset:** leave it as **Other**. The repository's `vercel.json` already sets the install command, build command and output directory, so leave the **Build and Output Settings** alone.
   - **Environment Variables:** add these two:

     | Name | Value |
     |---|---|
     | `MONGO_URI` | the connection string from step 1 |
     | `SESSION_SECRET` | a long random string, for example the output of `openssl rand -hex 32` |

     Do **not** add `NODE_ENV`: the backend detects Vercel on its own (through the `VERCEL` system variable), and setting `NODE_ENV=production` would make the build skip the dev dependencies Angular needs. `CORS_ORIGINS` and `PORT` are not needed on Vercel.
4. Click **Deploy**. The first build takes a few minutes. When it finishes, Vercel shows your URL, for example `https://coordina-yourname.vercel.app`.

### 4. Check the deployment

- `https://<your-app>.vercel.app/test` should answer `It works!` (the Express function is running).
- `https://<your-app>.vercel.app/api/events` should answer JSON. A `503 {"error":"Database unavailable"}` means `MONGO_URI` is wrong or Atlas network access is not open. Check **Vercel → your project → Logs** for the exact error.
- `https://<your-app>.vercel.app/` should show the Angular app, and reloading a deep link such as `/upcoming-events` should still work.

### 5. Turn on Microsoft sign-in (optional)

**Try the demo** works without this step. To also let people sign in with a Microsoft account:

1. In the Azure portal open **Microsoft Entra ID → App registrations → New registration**.
   - **Supported account types:** *Accounts in any organizational directory and personal Microsoft accounts*, so anyone with a Microsoft account can sign in.
   - **Redirect URI:** platform **Single-page application (SPA)**, value `https://<your-app>.vercel.app` (no trailing slash).
   - After creating it, open **Authentication** and add a second SPA redirect URI, `http://localhost:4200`, for local development.
2. Copy the **Application (client) ID** from the app's Overview page. It is public, not a secret.
3. Put it in both files in `frontend/src/environments/` (`clientId`), set `authority` to `https://login.microsoftonline.com/common`, then commit and push.
4. In **Vercel → your project → Settings → Environment Variables** add `CLIENT_ID` (the same ID) and `AUTHORITY` (`https://login.microsoftonline.com/common`), then redeploy. The backend uses `CLIENT_ID` to check that each Microsoft ID token was issued for this app. Without it, `/api/auth/microsoft` answers 503.

To limit sign-in to one organization instead, choose *Accounts in this organizational directory only* and use `https://login.microsoftonline.com/<tenant-id>` as the authority in both places.

### 6. Updates

Every push to the production branch (usually `main`) redeploys automatically. Pushes to other branches create preview deployments with their own URL. To sign in on a preview URL, that URL also has to be registered as in step 5.

### Free-tier notes

- The first request after a period of inactivity can take a second or two longer (the function starts and connects to Atlas).
- The Atlas M0 cluster has 512 MB of storage, which is plenty for a demo.

## Team & my contributions

Coordina was built as a team project.

- **Team:** TODO: list team members (names and GitHub links) and the course or context.
- **My role:** TODO: one sentence on your role in the team.
- **What I built:** TODO: bullet points describing the features or parts of the code you personally wrote, with links to files or pull requests.
- **What I would do next:** TODO: optional, two or three improvements you would make.

## License

[MIT](LICENSE)
