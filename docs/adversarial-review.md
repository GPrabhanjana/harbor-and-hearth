# Hearth & Harbor — adversarial review
Subsequent map redesign: see [map-design.md](map-design.md) for the current 19–52-tile presets, six layouts, and 3–8-player validation. The original Cove limitation below is historical and has been resolved.
Date: 15 October 2026. Scope: local game, authoritative rules, room persistence/protocol, client transport, shared game/practice interface, landing page.

## Result

Six automated regression suites, a live four-seat HTTP integration test, strict TypeScript checking, and the production build pass. Complete legal-action simulations reached victory on standard/classic, standard/lagoon, and grand/crescent maps with 2, 3, and 4 players. The latest run completed 175 turns with resource conservation and occupancy checks after every turn.

This is evidence of tested behavior, not a guarantee of zero bugs. Interactive browser QA is incomplete: the desktop browser automation process failed to initialize. No claim is made that hover, touch, resize, hydration, keyboard focus, or animation quality has been visually verified. No hosted deployment was performed.

## System-by-system findings and changes

| System | Failure or risk found | Resolution and coverage |
| --- | --- | --- |
| Mutation safety | An invalid late validation could partially spend cards or consume a progress card. | Actions run against a clone and commit only on success. Regression assertions compare the entire state after rejected moves. |
| Founding / placement | Coastal free settlements and configurations without enough inland starts must remain blocked. | Shared legality and capacity checks retained; 26 completed setup configurations, 19 unsupported configurations rejected, 240 free placements checked. Paid coastal settlements still unlock ports. |
| Board generation | Bounded random retries could leave adjacent 6/8 tokens in a balanced map. | Backtracking selects nonadjacent red-token positions; 360 seeds/size/shape combinations checked. |
| Production | A scarce supply could unfairly favor the first processed seat. | Aggregate demand first. When multiple players are entitled and supply is insufficient, nobody receives that resource. A sole recipient gets the remaining available supply. |
| Progress cards | New purchases could be played immediately; invalid choices consumed cards; the deck was predictable from the room code. | Same-turn purchases tracked, old copies remain playable, selection/supply validated before consumption, pre-roll play supported, hidden deck seeded independently of public room code. |
| Hidden information / scoring | Public progress count excluded hidden influence, and the local score omitted it; wins could occur out of turn. | Counts include hidden influence without exposing its identity; own score includes it. Awards require thresholds and preserve the incumbent on ties. Victory is evaluated for the active player. |
| Raider / discard | Multiple eligible theft victims had no explicit choice; friendly protection could disagree with hidden scores. | Victim chooser added. Protection uses visible points. Exact-count discard remains server checked, including out-of-turn discards and disconnect recovery. Timed discards get a fresh visible deadline. |
| Trading | Rejected/stale offers and counters could remain actionable; offers survived turn changes. | Withdraw action, rejection checks, inventory pruning, turn-end expiration, stale-counter disabling, active-party eligibility, and strict integer/known-resource input validation. |
| Room ownership | Concurrent joins lost updates; leaving could duplicate colors or strand ownership. | Compare-and-swap retries, unused color selection, owner reassignment, retained active-game seats, and saved-seat resumption. |
| Entry retries | Lost create/join responses could create duplicate rooms or seats on retry. | Persisted random entry keys make retries return the existing room/seat. Concurrent retry integration tests pass. |
| Move delivery | Double clicks or retrying a committed move could spend twice; a stale intent could be replayed against a changed board. | Per-seat single-flight mutation, request IDs, private bounded receipts, expected revisions, 409 with authoritative state, and identical-envelope recovery. Duplicate leave can be acknowledged after lobby seat removal. |
| Polling / reconnect | Failed polls were silent; late polls could rewind the board; old sessions could update a new room. | Monotonic revision merging, session identity checks, serial polling, request timeouts, visible reconnect controls, and stopped-session callback suppression. Mutations stay disabled while recovery is uncertain. |
| Turn clocks | Clock display did not enforce turn expiration; disconnected active seats could stall indefinitely. | Server heartbeat resolves expired turns and timed discards. Disconnected seats have a grace period; automatic actions preserve real connectivity status. Guide explains behavior. |
| Interface | Controls disagreed with progress-card timing; dialogs had bespoke focus handling; animations could queue for too long. | Context-aware progress/free-road controls, Radix modal primitives for game panels, descriptive raider targets, bounded recent-event feedback, preserved stationary card hitboxes, reduced-motion preference. |
| Landing | Entry needed to feel like a game, and reconnecting required knowing the URL. | Illustrated title menu, tactile Host/Join controls, Practice link, saved-table Resume, restrained cards/dice/pieces, and calm-motion toggle. Existing local art and icons reused. |

## Synchronization contract

The server is authoritative. Hands, buildings, trades, and feedback update from acknowledged server state, not optimistic guesses. Other clients normally see changes on the next poll (about 2.2 seconds plus network latency); this is not a WebSocket/instantaneous-broadcast implementation. Reconnect polling backs off. A pending move is retried with its original ID and revision; an unrelated stale move must be reviewed and submitted again.

A turn move counts as stale only if something it depends on changed after the revision the player was looking at: pieces, hands, the supply, the raider, or whose turn it is. Other players' check-ins, chat and trade offers do not count. Chat, discards, trade answers and lobby changes are accepted from any recent revision, because the rules re-check everything they rely on. A discard must still belong to the current seven. See `lib/room-protocol.ts`.

Receipts are private and bounded to 256. An older replay outside the receipt window still carries its old revision and is rejected rather than applied twice. Resource-event details are private to the affected seat. Bearer tokens are excluded from public state and sent in an authorization header, not in the normal polling URL.

Clocks are advanced on authenticated server heartbeats while a table is being observed; they are not a background scheduler when every browser is closed.

## Reference-to-decision mapping

- [Colonist trade redesign](https://blog.colonist.io/improving-the-colonist-trade-system/): users struggled to distinguish giving from getting and bank exchanges from player offers. Retained explicit Players/Harbor modes, paired give/get selectors, visible harbor rates, and independent counteroffer eligibility.
- [CATAN Universe developer update XIV](https://support.catanuniverse.com/hc/en-us/articles/7991123833116-Developer-Update-XIV): reconnect failures, flashing trade windows, and unresponsive controls informed transport recovery, stable controls, and restrained feedback.
- [Colonist entry guide](https://blog.colonist.io/colonist-101-how-to-play/): direct room and practice entry informed the title menu, without copying the game's artwork.
- [Community reconnect report](https://www.reddit.com/r/Colonist/comments/m37of9): anecdotal reports of returning to a game in the wrong role informed persistent seat identity.
- [Community trade feedback](https://www.reddit.com/r/Colonist/comments/15bujrb): anecdotal trade friction informed stable, explicit offer controls. Community reports are examples, not prevalence estimates.
- [WCAG animation-from-interactions guidance](https://www.w3.org/WAI/WCAG22/Understanding/animation-from-interactions.html): optional decorative motion, OS reduced-motion support, and a saved calm-motion control.
- [Official rules/FAQ](https://www.catan.com/faq/basegame) and [official almanac](https://www.catan.com/sites/default/files/2024-01/Almanac%20CATAN-3D.pdf): production shortages, development timing, and victory semantics. The user's inland-only founding rule remains an intentional house rule.
- [Kenney board-game icons](https://kenney.nl/assets/board-game-icons) and [Kenney UI pack](https://kenney.nl/assets/ui-pack) were considered as coherent CC0 resources. The existing bundled Kenney dice and license are reused; no additional pack or competitor artwork was copied. Existing code-native terrain, resource, settlement, and city SVGs remain consistent.
- Installed Radix dialog primitives are reused instead of extending a custom game-panel focus trap. The existing local island illustration is reused rather than generating new AI art.

## Repeatable checks

- `npm test`: six suites — engine basics, inland setup, discard/feedback/harbors, adversarial systems, transport races, full legal-action playthroughs.
- `npm run test:live`: requires the local server at port 4175. Creates small disposable local test rooms; does not contact the hosted site. Covers concurrent entry and retries, four-seat setup, trades/counters, duplicate actions, stale revisions, privacy, public-state convergence, leave, ownership, and rejoin.
- `npm run typecheck`.
- `npm run build`: passed. The framework emits its existing route-classification notice; it does not fail compilation.
- HTTP 200 verified for `/` and `/board-preview`.

## Remaining verification / rollout gates

1. Repeat real browser checks at desktop, tablet, and phone widths: create → join → start, every panel, card-edge hover, touch controls, keyboard focus return, board fit with trade open, discard animation, and reduced motion. Browser tooling failure prevented this.
2. Play a real multi-device session under latency/dropouts and in multiple browsers. Automated protocol tests do not replace this.
3. Have humans assess pacing, readability, animation feel, and fairness. Simulations demonstrate completion, not subjective fun.
4. Before public internet rollout, run a load test. Added on 26 December 2026: per-visitor limits on creating and joining rooms (`lib/limits.ts`), a pace limit per seat, deletion of rooms nobody has opened for 30 days, and owner removal of lobby seats. Cloudflare production protections are still not configured.
5. The requested unusually rare high-yield coast distribution remains unchanged. Normal balanced token counts and the inland-only founding house rule are preserved; changing edge yield would need a clearly defined distribution and fairness assessment.
6. Cove remains a practice map where the inland-only founding rule cannot fit two settlements per player. Unsupported combinations are explained and blocked rather than silently changing the chosen map.

Existing unrelated workspace edits were preserved. The report covers this review's changes plus explicitly rechecked prior behavior.
