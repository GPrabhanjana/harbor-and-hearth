# Responsive UI and independent adversarial review — 2026-10-15

## Delivered

- Portrait uses a bottom build bar, compact resource hand, and full-width board. Short landscape uses a left build rail and right resource hand to preserve board space.
- Trade and players/chat use focused mobile dialogs. Counteroffers close the social dialog before opening trade; closing dialogs returns keyboard focus to a useful control.
- Touch controls are at least 44 CSS pixels in the tested active-control inventory. Inputs use 16px text to avoid automatic iOS input zoom.
- Board supports anchored pinch zoom, drag pan, zoom buttons, and Fit. Touch placement highlights a candidate and requires confirmation; dragging or cancelled gestures cannot place a piece.
- Road targets use solid invisible hit areas, independent of decorative dashed strokes. Nearest legal target selection uses screen-space distance.
- Visual-viewport sizing accommodates browser chrome and keyboard compression; safe-area padding is included. Chat keeps its composer visible when typing.
- Discard confirmation remains visible while its card-selection region scrolls on very short landscape screens. Existing restrained animation timings and OS reduced-motion support remain intact.
- Landing, room creation, lobby, guide, and long player names have narrow-screen handling. Rotation preserves trade drafts.

## Independent review

A separate model instance, `/root/independent_ui_review`, performed read-only adversarial code and screenshot review. It also independently redid the previous UI-cleanup review rather than relying on the implementation author's conclusions.

Its findings drove fixes to modal/focus transitions, undersized quantity controls, tablet breakpoints, pinch anchoring and pointer capture, safe-area spacing, keyboard compression, road hit gaps, and short-landscape discard confirmation. Final independent review reported no remaining P1/P2 defect in the reviewed implementation and captures. This is a bounded review, not a guarantee of no bugs.

## Verification

- `scripts/mobile-interactions.mjs`: 64 browser checks across 320×568, 390×844, 430×932, 568×320, 667×375, 844×390, 932×430, 768×1024, 1024×768, and 1440×900. No failures or undersized enabled controls reported.
- `scripts/mobile-gestures.mjs`: actual multi-step CDP touch pinch/drag, pointer cancellation, tap/confirm, modal focus return, counteroffer focus transfer, and chat at 250px visible height passed. All three preview-player discards and the subsequent raider placement completed. Grand's 52-tile board was captured unobscured in portrait and landscape.
- All nine game regression suites passed, including responsive camera geometry, 600 UI/server trade-validation comparisons, transport/replay checks, and six complete 3–8-player simulations totaling 619 turns.
- Type checking and production build passed. Build reports its existing informational route-classification limitation and plugin-timing warnings.
- `git diff --check` passed (only existing LF/CRLF conversion notices).

Screenshots and the matrix report are in `docs/mobile-review/verified/`. Current successful evidence is described by `results.json`; earlier `*-failure.png` captures are historical debugging artifacts, not current failures.

## Limits

Browser verification used isolated installed Chrome with mobile/touch emulation, not physical iPhone/Safari or Android devices. Keyboard behavior was tested by reducing visible viewport height; real software keyboards and physical notches remain unverified. Grand's fit view is an overview, with zoom available for placement. Extremely short landscape discard views intentionally scroll the card-selection area while keeping confirmation fixed.

The local server remains at http://127.0.0.1:4175/ and no public deployment was performed. Browser verification described here supersedes the unavailable-browser limitation recorded in the earlier UI-cleanup report.
