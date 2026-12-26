# Single-step lobby review

- Name entry stays on the main menu. Create room opens the live lobby directly; there is no separate create/settings dialog.
- Eight seats are always available. Removed the player-count selector and Use island action. The server enforces the eight-seat capacity, including previously saved lobbies.
- Island settings remain manual. A small warning compares the chosen size with actual joined players; no warning appears while the host waits alone. Joining/leaving does not replace the chosen map.
- All settings and players share the lobby. Mobile seats use a compact two-column grid.
- Preserved the existing hard safety check for boards without enough legal inland starting positions.

## Discovered and repaired

Real-browser testing exposed a native fetch receiver error in RoomClient: invoking the stored native function as a client method throws Illegal invocation in Chrome. The default transport now wraps fetch as a plain call. This repairs disabled lobby settings and failed polling/actions. A receiver-sensitive transport regression was added.

Lobby selectors also now have explicit accessible names.

## Evidence

- Nine game regression suites passed, including the new capacity, map-warning, direct-create render, and native-fetch binding tests.
- Live API test passed concurrent eight-seat capacity enforcement (seven guests admitted, ninth player rejected), privacy, retries/revisions, four-player setup, trade, turn changes, ownership transfer, and reconnection.
- Isolated Chrome browser tests passed at 320×568, 390×844, 844×390, and 1440×900: direct creation, eight seats, live size warnings, unchanged manual selection across joins/reload, and host departure transferring ownership.
- Screenshots: docs/lobby-review/. These use Chrome touch emulation, not physical phone testing.
- Type check and production build passed. Local preview remains http://127.0.0.1:4175/; no public deployment.
