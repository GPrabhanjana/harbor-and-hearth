# Hearth & Harbor

An online hex-board strategy game for private groups of 2–8 players. There is no game server: the website is only static files, and the player who creates a room runs the game in their browser. Everyone else connects straight to that browser with the six-character room code.

Play it at https://hearth-and-harbor.ghurikiprabhanjana.workers.dev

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

## How a change goes live

1. Work goes to the `staging` branch: `git push github staging`.
2. GitHub runs `.github/workflows/test.yml`: type check, every test suite and a build. Cloudflare puts the branch on its own test address, linked from the pull request.
3. A pull request from `staging` to `main` brings it live. It can be merged once the tests have passed.
4. Cloudflare builds `main` and updates the site.

To undo a change, revert its pull request on GitHub. That makes a new pull request, which goes through the same tests.

## Put it on Cloudflare

`wrangler.jsonc` has the settings for a Cloudflare Worker that only serves files. In the Worker, open Settings > Builds, connect the repository, set the build command to `npm run build` and leave the deploy command as `npx wrangler deploy`. The `name` in the file must match the Worker's name.

## Or on Netlify

`netlify.toml` already has the settings (`npm run build`, publish `dist`). Connect the repository in Netlify, or run the build and drop the `dist` folder on Netlify's deploy page. There is nothing else to set up: no database, functions or environment variables. Any other static host works too. It must be served over HTTPS.

## How a room works

| File | Job |
| --- | --- |
| `lib/game.ts` | The rules |
| `lib/room-protocol.ts` | Applies each request once and refuses out-of-date moves |
| `lib/room-host.ts` | The room: seats, joining, presence, pauses |
| `lib/room-link.ts` | Connections (WebRTC through PeerJS) and saving the host's game |
| `lib/room-backup.ts` | The copy of the game every player keeps, and who may take over |
| `lib/room-seat.ts` | Choosing a new host when the old one is gone |
| `lib/room-client.ts` | One player's view, with safe retries |

- PeerJS's free public service introduces the browsers to each other. Creating, joining and reconnecting need it; a game already connected carries on without it.
- The host's browser saves the game after every change and sends every player a copy.
- If the host leaves, the player who joined earliest takes over at once, with the same code and seats. If the host vanishes, that happens after 20 seconds. More than half of the players must still be there, so a game never splits in two; until then it waits. With two players it waits for the host, unless the host used Leave.
- A host who comes back joins the new host's game. Saved games are removed after 30 days without use.
- Other players keep their seat in their own browser and reconnect by themselves.

## Limits to know about

- The host should keep the tab open, and a computer is safer than a phone, because phones suspend tabs in the background.
- A new host needs a direct connection to the others. If the first in line can't reach enough of them, the next one tries.
- The screen only shows your own cards, but every player's browser holds a copy of the whole game, so a determined player could look.
- Some strict networks (certain offices, schools and mobile carriers) block direct connections. Fixing that takes a TURN relay, which is not configured.
