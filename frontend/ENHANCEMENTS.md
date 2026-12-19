# Campus360 Frontend — Figma-Reference UI Enhancement

Visual enhancement only. All routes, API wiring, roles, i18n (EN/TE/HI, 524 keys each),
TTS, onboarding and functionality from `campus360-score-40` are preserved.

## Check it in Antigravity (Windows)
1. Extract the ZIP, open the `frontend` folder in Antigravity.
2. Terminal: `npm install`
3. Copy `.env.example` to `.env` (default `VITE_API_URL=http://localhost:8000`).
4. Start the backend separately (repo root `.\start.ps1`, or backend on port 8000).
5. `npm run dev` → open http://localhost:5173
6. Login with a demo role card (student / faculty / management / admin) — clicking a
   role card fills the demo credentials, then press Sign in.
Verify: `npm test` (5 tests) and `npm run build` (TypeScript + production build).

## What changed (Figma tokens/patterns)
- Tokens: canvas `#F7F7FC`, ink `#202344`, primary indigo `#5146E5`, Inter (bundled
  via @fontsource, works offline), white cards 18px radius, 1px pale-lavender border
  `#E4E2F5`, minimal shadow. Pastel pills: mint success, amber warning, pink danger,
  blue info, lavender active.
- App shell: white 230px sidebar, purple rounded-square logo, lavender active-nav pill,
  bottom user profile with avatar initials + role; topbar with notification dot;
  white mobile bottom nav; content padding up to 36px on desktop.
- Dashboards: role pastel-gradient hero (student lavender, faculty mint/teal,
  management blue), KPI cards with pastel icon tiles + big numbers, student 2:1 grid.
- Assistant: lavender user bubble, source-citation chips, suggestion pills,
  rounded composer with circular indigo send button.
- Navigation: indigo filter chips, lavender floor tabs, indigo route on SVG floor plan.
- Login: split-screen — form left, pastel role cards right (stacks on mobile).
- Filter chips/tabs across pages: indigo active state. Focus rings indigo.
- 360px: no fixed widths >360px, no horizontal-scroll masking; reduced-motion kept.

No fake data and no fictional names were introduced — all content is the existing
Campus360 data and roles.
