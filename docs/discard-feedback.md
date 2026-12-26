# Discard and card-feedback checks

- Standard CATAN seven rule: more than seven resource cards means discarding half, rounded down. Seven is not a permanent maximum hand size; progress cards do not count, and a knight does not trigger discards. Reference: https://www.catan.com/faq/basegame and https://www.catan.com/sites/default/files/2024-01/Almanac%20CATAN-3D.pdf
- A mandatory, keyboard-contained picker shows held counts, selected counts, and exact progress. Unavailable cards and excess selections are disabled; the server independently validates every amount. Confirmation animates selected stacks returning to the supply. Reduced-motion mode keeps counts and confirmation without travel effects.
- The raider, building, and trading wait for every required discard. Non-active players can discard. Players who leave or are marked disconnected (90-second heartbeat timeout) discard randomly so they cannot indefinitely block the table.
- Private per-action events retain card gains/losses between polls, including harvest, purchases, trades, theft, and progress-card use. Only the affected player receives resource identities. Old events are not replayed when joining/reloading or switching practice seats.
- Harbors are on actual coastal edges, never share access vertices, and point away from their adjacent land tile. Hover/focus emphasizes both linked corners; an owned harbor has a green badge. This works on all three sizes and shapes.
- Practice: menu → Try a seven. The preview advances through each affected seat after its discard animation, then returns to the active player's raider move.
- Checks: tests/game.test.ts and tests/discard.test.ts; TypeScript; localhost HTTP response. Desktop browser automation failed with a Windows sandbox setup error, so a live visual/interaction pass remains outstanding.

