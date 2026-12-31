# Map redesign — 3 to 8 players
Updated 15 October 2026. Implemented locally; no public deployment.

## Size recommendations

| Players | Preset | Land hexes | Ocean harbors |
|---:|---|---:|---:|
| 3 | Cove | 19 | 9 |
| 4 | Island | 24 | 10 |
| 5 | Province | 30 | 11 |
| 6 | Realm | 37 | 13 |
| 7 | Dominion | 44 | 15 |
| 8 | Grand | 52 | 17 |

These are house-rule recommendations, not official CATAN formats. The official base game uses 19 land hexes for 3–4 players; the extension totals 30 for 5–6. Our larger intermediate and upper sizes deliberately provide more inland founding and expansion choices under the standard rule that BOTH free settlements must touch three land tiles. The owner can switch that off with Coastal starts. 7–8-player presets are custom.

Changing player count updates the recommendation while the previous recommended size remains selected. A manually chosen different size is preserved. Hosts can always choose another size and use the explicit recommendation button. Only configurations that cannot complete legal founding are blocked.

Two-player rooms remain supported using Cove as the smallest recommendation, but this pass targets 3–8.

## Six distinct connected layouts

- **Mainland:** compact interior with multiple alternative routes.
- **Lagoon:** three central water cells on smaller maps, seven on larger ones; expansion follows a ring. No harbors on the enclosed lake.
- **Crescent Bay:** a deep bay open to the outer ocean, with broad land wrapping around it.
- **Twin Shores:** two broad regions joined by land; all tiles remain reachable by roads.
- **Three Capes:** three branching peninsulas around a common center.
- **Desert Frontier:** an elongated continent with a connected desert belt and fertile regions on either side. Desert hexes still support roads; there are no new bridge or ship rules.

Every map is edge-connected and has no dangling single-neighbor terrain tips. Both terrain and number placements vary by room seed. The lobby/create form includes actual silhouette thumbnails with their names; the practice menu exposes all six layouts and sizes.

[Rendered geometry atlas](map-atlas.png): six Grand layouts. This is a generated map atlas, not a screenshot of the live interface.

## Balancing method

The default Balanced style searches deterministic candidates, using the familiar resource proportions and dice-number frequency mix as the starting point. It enforces:

- no adjacent 6/8 hexes;
- no inland three-hex starting junction above 12 probability pips;
- at least two spare mutually nonadjacent viable inland starting locations beyond the recommended players' two settlements each;
- viable means 6–12 production pips and at least two producing resource types;
- average production per tile differs by no more than 1.25 pips between resource types;
- every resource appears in both left/right halves;
- penalties for same-resource neighbors, weak inland intersections, and homogeneous three-resource junctions.

These checks reduce pathological maps; they do not prove equal outcomes for every starting seat or guarantee subjective fun. Snake order, trading, player choices, and dice still matter. The capacity calculation is a maximum independent-set calculation on the bipartite hex-corner graph, not just a raw corner count.

Spiral and Wild remain opt-in alternatives and are clearly marked as relaxed/unchecked balance. They preserve topology and resource counts but do not promise Balanced-style constraints.

Ocean harbors are chosen from flood-fill-verified outer-water edges, spatially separated, with distinct access endpoints and all five specialist resources represented. The viewBox retains harbor padding.

## Economy scaling

At game start, supply uses actual seated players, not a room's maximum or the selected map size:

| Players | Cards per resource | Progress deck |
|---|---:|---:|
| 2–4 | 19 | 25 |
| 5–6 | 24 | 34 |
| 7–8 | 29 | 43 |

The 5–6-player extension adds five cards of each resource and nine development cards. The 7–8 supply is a transparent custom extrapolation of that increment. It is not an official rule. Existing individual piece limits and the discard threshold remain unchanged.

The official newer 5–6 extension also has paired-player turns. That is a separate rules-system change and was not silently introduced here. Our existing sequential turns remain, so large-group pacing still warrants human playtesting.

## References and adaptations

- [Official base rules](https://www.catan.com/sites/default/files/2021-06/catan_base_rules_2020_200707.pdf): 19 land tiles, 18 producing hexes, familiar resource mix.
- [Official 5–6-player extension](https://www.catan.com/sites/default/files/2021-08/catan_5-6_basegame_rules.pdf): 11 additional terrain tiles, extra resource/progress cards.
- [2025 extension rules](https://www.catan.com/sites/default/files/2025-03/CN3082%20CATAN%20%E2%80%93%205-6%20Rulebook%202025%20reduced.pdf): larger-group rules, including paired players; not misrepresented as a map-only change.
- [Official Seafarers scenarios](https://www.catan.com/sites/default/files/2021-06/catan-seafarers_2021_rule_book_201201.pdf): Through the Desert inspired the connected fertile-region/desert-belt interpretation. New Shores/Four Islands informed the topology review, but their separate islands require ships and were not copied into a road-only engine.
- [Traders & Barbarians](https://www.catan.com/sites/default/files/2021-06/catan-t_b_2020_rule_book_200820.pdf): river crossings have real bridge rules; no decorative river barrier was added without supporting those rules.

This reuses the game's existing hex geometry, resource SVGs, colors, harbor rules, and inland-capacity algorithm. No competitor artwork or map image was copied. The new thumbnails are rendered directly from the same generated coordinates.

## Verification

- 864 Balanced maps: 24 seeds × 6 sizes × 6 shapes.
- 72 Spiral/Wild topology smoke checks.
- 36 complete recommended founding rounds; 396 legal free placements.
- Tests for connectivity, widened shore tips, red-token separation, resource yield limits, viable-start capacity, ocean-only harbors, unique harbor endpoints, resource coverage, coordinate bounds, aspect ratio, deterministic seeds, and cache isolation.
- Six complete simulated matches: 3, 4, 5, 6, 7, and 8 players. The recorded run took 599 total turns and maintained resource conservation and unique occupancy through victory.
- Live eight-player room: seven simultaneous joins, 52 tiles, 17 harbors, 29 cards/resource, 43 progress cards, all 32 founding actions, and identical board/public state for all eight clients.
- Existing four-player HTTP tests still pass, including trades/counteroffers, request replay, privacy, and owner succession.
- Strict TypeScript and production build passed.
- Local landing and practice routes returned HTTP 200.
- Rendered map atlas inspected visually. Interactive browser automation still fails to initialize, so live picker/touch/hover and responsive interaction QA remain unverified.

Run `npm test` for all seven offline suites, `npm run test:live` for the existing live room suite, and `node --experimental-strip-types tests/map-api.test.ts` for the new eight-player flow. `node --experimental-strip-types scripts/render-map-atlas.mjs grand` regenerates the atlas.

## Compatibility

Running rooms retain their stored terrain, tokens, buildings, roads, and ports. Only new games and practice resets use the new generator. Old size/shape IDs remain accepted; new IDs are shared by client and server. No saved game is regenerated in place.

The earlier review notes about a 7-tile practice-only Cove are superseded by this redesign.
