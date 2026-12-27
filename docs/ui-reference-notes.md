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

## Cues, idle motion and loading

- An arrow in the turn banner points up when the next move is on the board and down when it is on a button. Legal spots beat three times, then hold still. Pointing at one previews the piece there. (Highlighting before the click: https://boardgamearena.com/bug?id=11776)
- Waves and boats idle slowly at small amplitude, in their own layer, and stop with reduced motion. If the eye is drawn to it, it is too much. (https://smashingmagazine.com/2025/10/ambient-animations-web-design-practical-applications-part2/)
- The loading screen reuses the game's own tiles and boat, and offers help only after four seconds. (https://www.gamedeveloper.com/design/the-importance-of-a-loading-screen, https://gamedeveloper.com/design/game-design-rules-loading-screens)
- One bank trade can exchange several sets, of any mix of resources, for that many cards.

## Sound

- Real recordings only: nothing is generated, and there is no music and no voice. `art/sounds.py` trims, softens and levels them; sources and licences are in `public/sounds/CREDITS.txt`. Tabletop Simulator does the same, recording real dice, cards and wood handled gently. (https://www.asoundeffect.com/game-audio-capturing-sounds-for-board-games-and-a-brand-new-sfx-library)
- Sounds take turns and never overlap. `cuesBetween` picks the most important thing that happened: win, award, dice, your turn, raider, piece, offer. `RANK` settles anything that still meets, and every event comes before a click. Voice limits with priorities are the usual way to stop games sounding cluttered. (https://mcvuk.com/?p=121596)
- Every move of your own cards is heard: a slide when they arrive, a softer set-down when they are paid, discarded, stolen or played. They wait for the event that causes them, so a harvest follows the dice, and a payment comes before the piece. Card sound packs separate drawing, placing and discarding in the same way. (https://www.fab.com/listings/8b154105-d644-43f8-9f49-841e24561357) Other players' cards stay silent, except a progress card being played, which flies to the middle of the board.
- Every click gives a soft fingertip tap, except controls marked `data-own-sound`, which set off a sound of their own. A mouse is answered on the press, a finger on the tap, so scrolling stays silent.
- Dice sound as the roll starts and cards as they leave. Pieces and the raider sound as they are set down, a quarter of a second later (`PLACE_MS`).
- The home page has a calm sea and a distant gull every 25 to 60 seconds. Most browsers hold all sound until the first click or key press. (https://developer.chrome.com/blog/web-audio-autoplay)
- Board Game Arena's "your turn" sound was loud enough that people muted everything, so it added a volume slider and a shorter, softer sound. Here a speaker button is on the home page, and a speaker and slider are in the game menu. (https://en.boardgamearena.com/news?id=399, https://colonist.featureupvote.com/suggestions/110141/volume-slider)
- Sound is never the only sign of anything. (https://learn.microsoft.com/en-gb/gaming/accessibility/xbox-accessibility-guidelines/103)

## Award notices

- Longest road and largest army show a small card in the top right corner for 4.5 seconds, saying who has it, why, and who lost it. Colonist first used a large animation in the middle, then moved it to the top right, made it 60% smaller and halved its time after players complained. (https://colonist.featureupvote.com/suggestions/103650/remove-longest-road-army-notification)

## Home page

- A sunny low-poly sea fills the screen: a boat close by on the left, sailing toward a hex island further out, under an open horizon. The camera sits just above the water behind the boat. The boat is only as long as a house and the island climbs in terraces above the horizon, which is what makes it read as a real island far away. The boat and island stay in place; the water between them runs past like a treadmill, carrying its facets, foam, wake and channel buoys, while clouds spread overhead and the camera sways a little. It reads as sailing on without ever arriving, and the loop has no jump. (https://babel.speldesign.uu.se/?p=2004524, https://pmc.ncbi.nlm.nih.gov/articles/PMC4411986) The name runs across the sky; the menu stays on the right. On tall screens the order is name, island, menu.
- References looked at: Dorfromantik (small villages on hex tiles), ISLANDERS and Townscaper (small coloured roofs against teal water), Bad North (boats closing in on an island, long wakes), 3D-printed hex boards, and Sea of Thieves (rolling teal swells, pale at the top, foam only where they break).
- It is a finished render, not a live 3D scene. `art/island.py` models, lights and animates everything in Blender 4.2; the loop is 12 seconds. The page shows a still first, then a muted video. With reduced motion or data saver on, the still stays. (https://web.dev/learn/performance/video-performance, https://www.viget.com/articles/best-practices-for-background-videos)
- To render again: `blender -b --factory-startup -P art/island.py -- wide <folder> anim 0 287 1 36`, then the same with `tall`, then `ffmpeg -framerate 24 -i <folder>/%04d.png -vf "scale=out_color_matrix=bt709:out_range=tv,format=yuv420p" -c:v libx264 -preset slow -crf 26 -tune animation -colorspace bt709 -color_primaries bt709 -color_trc bt709 -movflags +faststart -an public/home/island-wide.mp4`. The `.webp` stills are frame 0.
- The final uses Cycles. Adding `1 eevee` to the end of the render command uses EEVEE, which is quicker for drafts; its water reflections are flatter and the white sails lose some shading.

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
