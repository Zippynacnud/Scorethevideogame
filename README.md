# Score

Hex-board tactical card game: flip to run or draw, win Challenges, collect 3 trophies, and reach the goal.
Play solo against CPUs, or in 4-player online rooms (WebSocket, room codes). Installable as a PWA; single-player works offline.

## Run locally

```
npm install
npm run dev        # http://localhost:3000
```

## Checks

```
npm run lint       # tsc --noEmit (strict), includes tests
npm test           # engine, CPU, and room-server tests (node:test via tsx, no extra deps)
npm run check      # both
```

The tests play full CPU-vs-CPU matches and scripted "human" seats (through the same message protocol a client uses)
at a tiny `timeScale`, so the whole suite runs in seconds.

## Production

```
npm run build      # builds dist/ (client) and server.js (bundled server)
npm start          # serves on $PORT (default 3000)
```

Optional environment variables:

| Variable | Default | Purpose |
| --- | --- | --- |
| `PORT` | `3000` | HTTP/WebSocket port |
| `TRUST_PROXY` | unset | Set to `1` behind a reverse proxy so per-IP limits use `X-Forwarded-For` |
| `MAX_ROOMS` | `500` | Rooms alive at once |
| `MAX_SOCKETS_PER_IP` | `12` | Open connections per client address |
| `RECONNECT_GRACE_MS` | `90000` | How long a dropped player keeps their seat mid-match before a CPU takes over |

Rooms live in server memory, so run a single instance (or use sticky sessions with one room per instance).

## Layout

- `src/game/match/MatchEngine.ts`: the single rules engine, shared by the server (online rooms) and the browser (single-player).
  - `bots.ts`: CPU decisions and per-difficulty personality.
  - `piles.ts`: draw/discard piles and the halftime reshuffle.
- `src/game`: cards, board geometry, colors, randomness, and the wire protocol (`mpTypes.ts`).
- `src/hooks`: single-player and multiplayer clients. `src/lib/share.ts` keeps unchanged state referentially stable so memoized components skip re-rendering.
- `src/components`: screens. `GameScreen` is the in-match view for both solo and online.
- `server/`: room server (`gameRoom.ts`) and message validation. `server.ts` is the Express + WebSocket entry.
- `public/`: manifest, service worker (`sw.js`), icons.
- `tests/`: see above.
