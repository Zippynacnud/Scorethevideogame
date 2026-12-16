# Score

Hex-board tactical card game: flip to run or draw, win Challenges, collect 3 trophies, and reach the goal.
Play solo against CPUs, or in 4-player online rooms (WebSocket, room codes).

## Run locally

```
npm install
npm run dev        # http://localhost:3000
```

## Production

```
npm run build      # builds dist/ (client) and server.js (bundled server)
npm start          # serves on $PORT (default 3000)
```

## Checks

```
npm run lint       # tsc --noEmit
```

Layout: `src/game/match/MatchEngine.ts` is the single rules engine, shared by the server (online rooms) and the browser (single-player). `src/game` holds the cards/board/protocol, `src/hooks` the multiplayer and solo clients, `src/components` the screens, `server/` the room server.

No API keys or environment variables are required (optional: `PORT`).
