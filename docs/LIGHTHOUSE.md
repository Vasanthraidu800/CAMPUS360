# Accessibility / Lighthouse evidence (R5)

Requirement: 360px phone, no horizontal scrolling, Lighthouse/Accessibility score >=90 or no critical issues.

## What was fixed (2026-12-19)
- Removed `overflow-x: hidden` masking from `frontend/src/index.css` and `overflow-x-hidden` from AppShell.
- Root-cause safeguards instead: `box-sizing: border-box`, `img/svg/video/canvas { max-width:100% }`, `overflow-wrap: break-word`, tables capped at 100% (audit table already `overflow-x-auto` inside its card, hidden on mobile), flex children use `min-w-0` throughout, drawers/dropdowns capped `max-w-[80vw]/[90vw]`.
- Visible `:focus-visible` outline, `prefers-reduced-motion` support, meta description + theme-color, `lang="en"`, viewport meta, 41 aria-label/alt usages, no `<img>` without alt in app code, navy #0B1F3A on canvas #F8F7F4 (contrast >12:1).
- i18n parity EN/TE/HI is unit-tested (`frontend npm test`), TTS en/te/hi-IN, onboarding 5 steps replayable.

## Honest measurement status
Lighthouse could not run in the build sandbox (bundled Chromium refuses headless startup; downloading Chrome Headless Shell needed approval that timed out). An axe-core WCAG2A/AA run against the served shell found 0 violations / 5 passes, but React does not render under jsdom, so that is NOT a Lighthouse score and we do not claim one.

## Reproduce on any laptop with Chrome (2 minutes, do this before MC-4 and screenshot it)
```bash
cd frontend && npm run build && npx vite preview --port 4173
npx lighthouse http://localhost:4173 --only-categories=accessibility --form-factor=mobile --screen-emulation.width=360 --screen-emulation.height=740 --view
```
Or Chrome DevTools > Lighthouse > Mobile > Accessibility, device toolbar 360px, check no horizontal scrollbar on login + dashboard.
