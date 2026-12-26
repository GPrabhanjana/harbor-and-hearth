# Interface reference notes
Current map selection and balance details are in [map-design.md](map-design.md). The former 7-tile Cove has been replaced; references below describe earlier review stages.

## Title screen and stable card hover

The landing page is now an illustrated game title screen with three direct entry points: Host, Join, and Practice. The direct-to-play navigation follows the room/practice entry points described by Colonist (https://blog.colonist.io/colonist-101-how-to-play/), without copying its artwork or layout. The existing local island illustration is reused; promotional headings, testimonials and feature rows are removed. Create/join dialogs support Enter submission, Escape, and contained keyboard focus.

Hand buttons now remain stationary. Only a pointer-transparent inner artwork layer lifts and rotates; raising a card no longer moves its hit rectangle or lets overlapping artwork steal hover from a neighboring card. Mouse lift is restricted to fine pointers, with equivalent keyboard focus treatment and reduced-motion support. Browser interaction verification is still required because the desktop browser helper failed to initialize.

Free founding settlements are now inland-only, at intersections of three land tiles; this includes both passes of the snake setup. Paid coastal settlements remain legal afterward and still unlock harbors. Shared validation keeps the UI highlights and server in sync. Setup capacity checks block undersized islands and placement choices that would strand later players. The 7-tile Cove remains usable in practice, but cannot fit two inland starting settlements per player. The rare edge-yield distribution is still awaiting clarification about changes to the number-token mix.

The game and practice board now use the same GameTable component and controls.

## Reference decisions

- Colonist's trade-system redesign: explicit Players / Harbor choice; rates attached to resources being given; give/get selection visible together. https://blog.colonist.io/improving-the-colonist-trade-system/
- CATAN Universe 2.1 feedback: persistent offers, compact player frames, tooltips for symbols, restrained animation, and keeping chat and game log inside their own region. https://store.steampowered.com/news/posts/?appids=544730&enddate=1624349641&feed=steam_community_announcements
- Board Game Arena CATAN: board-first play, visible public card counts and scores, and contextual turn actions. https://en.boardgamearena.com/gamepanel?game=catan
- User's layout sketch: build rail on the left, map in the center, players/chat on the right, hand directly over the sea. On small windows the social rail is a toggleable drawer; trade selectors become full-width rows.

## Local choices

One replacement stylesheet (table.css) is loaded in place of the accumulated storybook overrides. The board occupies a flexible grid row; hand or trade composer occupies an intrinsic row so controls cannot overlap it. Piece and cost symbols use fixed dimensions. Color is reinforced by distinct resource shapes, labels in accessible names, and hover titles. Large hands group by resource; small hands fan out. Reduced-motion preferences remove decorative motion.

The existing locally bundled Kenney dice remain in use. Terrain illustrations are original code-native SVGs; no artwork was copied from the reference games.

## Practice board

Practice now applies the same game actions as multiplayer: placements, harbor exchanges, offers, progress cards, rolling, and ending a turn update state. End turn switches to the next player's seat. The menu changes map shape/size or resets the table.

## Verification

Existing adversarial game tests cover maps, legal placement, ownership, harbor access, counteroffers, turn restrictions and hidden information. The source is type checked and the local route checked for a successful response. Visual browser QA must be repeated when the desktop browser-testing connection is available; it failed during this pass with a sandbox setup error.
