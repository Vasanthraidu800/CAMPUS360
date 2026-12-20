# Accessibility evidence (R5) — 2026-12-20

## Lighthouse attempt (genuine, failed in sandbox)
Built frontend (`npm run build` success), served `vite preview` on :4173,
ran `npx lighthouse http://localhost:4173 --only-categories=accessibility
--form-factor=mobile --screen-emulation.width=360`.
Result: `CHROME_PATH must be set` — no Chrome/Chromium in this sandbox.
**No Lighthouse score is claimed.** Reproduce on a laptop with Chrome:
`cd frontend && npm run build && npx vite preview --port 4173`, then
`npx lighthouse http://localhost:4173 --only-categories=accessibility --form-factor=mobile --screen-emulation.width=360 --screen-emulation.height=740 --view`
and screenshot the result before MC-4.

## axe-core check (alternative, limited)
axe-core WCAG2A/AA against the built `dist/index.html` shell in jsdom:
**0 violations, 5 passes, 0 incomplete.** React does not render under
jsdom, so this covers the shell only — it is NOT a Lighthouse score.

## Fixes in this polish pass
- `document.documentElement.lang` now follows EN/TE/HI selection.
- Missing `navigation.campusOverviewAria/Desc` keys added (635 keys × 3).
- Toast no longer overflows at 360px (`inset-x-4 bottom-20` on mobile).
- Input placeholder contrast #94A3B8 (2.56:1) → #64748B; error text linked
  via `aria-describedby`.
- Existing: skip link, focus-visible outline, reduced-motion, labelled
  inputs, aria-labels on icon buttons, onboarding 5 steps replayable,
  TTS en/te/hi-IN, sidebar→bottom-nav at mobile, tables card fallback.
- Known remaining: some certificate/navigation strings still English-only;
  dialogs lack full focus trap. Backend content language is not translated.
