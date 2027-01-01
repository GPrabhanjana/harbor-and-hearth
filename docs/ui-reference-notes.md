# Interface reference notes

Map selection and balance details are in [map-design.md](map-design.md).

Rule for interface changes: look up how established games do it first, then decide. This page records what was found and what it led to.

## Table layout

| Decision | Precedent |
| --- | --- |
| Hand bottom left, stacked by resource with a count badge | Colonist |
| Large square actions bottom right, turn button last | Colonist, CATAN Universe |
| One button rolls the dice, then ends the turn | Local simplification of the same bottom-right position |
| Turn banner directly above the actions, naming the next step | Colonist |
| Bank, opponents and your own seat in the right column, log above | Colonist |
| Portrait phone order: bank, players, board, turn banner, hand, actions | Colonist |
| Wood table, parchment cards, cream number tokens with red 6 and 8 | CATAN Universe, the physical game |
| Offers sit on the board's top right and never block play | Colonist ("Don't stop the game unless absolutely necessary") |
| Trade: receive above give, bank rate on each given card, separate Bank and Players buttons | Colonist |
| Unavailable buttons stay clickable and say what is missing | Local choice |

## Motion

Cards always travel from where they came from to where they go: tile to player, hand to bank, player to player, button to board. Flights last 320-560 ms and ease out. Tiles light up, and cards move, only after the dice settle. `lib/motion.ts` works out the moves from public information, so a stolen card stays face down to everyone not involved. Reduced-motion preferences replace flights with text.

The hand opens a place for a card only as the card sets off, and the other cards slide aside while it flies. (Reserving the place and then moving the card into it: https://forum.godotengine.org/t/animate-a-control-node-to-the-end-of-an-hboxcontainer/79457. Sliding the neighbours from their old places, the FLIP technique: https://www.joshwcomeau.com/react/animating-the-unanimatable/) A drawn progress card makes one trip: deck, turned over in front of its owner, hand. It is not in the hand, the count or the visible score until it lands.

## Cues, idle motion and loading

- An arrow in the turn banner points up when the next move is on the board and down when it is on a button. Legal spots beat three times, then hold still. Pointing at one previews the piece there. (Highlighting before the click: https://boardgamearena.com/bug?id=11776)
- Waves and boats idle slowly at small amplitude, in their own layer, and stop with reduced motion. If the eye is drawn to it, it is too much. (https://smashingmagazine.com/2025/10/ambient-animations-web-design-practical-applications-part2/)
- The loading screen reuses the game's own tiles and boat, and offers help only after four seconds. (https://www.gamedeveloper.com/design/the-importance-of-a-loading-screen, https://gamedeveloper.com/design/game-design-rules-loading-screens)
- A very small dolphin arcs out of one end of a wave and dives in at the other every 14 to 32 seconds, over open water only (`app/sea-life.tsx`). The waves always drift left to right, 6 pixels a second, and never turn back.
- Boats and harbor corners explain themselves on a click, not on hover.

## Trades

- One bank trade can exchange several sets, of any mix of resources, for that many cards.
- Every offer shows each player's answer. Several players can accept; the active player picks one, and only then do cards move. Answers can be changed until then. (Colonist shows accept, reject and waiting per player: https://blog.colonist.io/improving-the-colonist-trade-system)
- Off your turn you can offer only to the active player. Everyone sees it, only they can answer, and their yes completes it.
- Offers last 60 seconds (`OFFER_MS`). The length is a local choice.

## Players, log and connection

- Every player has a full row with all four counts (cards, progress cards, army, road), on every screen size and with up to 8 players. Rows get shorter before anything is hidden.
- The log stays on the newest line until the reader scrolls up. Then it holds still and counts what is new on a button that leads back. Your own message always scrolls down. (https://mui.com/x/react-chat/behavior/scrolling/, https://www.npmjs.com/package/use-stick-to-bottom)
- A quiet connection is not shown as a disconnect. After 3 seconds without an answer a second connection is tried beside the first, and unanswered requests are repeated (the host applies each once). Coming back to the page or the network tests the connection within 1.5 seconds. The banner appears after 12 seconds without an answer, or when the host cannot be found.
- The screen stays on during a game, because a locked phone leaves it. (https://web.dev/blog/screen-wake-lock-supported-in-all-browsers)
- When the host goes, the next player in joining order takes over from a copy of the game: at once after Leave, after 20 seconds otherwise, and only with more than half of the players. (Same approach: https://learn.microsoft.com/en-us/openspecs/windows_protocols/mc-dpl4cs/f9803903-0e9a-4f35-8786-357042abcb75, https://docs.unity3d.com/Packages/com.unity.netcode@1.5/manual/host-migration/host-migration-intro.html)
- The copies are not locked, so a player could look up hidden cards in their browser. Accepted for now; locking them is possible later.
- There is no relay (TURN) server. The addresses PeerJS lists by default no longer exist (checked 2026-12-30), so players whose networks refuse direct connections cannot join or return.

## Nothing moves

- Changing a setting, choosing a piece or getting a message never moves or resizes anything else. The room for it is there from the start: a hint takes the height of its longest version (`SteadyHint`), a warning has its own empty line, the turn banner has one size, and a question asked by a progress card has its place in the window before it is asked. (Component libraries reserve the same line for help and error texts: https://help.syncfusion.com/maui/textinputlayout/assistive-labels, https://docs.devexpress.com/MAUI/DevExpress.Maui.Editors.EditBase.ReserveBottomTextLine)
- Messages that come from outside (errors, connection, offers) lie over the page instead of pushing it.

## Away players

- Nobody is kicked and there is no vote. Two missed turns in a row use the whole clock and are then completed automatically. After the second the player is Away: each of their turns passes after 10 seconds (`AWAY_AFTER`, `AWAY_SECONDS`) until they make any play or press "I'm back". A turn with at least one play in it is slow, not missed.
- While away they collect nothing, so the bank isn't drained, and sevens don't wait for their discards (chosen at random). Their pieces and cards stay, and the raider can still rob them. If everyone is away the game waits.
- The usual pattern is a limit of two or three missed turns: Colonist removes idle players after two (https://colonist.io/patch-notes), and Catan Console Edition replaces them with an AI on the third strike in public games but only moves on in private ones (https://live.catanconsoleedition.com/news/catan-console-edition-patch-notes4-web). This game is played with friends, so it follows the private one.

## Missing files after a release

- For some seconds after a release a server can lack one of the new files. `app/boot-retry.js` is written straight into both pages, waits and reloads up to four times, then says so. It never reloads a lobby or a game. (The usual fix, with a limit so it can't loop: https://vite.dev/guide/troubleshooting, https://blog.openreplay.com/fix-failed-fetch-dynamic-import/)

## Lobby

- The page never scrolls. Start, or the name of who is being waited for, stays at the bottom with one line saying what is missing. Settings that don't fit scroll inside their own box. (https://dx-playbook.toyota-europe.com/cds/modules/sticky-bottom-bar/; Colonist players reported a start button they couldn't reach: https://colonist.featureupvote.com/?tag=lobby)
- Computers show settings in two columns, so they fit a 1280 by 720 screen. Phones show Players and Settings as two tabs.

## Points to win and turn clock

- Colonist lists turn timer, points to win and discard limit as separate room settings, and warns about very high targets. Its highest target has been 14 and 20 over the years. (https://colonist.io/patch-notes)
- Ours is a slider from 7 to 14, with 10 as standard. Above 12 the lobby warns that the island can fill up first.
- Both number settings are sliders with a notch per step and the exact number beside them, as Apple and Microsoft advise for a short row of whole numbers. The number follows the thumb and is saved on release. (https://developer.apple.com/design/human-interface-guidelines/sliders.md; https://learn.microsoft.com/en-ie/Windows/Win32/uxguide/ctrl-sliders)
- Colonist's speeds are 30, 60 and 120 seconds. Ours are 60, 90, 120 and 180, with 90 as standard. There is no "off", so one idle player can't hold up the rest.

## Coastal starts

- Off: the two free settlements go inland, where three land tiles meet. This is our house rule. On: they can go anywhere, harbors included, as in the board game. (https://rulespal.com/catan/faq/starting-settlement-on-harbour)
- When the clock places a settlement for someone, it still picks an inland spot if there is one.
- Landscapes are only named. The picture on the card says the rest.

## Discard limit

- Automatic: more than 7 cards with up to 4 players, 9 with 5 or 6, 11 with 7 or 8. The owner can set 7 to 14 instead, by moving the slider. 7 is the standard rule. Players of Colonist asked for a higher limit in games of 7 or 8, but no published scale was found, so 9 and 11 are local choices. (https://colonist.featureupvote.com/suggestions/113232/option-to-hold-up-to-8-cards-instead-of-7-in-a-78-player-game-to-be-safe-from-di)

## Watching

- Joining a game that has started offers to watch it. Watchers see the table, offers and card counts, never hands, and can only chat or leave. Players see who is watching. Up to 20 can watch. (Board Game Arena also hides cards from spectators: https://forum.boardgamearena.com/viewtopic.php?p=90775)

## Sound

- Real recordings only: nothing is generated, and there is no music and no voice. `art/sounds.py` trims, softens and levels them; sources and licences are in `public/sounds/CREDITS.txt`. Tabletop Simulator does the same, recording real dice, cards and wood handled gently. (https://www.asoundeffect.com/game-audio-capturing-sounds-for-board-games-and-a-brand-new-sfx-library)
- Sounds take turns and never overlap. `cuesBetween` picks the most important thing that happened: win, award, dice, your turn, raider, piece, offer. `RANK` settles anything that still meets, and every event comes before a click. Voice limits with priorities are the usual way to stop games sounding cluttered. (https://mcvuk.com/?p=121596)
- Every move of your own cards is heard: a slide when they arrive, a softer set-down when they are paid, discarded, stolen or played. They wait for the event that causes them, so a harvest follows the dice, and a payment comes before the piece. Card sound packs separate drawing, placing and discarding in the same way. (https://www.fab.com/listings/8b154105-d644-43f8-9f49-841e24561357) Other players' cards stay silent, except a progress card being played, which flies to the middle of the board.
- Every click gives a soft fingertip tap, except controls marked `data-own-sound`, which set off a sound of their own. A mouse is answered on the press, a finger on the tap, so scrolling stays silent.
- Dice sound as the roll starts and cards as they leave. Pieces and the raider sound as they are set down, a quarter of a second later (`PLACE_MS`).
- The home page has a calm sea and a distant gull every 25 to 60 seconds. Most browsers hold all sound until the first click or key press. (https://developer.chrome.com/blog/web-audio-autoplay)
- Board Game Arena's "your turn" sound was loud enough that people muted everything, so it added a volume slider and a shorter, softer sound. Here a speaker button is on the home page, and a speaker and slider are in the game menu. (https://en.boardgamearena.com/news?id=399, https://colonist.featureupvote.com/suggestions/110141/volume-slider)
- Sound is never the only sign of anything. (https://learn.microsoft.com/en-gb/gaming/accessibility/xbox-accessibility-guidelines/103)

- Only something that works answers a click: buttons, links, switches, legal spots and harbors. The sea, plain tiles, panels, cards on show and text boxes are silent (`taps` in `lib/sounds.ts`).
- Sliders sound like a ratchet: one short dry clack for each notch passed, slightly higher towards the top, never closer together than 34 ms.

## Award notices

- Longest road and largest army show a small card in the top right corner for 4.5 seconds, saying who has it, why, and who lost it. Colonist first used a large animation in the middle, then moved it to the top right, made it 60% smaller and halved its time after players complained. (https://colonist.featureupvote.com/suggestions/103650/remove-longest-road-army-notification)

## Home page

- A sunny low-poly sea fills the screen: a boat close by on the left, sailing toward a hex island further out, under an open horizon. The camera sits just above the water behind the boat. The boat is only as long as a house and the island climbs in terraces above the horizon, which is what makes it read as a real island far away. The boat and island stay in place; the water between them runs past like a treadmill, carrying its facets, foam, wake and channel buoys, while clouds spread overhead and the camera sways a little. It reads as sailing on without ever arriving, and the loop has no jump. (https://babel.speldesign.uu.se/?p=2004524, https://pmc.ncbi.nlm.nih.gov/articles/PMC4411986) The name runs across the sky; the menu stays on the right. On tall screens the order is name, island, menu.
- References looked at: Dorfromantik (small villages on hex tiles), ISLANDERS and Townscaper (small coloured roofs against teal water), Bad North (boats closing in on an island, long wakes), 3D-printed hex boards, and Sea of Thieves (rolling teal swells, pale at the top, foam only where they break).
- It is a finished render, not a live 3D scene. `art/island.py` models, lights and animates everything in Blender 4.2; the loop is 12 seconds. The page shows a still first, then a muted video. With reduced motion or data saver on, the still stays. (https://web.dev/learn/performance/video-performance, https://www.viget.com/articles/best-practices-for-background-videos)
- To render again: `blender -b --factory-startup -P art/island.py -- wide <folder> anim 0 287 1 36`, then the same with `tall`, then `ffmpeg -framerate 24 -i <folder>/%04d.png -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf 26 -tune animation -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -an public/home/island-wide.mp4`. The `.webp` stills are frame 0.
- The final uses Cycles. Adding `1 eevee` to the end of the render command uses EEVEE, which is quicker for drafts; its water reflections are flatter and the white sails lose some shading.

## Being found by search engines

- `site.config.ts` holds the live address. Titles, official addresses, `robots.txt` and `sitemap.xml` all follow from it, so a new domain is a one-line change.
- Room links (`?room=`) name the home page as the official address. Cloudflare marks the staging address `noindex` by itself.
- `/how-to-play/` is plain HTML, because Google needs text and the game itself has little.
- Others describe themselves as an "alternative" to Catan or "inspired by" it (https://colonist.io, https://www.chess.com/blog/jay/catan-alternative-landover). The guide does the same and says we are not affiliated. The name stays out of titles, since Catan's owner objects to it in sales headlines (https://www.catan.com/guidelines-dealing-intellectual-property-catan).
- `public/home/share.jpg` (1200×630) is the preview in chats, and `public/home/table.webp` a picture of the practice table.

## Sources

- Trade system: https://blog.colonist.io/improving-the-colonist-trade-system/
- Portrait phones: https://blog.colonist.io/why-colonist-is-going-portrait-on-mobile/
- Not interrupting play: https://blog.colonist.io/colonist-rush-development/
- CATAN Universe: https://store.steampowered.com/app/544730/Catan_Universe/
- Animation length: https://www.nngroup.com/articles/animation-duration/
- Easing: https://web.dev/articles/choosing-the-right-easing
- Highlights shown before the dice finish, reported as a bug: https://da.boardgamearena.com/bug?id=81141

## Fonts

Caprasimo (title and loading screen) and Ubuntu (everything else) are served from `public/fonts`, so phones show the same letters as computers. They are free stand-ins for Cooper Black and Trebuchet MS, which may not be put on a website; they were picked by comparing width and shape on the real title and buttons. (https://fonts.google.com/specimen/Caprasimo/about)

No artwork was copied from the reference games. Terrain and pieces are original SVG and CSS; the dice are Kenney's.

## Netlify badge

The badge is turned off. If it returns, `--badge-space` in `app/mobile.css` keeps controls clear of it.

## Crowded tables and trade offers

Checked on 31 December 2026 with eight players and seven offers. On a 375 × 740 phone the player list took 198 px, the sea had 249 px, and offers covered most of it.

- Colonist met the same problem in its Rush mode: offers were everywhere, worst on phones. Letting players hide them was not enough, so answered offers go away at once and offers you cannot pay for are not shown (https://blog.colonist.io/colonist-rush-development/). The same post keeps refused offers in the normal game, because a no often means "not yet".
- So one offer is open at a time. An answer folds it away, and it can be opened again to change your mind. Nothing opens by itself unless you can act on it, and never over an offer you are reading or a trade you are writing (`nextOpenOffer` in `lib/ui-state.ts`).
- A player has at most one offer, so on phones it hangs on their card in the player list: a mark, and the card is the button. Any number of offers leaves the island clear. Wider screens show the other offers as one line each.
- On phones players sit side by side, in one row or two, read left to right in order of turns.
- `OFFER_WAIT_MS`: five seconds between one player's offers, kept by the host. No source gave a figure. Five is enough to stop a flood and short enough to correct a mistake. A trade that goes through ends the wait.
- Turns follow the seats from a randomly drawn first player, in the founding round too. Before, the founding round had its own random order that matched no list on screen.
- Points in your own victory point cards are written apart, "3+1". Others see 3. No published convention was found.
- A turn played by the clock rolls and ends in one update. `lastRoll` outlives the turn, so that roll is still shown. Before, cards arrived while the dice kept showing an older number. The odds were fair all along: 40,000 rolls at each table size from two to eight players matched two fair dice (`tests/away.test.ts` keeps a shorter check).

## Phones

Checked on 31 December 2026: ten screens at 320 × 568, 360 × 640, 390 × 844 and 740 × 360, measured for tap size, text size and overflow.

- The chat button counts messages from others since the chat was last open, up to 9+, and shows nothing at zero. Game events do not count. A number suits a count and a dot only says "something changed" (https://design.sis.gov.uk/components/badge); top right keeps the icon visible (https://ix.siemens.io/docs/components/badge/guide). The number is also in the button's label and is announced.
- Reviews of Colonist's phone app complain of small buttons, trades that are easy to mistap and unreadable chat (https://apps.apple.com/us/app/colonist-io/id6444831129?see-all=reviews&platform=iphone, https://colonist.io/open-app). Text in the chat sheet is 15 px.
- Confirming a spot happens in the turn banner, not on the map: main actions belong at the bottom centre (https://gamedesign.gg/articles/mobile-game-ux-design/), and a button over the map hides spots. The turn clock stays in the bar.
- Buttons aim for 44 px, at least 40, against 44 pt from Apple and 48 dp from Google. Trade cards may be narrower on the smallest screens and sideways, above the 24 px floor (https://www.w3.org/WAI/WCAG22/Understanding/target-size-minimum).
- Zoom out and Fit appear on phones only once the map is zoomed in.
- Nothing that waits for an answer lies over the map. An open offer, a harbor's rate and the away notice take the turn banner's place, one at a time: confirming a spot first, then the harbor, away, the offer. The turn clock stays in all but the away notice. A reviewer of Colonist's app wrote that trades are too big and hide the map (https://apps.apple.com/us/app/colonist-io/id6444831129). No source shows an offer in a turn banner; that part is our own.
- Short messages show over the bank counts, between the two buttons, not over the players.
- On short phones the trade sheet fills exactly the space between the top row and the banner.
