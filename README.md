# Harbor & Hearth

An online hex-board strategy game for private groups of 2–8 players. There is no game server: the website is only static files, and the player who creates a room runs the game in their browser. Everyone else connects straight to that browser with the six-character room code.

## Run it

Needs Node.js 22.13 or newer.

```sh
npm install
npm run dev        # development
npm run build      # static site in dist/
npm start          # serve dist/ locally
npm test           # rules, host, connection and layout checks
npm run typecheck
```

## Put it on Netlify

`netlify.toml` already has the settings (`npm run build`, publish `dist`). Connect the repository in Netlify, or run the build and drop the `dist` folder on Netlify's deploy page. There is nothing else to set up: no database, functions or environment variables. Any other static host works too. It must be served over HTTPS.

## How a room works

| File | Job |
| --- | --- |
| `lib/game.ts` | The rules |
| `lib/room-protocol.ts` | Applies each request once and refuses out-of-date moves |
| `lib/room-host.ts` | The room: seats, joining, presence, pauses |
| `lib/room-link.ts` | Connections (WebRTC through PeerJS) and saving the host's game |
| `lib/room-client.ts` | One player's view, with safe retries |

- PeerJS's free public service introduces the browsers to each other. Creating, joining and reconnecting need it; a game already connected carries on without it.
- The host's browser saves the game after every change. If the host closes the tab, the game pauses; reopening the room on the same browser continues it. Saved games are removed after 30 days without use.
- Other players keep their seat in their own browser and reconnect by themselves.

## Limits to know about

- The host must keep the tab open, and a computer is safer than a phone, because phones suspend tabs in the background.
- Clearing the host's browser data, or a private window, loses the game. It cannot move to another device.
- Each player is only sent their own cards, but the host's browser holds the whole game, so a determined host could look.
- Some strict networks (certain offices, schools and mobile carriers) block direct connections. Fixing that takes a TURN relay, which is not configured.
