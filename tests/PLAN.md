# Score: plan for Dread, 3-player teams and Big Board

Status: built: Dread, tile limit and send-back, 3-player teams offline and online, card requests (a Challenge cancels an open swap), and the new main menu with a shared setup screen, per-CPU levels and solo names (December 23, 2026). Card requests replace both trading and Subs, so the three-way Subs sections below no longer apply. Next: Big Board, then phone layout and How to Play. Later cleanup: remove the unreachable old trade and Subs code.

## Project notes (read first in a new chat)

- Workflow: edit with Claude or Google AI Studio, push to GitHub, pull into AI Studio, publish there for online multiplayer.
- Be careful with AI Studio files (`.aistudio/`, `metadata.json`). Keep `server.js` in the repo. Don't change hosting setup without agreeing first.
- Online rooms live in server memory, so the published app needs to run as a single instance.
- Checks: `npm run check` (type check and tests) and `npm run build` (also rebuilds `server.js`).

## 1. Dread (modifier)

Energy cards can't be played in a Challenge by whoever is in enemy territory, attacking or defending.

| Setting | Where the intruder loses Energy |
|---|---|
| Red and orange (default) | Red and orange tiles on the opponent's side |
| Red only | Red tiles on the opponent's side |

- Green and lime tiles are neutral: both players can use Energy.
- The rule follows the tile, so a Yellow card role swap doesn't change who is restricted.
- Show “Dread: no Energy” to the affected player.
- Enforce it on the server, not only in the screen.
- CPUs should avoid weak fights in enemy territory and seek them at home.
- Works with all other modifiers.

## 2. Teams of up to 3 (either board, offline and online)

- New formats: 3v1, 3v2, 3v3, 2v3, 1v3. No handicap for the smaller side.
- Start: both back corners plus the tile in front of your goal.
- Each player still needs 3 trophies.
- Regular trade: pick which teammate to ask.
- Each team keeps its half of the deck. Turns alternate between teams where possible.
- Online rooms go from 4 to 6 players.

### Subs with three

All three teammates trade at once. Hands stay at 5.

### Tile limit and losing a Challenge (all games)

No tile ever holds more than 2 players, whether moving or being sent back. The loser goes to:

1. An open corner of their own.
2. Otherwise, a corner with one player on it (teammate or opponent).
3. Otherwise, a random empty tile next to either corner.

None of these starts a Challenge.

## 3. Big Board (modifier)

- One extra ring of hexes: 41 tiles become 69.
- Goals stay at top and bottom, one step farther out.
- Movement is unchanged.
- No modifier needs to be forced off.
- Assumed: corners and Portals move to the new outer edges, and the front start tile moves out with the goal.

## Build order

1. **Dread.** Small and independent, so you can playtest it early.
2. **Tile limit and new send-back rule.**
3. **3-player teams offline**, including CPUs.
4. **6-player online rooms.**
5. **Big Board.** Likely the biggest job: the board is currently one fixed shape, and each match will need its own.
6. **Three-way Subs.**
7. **Phone layout and How to Play updates.**

Don't publish 3-player teams with Subs until step 6 is done (turn Subs off for them until then).

## Still to decide

- Big Board color layout, which also sets where Dread applies. Review a picture before step 5.
- How a three-way Subs swap picks who receives each card. Decide before step 6.
