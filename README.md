# CVMS12 Student Dashboard

Host this folder as a public GitHub Pages repo named **`student-dashboard`** under `cvms12`, so it lives at:

`https://cvms12.github.io/student-dashboard/`

Because all 5 existing apps share the exact same origin (`cvms12.github.io`), logging in once here automatically signs the student into every app via `localStorage` SSO.

## Included Files
- `index.html` — Student Hub + Teacher/Admin Console (`collabs.vms@gmail.com`)
- `sdk/platform-sdk.js` — Shared SSO, auto-sync, rewards & cross-app state SDK used by all 5 apps

## First-Time Configuration
1. Deploy `../backend` to Cloudflare Workers + D1.
2. Replace `DEFAULT_API_BASE` in `sdk/platform-sdk.js` with your live Worker URL (or set it from the Dashboard's **⚙ API** button).
3. Push this folder to `https://github.com/cvms12/student-dashboard` and enable **Settings → Pages → Deploy from branch (`main`)**.
