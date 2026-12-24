// server.ts
import compression from "compression";
import express from "express";
import http from "node:http";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { WebSocketServer } from "ws";

// server/gameRoom.ts
import crypto from "node:crypto";

// src/game/colors.ts
var PLAYER_COLORS = [
  { id: "blue", name: "Blue", hex: "#38b6ff" },
  { id: "pink", name: "Pink", hex: "#ff6fb1" },
  { id: "purple", name: "Purple", hex: "#8e5cf0" },
  { id: "charcoal", name: "Charcoal", hex: "#555555" },
  { id: "red", name: "Red", hex: "#ff3131" },
  { id: "orange", name: "Orange", hex: "#fd9150" },
  { id: "green", name: "Green", hex: "#27ae60" },
  { id: "gold", name: "Gold", hex: "#eab308" }
];
function isValidPlayerColor(color) {
  return typeof color === "string" && PLAYER_COLORS.some((c) => c.hex === color);
}
function pickUnusedColor(used, preferredOrder) {
  const taken = new Set(used);
  for (const hex of preferredOrder) {
    if (!taken.has(hex)) return hex;
  }
  for (const opt of PLAYER_COLORS) {
    if (!taken.has(opt.hex)) return opt.hex;
  }
  return PLAYER_COLORS[0].hex;
}
var TEAM_COLOR_ORDER = {
  B: ["#38b6ff", "#8e5cf0", "#27ae60", "#eab308"],
  T: ["#555555", "#ff6fb1", "#ff3131", "#fd9150"]
};
function pickTeamColor(team, used) {
  return pickUnusedColor(used, TEAM_COLOR_ORDER[team]);
}

// src/game/types.ts
var MAX_REQUESTS = 2;
var CARD_TYPE_NAMES = {
  atk: "Attack",
  def: "Defense",
  mid: "Midfielder",
  en: "Energy",
  run: "Run",
  yel: "Yellow",
  red: "Red"
};
var MAX_TEAM = 3;
var MAX_PLAYERS = MAX_TEAM * 2;

// src/game/board.ts
var TILES = {};
function addTile(c, y, col, goal = 0) {
  TILES[`${c},${y}`] = { c, y, col, goal };
}
[0, 2, 4, 6].forEach((c) => {
  ["red", "orange", "green", "green", "orange", "red"].forEach((k, i) => addTile(c, 1 + 2 * i, k));
});
[1, 5].forEach((c) => {
  ["red", "orange", "green", "orange", "red"].forEach((k, i) => addTile(c, 2 + 2 * i, k));
});
["yellow", "red", "orange", "lime", "orange", "red", "yellow"].forEach(
  (k, i) => addTile(3, 2 * i, k, i === 0 ? 1 : i === 6 ? 2 : 0)
);
var NB = [
  [0, -2],
  [0, 2],
  [1, -1],
  [1, 1],
  [-1, -1],
  [-1, 1]
];
function portalTwin(key) {
  const t = TILES[key];
  if (!t || t.c !== 0 && t.c !== 6) return null;
  const twin = `${t.c === 0 ? 6 : 0},${t.y}`;
  return TILES[twin] ? twin : null;
}
var PORTAL_TILES = Object.keys(TILES).filter((k) => portalTwin(k) !== null);
var CORNERS = {
  B: ["0,11", "6,11"],
  T: ["0,1", "6,1"]
};
function hexDist(a, b) {
  const A = TILES[a];
  const B = TILES[b];
  const dx = Math.abs(A.c - B.c);
  const dy = Math.abs(A.y - B.y);
  return dx + Math.max(0, (dy - dx) / 2);
}
function portalDist(a, b) {
  let best = hexDist(a, b);
  for (const edge of PORTAL_TILES) {
    const twin = portalTwin(edge);
    best = Math.min(best, hexDist(a, edge) + 1 + hexDist(twin, b));
  }
  return best;
}
function isOwnHalf(team, tileKey) {
  const t = TILES[tileKey];
  if (!t) return false;
  return team === "B" ? t.y >= 6 : t.y <= 6;
}
function dreadBlocks(team, tileKey, zoneIdx) {
  const t = TILES[tileKey];
  if (!t || isOwnHalf(team, tileKey)) return false;
  return t.col === "red" || zoneIdx === 0 && t.col === "orange";
}
var MAX_PER_TILE = 2;
function returnTiles(team, others) {
  const count = (k) => others.filter((o) => o === k).length;
  const corners = CORNERS[team];
  const open = corners.filter((k) => count(k) === 0);
  if (open.length) return open;
  const room = corners.filter((k) => count(k) < MAX_PER_TILE);
  if (room.length) return room;
  return Object.keys(TILES).filter(
    (k) => !TILES[k].goal && count(k) === 0 && corners.some((c) => hexDist(c, k) === 1)
  );
}
function getLegalMoves(w, range, players, order, pos, trophies, busy, portals = false) {
  const team = players[w].team;
  const own = team === "B" ? 2 : 1;
  const enemy = team === "B" ? 1 : 2;
  const out = [];
  const occ = (k) => order.filter((p) => pos[p] === k);
  const okTile = (k) => {
    const t = TILES[k];
    if (!t || t.goal === own) return false;
    if (t.goal === enemy && trophies[w] < 3) return false;
    const os = occ(k).filter((p) => p !== w);
    if (os.length >= MAX_PER_TILE) return false;
    for (const o of os) {
      if (players[o].team === team || busy[o] || players[o].connected === false) return false;
    }
    return true;
  };
  const neighbors = (k) => {
    const t = TILES[k];
    const next = NB.map(([dc, dy]) => `${t.c + dc},${t.y + dy}`);
    const twin = portals ? portalTwin(k) : null;
    if (twin) next.push(twin);
    return next.filter(okTile);
  };
  const put = (k) => {
    if (!out.includes(k)) out.push(k);
  };
  neighbors(pos[w]).forEach((a) => {
    put(a);
    if (range > 1 && !TILES[a].goal && !occ(a).some((p) => p !== w)) {
      neighbors(a).forEach((b) => {
        if (b !== pos[w]) put(b);
      });
    }
  });
  return out;
}

// src/game/cards.ts
function mkDeck() {
  const d = [];
  let id = 0;
  const add = (t, r) => d.push({ id: id++, t, r });
  for (let k = 0; k < 2; k++) {
    for (let r = 1; r <= 13; r++) {
      add("atk", r);
      add("def", r);
      add("en", r);
    }
    [11, 12, 13].forEach((r) => add("mid", r));
  }
  for (let k = 0; k < 8; k++) add("run", 0);
  for (let k = 0; k < 6; k++) add("yel", 0);
  for (let k = 0; k < 2; k++) add("red", 0);
  return d;
}
function calcTotal(p, e) {
  if (!e) return p.r;
  if (p.r === 1 && e.r === 1) return 2;
  if (p.r === 1) return 2 * e.r;
  if (e.r === 1) return 2 * p.r;
  return p.r + e.r;
}
function canPlayRole(c, role) {
  return c.t === "mid" || c.t === role;
}
function firstOfType(hand, t) {
  return hand.find((c) => c.t === t);
}
function combos(hand, role) {
  const ps = hand.filter((c) => canPlayRole(c, role));
  const es = hand.filter((c) => c.t === "en");
  const cs = [];
  ps.forEach((c) => {
    cs.push({ p: c, e: null, v: calcTotal(c, null) });
    es.forEach((e) => cs.push({ p: c, e, v: calcTotal(c, e) }));
  });
  return cs.sort((a, b) => b.v - a.v);
}

// src/game/random.ts
function shuffle(a) {
  for (let i = a.length - 1; i > 0; i--) {
    const j = Math.floor(Math.random() * (i + 1));
    const t = a[i];
    a[i] = a[j];
    a[j] = t;
  }
  return a;
}
function pickRandom(arr) {
  return arr[Math.floor(Math.random() * arr.length)];
}
function coinFlip(pRun2 = 0.5) {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 4294967296 < pRun2 ? "RUN" : "CARD";
}

// src/game/match/bots.ts
var DIFFICULTY_CFG = {
  easy: { spd: 1.5, best: 0.3, hit: 0.3, near: 0.5, thr: 0.5, red: 0.5, yel: 0.3, run: 0.6 },
  med: { spd: 1, best: 0.55, hit: 0.6, near: 0.7, thr: 1, red: 0.92, yel: 0.5, run: 1 },
  hard: { spd: 0.75, best: 0.85, hit: 0.8, near: 0.9, thr: 1, red: 1, yel: 0.8, run: 1.3 }
};
function aiPickCombo(hand, role, dif) {
  const cs = combos(hand, role);
  if (!cs.length) return null;
  const best = DIFFICULTY_CFG[dif].best;
  return cs[Math.random() < best ? 0 : Math.min(cs.length - 1, 1 + Math.floor(Math.random() * 3))];
}
function botReact(p, o, role, hands, trophies, players, dif) {
  const hand = hands[p] || [];
  const y = firstOfType(hand, "yel");
  const r = firstOfType(hand, "red");
  if (!y && !r) return "n";
  const d = DIFFICULTY_CFG[dif];
  const flipRole = role[p] === "atk" ? "def" : "atk";
  const cur = combos(hand, role[p]);
  const alt = combos(hand, flipRole);
  const cv = cur.length ? cur[0].v : -1;
  const av = alt.length ? alt[0].v : -1;
  if (r && trophies[o] >= 3 && players[o].team !== players[p].team && Math.random() < d.red) return "r";
  if (y && cv < 0 && av >= 0) return "y";
  if (r && cv < 0 && av < 0 && Math.random() < 0.9) return "r";
  if (y && av >= 0 && av > cv + (dif === "hard" ? 1 : 3) && Math.random() < d.yel) return "y";
  if (r && cv >= 0 && cv <= 4 && Math.random() < 0.2) return "r";
  return "n";
}
function cardScore(handHasThreat, x) {
  if (x.t === "run") return 4;
  if (x.t === "yel") return 5;
  if (x.t === "red") return handHasThreat ? 9 : 3;
  return x.r / 13;
}
function argmin(arr, fn) {
  let best = arr[0];
  let bestVal = fn(best);
  for (let i = 1; i < arr.length; i++) {
    const v = fn(arr[i]);
    if (v < bestVal) {
      bestVal = v;
      best = arr[i];
    }
  }
  return best;
}
var HAND_AWARENESS = { easy: 0, med: 0.5, hard: 1 };
var MAX_TOTAL = 26;
function hitChance(hand, dif) {
  const base = DIFFICULTY_CFG[dif].hit;
  if (!hand) return base;
  const best = combos(hand, "atk")[0];
  const strength = best ? Math.min(1, best.v / MAX_TOTAL) : 0;
  const swing = (strength - 0.5) * 1.6 * HAND_AWARENESS[dif];
  return Math.max(0.05, Math.min(1, base * (1 + swing)));
}
function botChooseMove(w, legal, players, order, pos, trophies, busy, dif, hand, portals = false, noEnergy = () => false) {
  const d = DIFFICULTY_CFG[dif];
  const dist = portals ? portalDist : hexDist;
  const T = players[w].team;
  const eg = T === "B" ? "3,0" : "3,12";
  const og = T === "B" ? "3,12" : "3,0";
  const occ = (k) => order.filter((p) => pos[p] === k);
  const foes = order.filter((q) => players[q].team !== T);
  const thr = foes.filter((e) => trophies[e] >= 3 && !busy[e] && players[e].connected !== false);
  const hits = legal.filter(
    (k) => occ(k).some((p) => players[p].team !== T && players[p].connected !== false)
  );
  const chaseTargets = (targets) => {
    const targetHits = hits.filter((k) => occ(k).some((p) => targets.includes(p)));
    if (targetHits.length) return targetHits[0];
    return argmin(legal, (k) => Math.min(...targets.map((e) => dist(k, pos[e]))) + 0.01 * dist(k, og));
  };
  if (trophies[w] >= 3) {
    const aiOnOwnHalf = isOwnHalf(T, pos[w]);
    const homeThreats = aiOnOwnHalf ? thr.filter((e) => isOwnHalf(T, pos[e])) : [];
    if (homeThreats.length && Math.random() < d.thr) {
      return chaseTargets(homeThreats);
    }
    if (legal.includes(eg)) return eg;
    return argmin(legal, (k) => dist(k, eg) + (hits.includes(k) ? 0.5 : 0));
  }
  if (thr.length && Math.random() < d.thr) {
    return chaseTargets(thr);
  }
  if (hits.length) {
    const k = pickRandom(hits);
    const usable = hand && noEnergy(w, k) ? hand.filter((c) => c.t !== "en") : hand;
    const exposed = occ(k).some((p) => players[p].team !== T && noEnergy(p, k));
    const edge = exposed ? 1 + 0.3 * HAND_AWARENESS[dif] : 1;
    if (Math.random() < Math.min(1, hitChance(usable, dif) * edge)) return k;
  }
  const activeFoes = foes.filter((e) => !busy[e] && players[e].connected !== false);
  if (activeFoes.length && Math.random() < d.near) {
    return argmin(legal, (k) => Math.min(...activeFoes.map((e) => dist(k, pos[e]))));
  }
  return pickRandom(legal);
}

// src/game/modifiers.ts
var DREAD_ZONES = ["red and orange", "red"];
var SPEED_LABELS = ["Normal", "Fast", "Faster", "Slower", "Slow"];
var ROLL_FACTORS = [1, 0.5, 0.75, 1.375, 1.875];
var FLOP_TYPES = ["cards", "runs", "cards or runs"];
var FLOP_SECS = [2, 3, 5, 8, 12];
var FLOP_STREAK = 5;
var SUBS_EVERY = [25, 50, 75, 100];
var SUBS_SECS = [5, 10, 15, 20, 25];
var DEFAULT_MODIFIERS = {
  blitz: false,
  scout: false,
  burst: false,
  greed: false,
  flop: false,
  subs: false,
  portals: false,
  equalizer: false,
  dread: false,
  dreadZoneIdx: 0,
  rspeedIdx: 0,
  flopType: 0,
  flopSecsIdx: 2,
  subsEveryIdx: 0,
  subsSecsIdx: 1
};
var IMPLEMENTED = /* @__PURE__ */ new Set(["blitz", "scout", "burst", "greed", "flop", "rspeed", "portals", "equalizer", "dread"]);
var MOD_DEFS = [
  { key: "blitz", name: "Blitz", desc: "Runs twice as likely" },
  { key: "scout", name: "Scout", desc: "Cards twice as likely" },
  { key: "burst", name: "Burst", desc: "Run becomes 1 or 2 spaces" },
  { key: "greed", name: "Greed", desc: "Card becomes draw 2, then discard 2" },
  { key: "flop", name: "Flop", desc: "Every 5 {type} in a row, block opponents for {secs} seconds" },
  { key: "equalizer", name: "Equalizer", desc: "Flips alternate Run, Card, Run, Card. No luck" },
  { key: "rspeed", name: "Roll speed", desc: "Adjust roll speed" },
  { key: "portals", name: "Portals", desc: "From a side edge, jump to the same row on the opposite edge" },
  { key: "dread", name: "Dread", desc: "No Energy for you on enemy {zone} tiles" }
];
var int = (v, len, fallback) => typeof v === "number" && Number.isInteger(v) && v >= 0 && v < len ? v : fallback;
function sanitizeModifiers(raw) {
  const r = raw && typeof raw === "object" ? raw : {};
  const d = DEFAULT_MODIFIERS;
  const on = (k) => IMPLEMENTED.has(k) && r[k] === true;
  const m = {
    blitz: on("blitz"),
    scout: on("scout"),
    burst: on("burst"),
    greed: on("greed"),
    flop: on("flop"),
    subs: on("subs"),
    portals: on("portals"),
    equalizer: on("equalizer"),
    dread: on("dread"),
    dreadZoneIdx: int(r.dreadZoneIdx, DREAD_ZONES.length, d.dreadZoneIdx),
    rspeedIdx: IMPLEMENTED.has("rspeed") ? int(r.rspeedIdx, SPEED_LABELS.length, 0) : 0,
    flopType: int(r.flopType, FLOP_TYPES.length, d.flopType),
    flopSecsIdx: int(r.flopSecsIdx, FLOP_SECS.length, d.flopSecsIdx),
    subsEveryIdx: int(r.subsEveryIdx, SUBS_EVERY.length, d.subsEveryIdx),
    subsSecsIdx: int(r.subsSecsIdx, SUBS_SECS.length, d.subsSecsIdx)
  };
  if (m.blitz && m.scout) m.scout = false;
  if (m.equalizer) {
    m.blitz = false;
    m.scout = false;
    m.flop = false;
  }
  return m;
}
function isModOn(m, k) {
  if (k === "rspeed") return m.rspeedIdx !== 0;
  return m[k];
}
function activeModNames(m) {
  return MOD_DEFS.filter((d) => isModOn(m, d.key)).map((d) => d.name);
}
function flopCounts(m, out) {
  return m.flopType === 2 || m.flopType === 0 && out === "CARD" || m.flopType === 1 && out === "RUN";
}
function pRun(m) {
  return m.blitz ? 2 / 3 : m.scout ? 1 / 3 : 0.5;
}
function rollFactor(m) {
  return ROLL_FACTORS[m?.rspeedIdx ?? 0] ?? 1;
}

// src/game/match/piles.ts
var Piles = class {
  constructor(split, deck, onHalftime) {
    this.split = split;
    this.onHalftime = onHalftime;
    this.piles = split ? { B: { deck: deck.slice(0, 50), disc: [] }, T: { deck: deck.slice(50), disc: [] } } : { A: { deck, disc: [] } };
  }
  split;
  onHalftime;
  piles;
  pileFor(team) {
    return this.split ? this.piles[team] : this.piles.A;
  }
  draw(team) {
    const pile = this.pileFor(team);
    if (!pile.deck.length) this.halftime();
    return pile.deck.pop();
  }
  discard(team, card) {
    this.pileFor(team).disc.push(card);
  }
  /** Tie-break draw: from a random non-empty deck, discarded into the drawing team's pile. */
  tieDraw(team) {
    let keys = Object.keys(this.piles).filter((k) => this.piles[k].deck.length);
    if (!keys.length) {
      this.halftime();
      keys = Object.keys(this.piles).filter((k) => this.piles[k].deck.length);
    }
    const card = keys.length ? this.piles[pickRandom(keys)].deck.pop() : void 0;
    if (card) this.discard(team, card);
    return card || { id: -999, t: "run", r: 0 };
  }
  halftime() {
    const keys = Object.keys(this.piles);
    let all = [];
    for (const k of keys) {
      all = all.concat(this.piles[k].disc);
      this.piles[k].disc = [];
    }
    shuffle(all);
    keys.forEach((k, i) => {
      this.piles[k].deck = this.piles[k].deck.concat(all.filter((_, j) => j % keys.length === i));
    });
    this.onHalftime();
  }
};

// src/game/match/MatchEngine.ts
var CHALLENGE_TIMER_MS = 12e3;
var LIVE_HINT_DELAY_MS = 6e3;
var OFFLINE_PROMPT_FALLBACK_MS = 2e3;
var SEND_BACK_MS = 1e4;
var CPU_HELP_MS = 1200;
var MatchEngine = class {
  pace = "Live";
  dif = "med";
  /** Each player's CPU level (used when a CPU, or a stand-in, chooses for them). */
  levels = {};
  paused = false;
  active = false;
  emitQueued = false;
  host;
  rollMs;
  mods = DEFAULT_MODIFIERS;
  /** The score announcement, kept so nothing still unwinding after the game ends can replace it. */
  finalDock = {};
  /** Equalizer: what each player's next flip will be. */
  eqNext = {};
  /** Flop: each player's current run of identical coin results. */
  flopStreak = {};
  /** Flop: game-milliseconds of block each player has left. */
  blockMs = {};
  blockLoops = /* @__PURE__ */ new Set();
  /** Subs: coin flips counted across all players, and the swap window's state. */
  rollCount = 0;
  subsDue = false;
  subsOn = false;
  subsLauncher = false;
  subsWindowId = 0;
  subsLeftMs = 0;
  subsTotalMs = 0;
  subsPairs = [];
  subsOffer = {};
  subsWant = {};
  subsReady = {};
  subsNote = {};
  /** True from the moment a player commits to an action until it finishes; Subs waits for everyone to be out of one. */
  inAction = {};
  timeScale;
  // Match state
  gid = 0;
  over = false;
  winnerTeam = null;
  winnerId = null;
  turnPlayerId = "";
  order = [];
  matchPlayers = {};
  pos = {};
  hands = {};
  trophies = {};
  busy = {};
  drawing = {};
  piles;
  spinSeq = 0;
  promptSeq = 0;
  dockByPlayer = {};
  legalMovesByPlayer = {};
  requests = {};
  /** Keyed by who owes a card back. */
  swaps = {};
  tilePromptIdByPlayer = {};
  pickModeByPlayer = {};
  idleByPlayer = {};
  /** Requester -> the teammate they asked to trade with. */
  tradeReqByPlayer = {};
  runCardPickByPlayer = {};
  pendingDock = {};
  pendingTile = {};
  pendingCard = {};
  pendingTradeResp = {};
  constructor(host, opts = {}) {
    this.host = host;
    this.rollMs = opts.rollMs ?? 680;
    this.timeScale = opts.timeScale ?? 1;
  }
  // ---- Public API -----------------------------------------------------------------------
  get isOver() {
    return this.over;
  }
  get isActive() {
    return this.active;
  }
  setDifficulty(dif) {
    this.dif = dif;
  }
  setPlayerColor(playerId, color) {
    const target = this.matchPlayers[playerId];
    if (!target || target.color === color) return;
    const prevColor = target.color;
    const clashCpu = this.order.find(
      (id) => id !== playerId && !this.matchPlayers[id]?.human && this.matchPlayers[id]?.color === color
    );
    target.color = color;
    if (clashCpu && this.matchPlayers[clashCpu]) {
      const used = this.order.filter((id) => id !== clashCpu).map((id) => this.matchPlayers[id].color);
      this.matchPlayers[clashCpu].color = !used.includes(prevColor) ? prevColor : pickTeamColor(this.matchPlayers[clashCpu].team, used);
    }
    this.emit();
  }
  setPaused(paused) {
    this.paused = paused;
  }
  /** Abandon the running match; in-flight flows exit on their next tick. */
  stop() {
    this.gid += 1;
    this.active = false;
    this.paused = false;
    this.cancelAllPrompts();
  }
  humanIds() {
    return this.order.filter((id) => this.matchPlayers[id]?.human);
  }
  /** A human's connection dropped: grey them out, stop idle actions, and resolve any active prompts quickly. */
  playerDisconnected(playerId) {
    this.settleSwapsFor(playerId);
    if (this.idleByPlayer[playerId] && this.pendingDock[playerId]) {
      const pd = this.pendingDock[playerId];
      this.pendingDock[playerId] = null;
      this.idleByPlayer[playerId] = false;
      this.clearPromptFallback(playerId);
      pd.resolve("offline");
    } else {
      this.schedulePromptFallback(playerId);
    }
    this.refreshTilePrompts();
    this.emit();
  }
  playerReconnected(playerId) {
    this.clearPromptFallback(playerId);
    this.refreshTilePrompts();
    this.emit();
  }
  /** A human left for good mid-match: a CPU takes over their seat. */
  convertToCpu(playerId) {
    const m = this.matchPlayers[playerId];
    if (!m) return;
    this.settleSwapsFor(playerId);
    m.human = false;
    m.n = "CPU";
    m.f = "CPU";
    this.levels[playerId] = "med";
    this.clearPromptFallback(playerId);
    this.resolveDisconnectedAsBot(playerId);
    this.refreshTilePrompts();
    this.emit();
  }
  boardPlayers() {
    const out = {};
    for (const id of this.order) {
      const m = this.matchPlayers[id];
      if (!m) continue;
      out[id] = { ...m, connected: this.host.isConnected(id) };
    }
    return out;
  }
  refreshTilePrompts() {
    const bp = this.boardPlayers();
    for (const id of Object.keys(this.pendingTile)) {
      const pt = this.pendingTile[id];
      if (!pt) continue;
      const legal = getLegalMoves(id, pt.range, bp, this.order, this.pos, this.trophies, this.busy, this.mods.portals);
      pt.legal = legal;
      this.legalMovesByPlayer[id] = legal;
      if (!legal.length) {
        this.pendingTile[id] = null;
        this.tilePromptIdByPlayer[id] = void 0;
        this.clearPromptFallback(id);
        pt.resolve(null);
      }
    }
  }
  publicState() {
    const { code, hostId } = this.host.meta();
    const players = {};
    for (const id of this.order) {
      const m = this.matchPlayers[id];
      if (!m) continue;
      players[id] = { ...m, connected: this.host.isConnected(id), handCount: (this.hands[id] || []).length };
    }
    return {
      code,
      hostId,
      live: this.pace === "Live",
      dif: this.dif,
      mods: this.mods,
      over: this.over,
      winnerTeam: this.winnerTeam,
      winnerId: this.winnerId,
      turnPlayerId: this.turnPlayerId,
      order: this.order,
      players,
      pos: { ...this.pos },
      trophies: { ...this.trophies }
    };
  }
  privateState(id) {
    return {
      myId: id,
      myTeam: this.matchPlayers[id]?.team ?? "B",
      hand: this.hands[id] || [],
      legalMoves: this.over ? [] : this.legalMovesByPlayer[id] || [],
      tilePromptId: this.over ? void 0 : this.tilePromptIdByPlayer[id],
      team: {
        requests: this.requests[id] || [],
        mates: Object.fromEntries(this.teammates(id).map((m) => [m, this.wants(m)])),
        owe: this.swaps[id] || null,
        waitingOn: Object.keys(this.swaps).find((p) => this.swaps[p].toId === id) || null
      },
      dock: this.over && this.finalDock[id] || this.dockByPlayer[id] || { kind: "message", big: "Score", sub: "" },
      pickMode: this.over ? null : this.pickModeByPlayer[id] || null,
      subs: this.over ? null : this.subsViewFor(id),
      idle: this.over ? false : !!this.idleByPlayer[id]
    };
  }
  /**
   * Request a state push. Many engine steps change state several times in one synchronous run
   * (play a card, draw up, set the dock message...), so pushes are coalesced into a single
   * `stateChanged()` per tick. State is read when it flushes, so nothing is ever stale.
   */
  emit() {
    this.refreshTilePrompts();
    if (!this.active || this.emitQueued) return;
    this.emitQueued = true;
    queueMicrotask(() => {
      this.emitQueued = false;
      if (this.active) this.host.stateChanged();
    });
  }
  /** Player input (game:* messages). Callers must already have validated the payload shape. */
  handle(playerId, msg) {
    const acts = msg.type === "game:dockPick" || msg.type === "game:tilePick" || msg.type === "game:playRunCard";
    if (acts && this.swapping(playerId)) {
      this.host.toast(playerId, "Finish the card swap first");
      return;
    }
    switch (msg.type) {
      case "game:dockPick": {
        const p = this.pendingDock[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        this.pendingDock[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve(msg.value);
        return;
      }
      case "game:tilePick": {
        const p = this.pendingTile[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        if (!p.legal.includes(msg.tileKey)) return;
        this.pendingTile[playerId] = null;
        this.legalMovesByPlayer[playerId] = [];
        this.tilePromptIdByPlayer[playerId] = void 0;
        this.clearPromptFallback(playerId);
        p.resolve(msg.tileKey);
        return;
      }
      case "game:cardPick": {
        const p = this.pendingCard[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        const hand = this.hands[playerId] || [];
        const picked = [];
        for (const id of msg.cardIds) {
          const found = hand.find((c) => c.id === id && !picked.includes(c));
          if (!found) return;
          picked.push(found);
        }
        if (p.kind === "discard") {
          if (picked.length !== 1) return;
        } else if (p.kind === "challengePick") {
          if (picked.length < 1 || picked.length > 2) return;
          const role = p.role;
          const primary = picked.find((c) => canPlayRole(c, role));
          if (!primary) return;
          const rest = picked.filter((c) => c !== primary);
          if (rest.length > 0 && (rest.length > 1 || rest[0].t !== "en" || this.noEnergy(playerId))) return;
        } else if (p.kind === "tradeOffer") {
          if (picked.length === 0) {
            this.pendingCard[playerId] = null;
            this.pickModeByPlayer[playerId] = null;
            this.clearPromptFallback(playerId);
            p.resolve(null);
            return;
          }
          if (picked.length !== 1) return;
        }
        this.pendingCard[playerId] = null;
        this.pickModeByPlayer[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve(picked);
        return;
      }
      case "game:playRunCard": {
        if (!this.active || this.over) return;
        if (!this.idleByPlayer[playerId] || this.busy[playerId]) {
          this.host.toast(playerId, "Play Run cards between moves");
          return;
        }
        const pd = this.pendingDock[playerId];
        if (!pd) return;
        const hand = this.hands[playerId] || [];
        const card = msg.cardId !== void 0 ? hand.find((c) => c.id === msg.cardId && c.t === "run") : firstOfType(hand, "run");
        if (!card) return;
        const twoMoves = getLegalMoves(
          playerId,
          2,
          this.boardPlayers(),
          this.order,
          this.pos,
          this.trophies,
          this.busy,
          this.mods.portals
        );
        if (!twoMoves.length) {
          this.host.toast(playerId, "No legal moves");
          return;
        }
        this.runCardPickByPlayer[playerId] = card;
        this.pendingDock[playerId] = null;
        this.clearPromptFallback(playerId);
        pd.resolve("r");
        return;
      }
      case "game:request": {
        if (!this.active || this.over || !this.teammates(playerId).length) return;
        this.requests[playerId] = [...new Set(msg.cardTypes)].slice(0, MAX_REQUESTS);
        this.emit();
        this.cpuHelp();
        return;
      }
      case "game:send": {
        if (!this.active || this.over) return;
        const card = (this.hands[playerId] || []).find((c) => c.id === msg.cardId);
        if (!card || !this.teammates(playerId).includes(msg.toId)) return;
        if (!this.wants(msg.toId).includes(card.t)) return;
        if (!this.giveCard(playerId, msg.toId, card)) this.host.toast(playerId, "Not right now. Try again in a moment");
        return;
      }
      case "game:sendBack": {
        const swap = this.swaps[playerId];
        const card = (this.hands[playerId] || []).find((c) => c.id === msg.cardId);
        if (!this.active || this.over || !swap || !card || card.id === swap.gotCardId) return;
        if (this.busy[playerId] || this.pickModeByPlayer[playerId]) return;
        this.payBack(playerId, card);
        return;
      }
      case "game:subsOffer":
        this.subsSetOffer(playerId, msg.cardIds);
        return;
      case "game:subsWant":
        this.subsSetWant(playerId, msg.cardIds);
        return;
      case "game:subsReady":
        this.subsSetReady(playerId, msg.ready);
        return;
      case "game:tradeRespond": {
        const p = this.pendingTradeResp[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        if (!msg.accept) {
          this.pendingTradeResp[playerId] = null;
          this.pickModeByPlayer[playerId] = null;
          this.clearPromptFallback(playerId);
          p.resolve({ accept: false, cards: [] });
          return;
        }
        const hand = this.hands[playerId] || [];
        const picked = [];
        for (const id of msg.cardIds) {
          const found = hand.find((c) => c.id === id && !picked.includes(c));
          if (!found) return;
          picked.push(found);
        }
        if (picked.length !== p.requiredCount) return;
        this.pendingTradeResp[playerId] = null;
        this.pickModeByPlayer[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve({ accept: true, cards: picked });
        return;
      }
    }
  }
  nextPromptId() {
    this.promptSeq += 1;
    return `pr_${this.gid}_${this.promptSeq}`;
  }
  pendingsOf(playerId) {
    return [
      this.pendingDock[playerId],
      this.pendingTile[playerId],
      this.pendingCard[playerId],
      this.pendingTradeResp[playerId]
    ].filter((p) => Boolean(p));
  }
  clearPromptFallback(playerId) {
    for (const p of this.pendingsOf(playerId)) {
      if (p.fallbackTimer) clearTimeout(p.fallbackTimer);
      p.fallbackTimer = void 0;
    }
  }
  schedulePromptFallback(playerId) {
    this.clearPromptFallback(playerId);
    for (const p of this.pendingsOf(playerId)) {
      p.fallbackTimer = setTimeout(() => {
        if (this.pendingsOf(playerId).includes(p)) this.resolveDisconnectedAsBot(playerId);
      }, OFFLINE_PROMPT_FALLBACK_MS);
    }
  }
  resolveDisconnectedAsBot(playerId) {
    const d = this.pendingDock[playerId];
    if (d) {
      this.pendingDock[playerId] = null;
      if (this.idleByPlayer[playerId]) {
        this.idleByPlayer[playerId] = false;
        d.resolve("offline");
      } else {
        d.resolve("n");
      }
    }
    const t = this.pendingTile[playerId];
    if (t) {
      this.pendingTile[playerId] = null;
      this.legalMovesByPlayer[playerId] = [];
      this.tilePromptIdByPlayer[playerId] = void 0;
      const pick = t.legal.length ? botChooseMove(
        playerId,
        t.legal,
        this.boardPlayers(),
        this.order,
        this.pos,
        this.trophies,
        this.busy,
        this.dif,
        this.hands[playerId],
        this.mods.portals,
        (p, tile) => this.noEnergy(p, tile)
      ) : null;
      t.resolve(pick);
    }
    const c = this.pendingCard[playerId];
    if (c) {
      this.pendingCard[playerId] = null;
      this.pickModeByPlayer[playerId] = null;
      if (c.kind === "discard") {
        const hand = this.hands[playerId] || [];
        c.resolve(hand.length ? [hand[0]] : null);
      } else if (c.kind === "challengePick" && c.role) {
        const picked = aiPickCombo(this.challengeHand(playerId), c.role, this.levels[playerId]);
        c.resolve(picked ? picked.e ? [picked.p, picked.e] : [picked.p] : null);
      } else {
        c.resolve(null);
      }
    }
    const tr = this.pendingTradeResp[playerId];
    if (tr) {
      this.pendingTradeResp[playerId] = null;
      this.pickModeByPlayer[playerId] = null;
      tr.resolve({ accept: false, cards: [] });
    }
  }
  cancelPlayerPrompts(playerId) {
    this.clearPromptFallback(playerId);
    this.pendingDock[playerId]?.cancel();
    this.pendingDock[playerId] = null;
    this.pendingTile[playerId]?.cancel();
    this.pendingTile[playerId] = null;
    this.pendingCard[playerId]?.cancel();
    this.pendingCard[playerId] = null;
    this.pendingTradeResp[playerId]?.cancel();
    this.pendingTradeResp[playerId] = null;
    this.legalMovesByPlayer[playerId] = [];
    this.tilePromptIdByPlayer[playerId] = void 0;
    this.pickModeByPlayer[playerId] = null;
    this.idleByPlayer[playerId] = false;
  }
  cancelAllPrompts() {
    for (const id of Object.keys(this.pendingDock)) this.cancelPlayerPrompts(id);
  }
  sleep(ms, g) {
    return new Promise((resolve, reject) => {
      const wait = () => {
        if (g !== this.gid) reject(new Error("stale"));
        else if (this.paused) setTimeout(wait, 100);
        else resolve();
      };
      setTimeout(wait, ms * this.timeScale);
    });
  }
  startChallengeTimer(ms, g, onExpire) {
    let remaining = Math.max(0, ms * this.timeScale);
    let stopped = false;
    let lastTick = Date.now();
    const step = Math.min(100, Math.max(20, Math.round(remaining / 10)));
    const iv = setInterval(() => {
      if (stopped || g !== this.gid || !this.active) {
        clearInterval(iv);
        return;
      }
      const now = Date.now();
      const dt = now - lastTick;
      lastTick = now;
      if (this.paused) return;
      remaining = Math.max(0, remaining - dt);
      if (remaining <= 0) {
        stopped = true;
        clearInterval(iv);
        onExpire();
      }
    }, step);
    return {
      cancel: () => {
        if (stopped) return;
        stopped = true;
        clearInterval(iv);
      },
      remainingMs: () => this.timeScale > 0 ? Math.ceil(remaining / this.timeScale) : 0
    };
  }
  /** Dread: would player `p` be barred from Energy in a Challenge on `tile`? */
  noEnergy(p, tile = this.pos[p]) {
    return this.mods.dread && dreadBlocks(this.teamOf(p), tile, this.mods.dreadZoneIdx);
  }
  /** The cards `p` can actually put into a Challenge on `tile`. */
  challengeHand(p, tile) {
    const hand = this.hands[p] || [];
    return this.noEnergy(p, tile) ? hand.filter((c) => c.t !== "en") : hand;
  }
  teamOf(p) {
    return this.matchPlayers[p].team;
  }
  drawCard(p) {
    return this.piles.draw(this.teamOf(p));
  }
  discard(p, c) {
    this.piles.discard(this.teamOf(p), c);
  }
  /** Does any opponent of `w` hold all 3 trophies (and so threaten to score)? */
  foeHasThreat(w) {
    const team = this.teamOf(w);
    return this.order.some((e) => this.teamOf(e) !== team && this.trophies[e] >= 3);
  }
  drawUp(p) {
    let drew = false;
    const size = 5 + (this.swaps[p] ? 1 : 0) - (Object.values(this.swaps).some((s) => s.toId === p) ? 1 : 0);
    while ((this.hands[p] || []).length < size) {
      const c = this.drawCard(p);
      if (!c) break;
      this.hands[p].push(c);
      drew = true;
    }
    if (drew) this.emit();
  }
  useCard(p, c, emit = true) {
    this.hands[p] = this.hands[p].filter((x) => x !== c);
    this.discard(p, c);
    if (emit) this.emit();
  }
  setPlayerMsg(playerId, big, sub, tone = "", opts) {
    this.dockByPlayer[playerId] = {
      kind: "message",
      big,
      sub,
      tone,
      ...opts?.cards?.length ? { cards: opts.cards } : void 0,
      ...opts?.subDelayMs !== void 0 ? { subDelayMs: opts.subDelayMs, subKey: opts.subKey } : void 0,
      ...opts?.timerMs !== void 0 ? { timerMs: opts.timerMs, timerKey: opts.timerKey } : void 0
    };
    this.emit();
  }
  askDockPrompt(playerId, big, sub, tone, opts, timer) {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: "message",
        big,
        sub,
        tone,
        promptId,
        ...timer?.cards?.length ? { cards: timer.cards } : void 0,
        ...timer?.timerMs !== void 0 ? { timerMs: timer.timerMs, timerKey: timer.timerKey || promptId } : void 0,
        buttons: opts.map(([label, value], i) => ({ label, value, alt: i > 0 }))
      };
      this.pendingDock[playerId] = {
        promptId,
        resolve,
        cancel: () => resolve("lock")
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }
  pickTilePrompt(playerId, legal, range) {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.legalMovesByPlayer[playerId] = legal;
      this.tilePromptIdByPlayer[playerId] = promptId;
      this.pendingTile[playerId] = {
        promptId,
        range,
        legal,
        resolve,
        cancel: () => resolve(null)
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }
  pickDiscardPrompt(playerId, sub = "You drew a card \xB7 tap one to discard") {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: "message",
        big: "Card",
        sub,
        ...this.pace === "Live" ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: promptId } : void 0,
        tone: "card"
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: "discard" };
      this.pendingCard[playerId] = {
        promptId,
        kind: "discard",
        resolve: (cards) => resolve(cards?.[0] || null),
        cancel: () => resolve(null)
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }
  pickChallengeCardsPrompt(playerId, role, timer) {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      const noEnergy = this.noEnergy(playerId);
      const need = role === "atk" ? "an Attack" : "a Defense";
      this.dockByPlayer[playerId] = {
        kind: "message",
        big: role === "atk" ? "Attack" : "Defend",
        sub: noEnergy ? `Dread: no Energy. Pick ${need} or Midfielder card` : `Pick ${need} or Midfielder card, plus an optional Energy`,
        // The Dread notice shows at once: it explains why Energy cards can't be picked.
        ...this.pace === "Live" && !noEnergy ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: promptId } : void 0,
        tone: role,
        ...timer?.timerMs !== void 0 ? { timerMs: timer.timerMs, timerKey: timer.timerKey || promptId } : void 0
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: "challengePick", role, noEnergy };
      this.pendingCard[playerId] = {
        promptId,
        kind: "challengePick",
        role,
        resolve: (cards) => {
          if (!cards || !cards.length) return resolve(null);
          const p = cards.find((c) => canPlayRole(c, role));
          if (!p) return resolve(null);
          const e = noEnergy ? null : cards.find((c) => c !== p && c.t === "en") || null;
          resolve({ p, e });
        },
        cancel: () => resolve(null)
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }
  pickTradeOfferPrompt(playerId) {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: "message",
        big: "Trade",
        sub: "Tap a card to offer your teammate",
        ...this.pace === "Live" ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: promptId } : void 0,
        tone: "ch"
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: "tradeOffer" };
      this.pendingCard[playerId] = {
        promptId,
        kind: "tradeOffer",
        resolve,
        cancel: () => resolve(null)
      };
      this.emit();
    });
  }
  askTradeRespondPrompt(mateId, fromName, offeredCards) {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      const requiredCount = offeredCards.length;
      this.dockByPlayer[mateId] = {
        kind: "message",
        big: `${fromName} offers`,
        sub: "Select a card in hand to trade back",
        cards: offeredCards,
        tone: "ch"
      };
      this.pickModeByPlayer[mateId] = {
        promptId,
        kind: "tradeRespond",
        requiredCount,
        fromName
      };
      this.pendingTradeResp[mateId] = {
        promptId,
        requiredCount,
        resolve,
        cancel: () => resolve({ accept: false, cards: [] })
      };
      if (!this.host.isConnected(mateId)) this.schedulePromptFallback(mateId);
      this.emit();
    });
  }
  /** Spaces a coin RUN moves: 1, or up to 2 with Burst. */
  coinRunRange() {
    return this.mods.burst ? 2 : 1;
  }
  /** Equalizer: each player's own flips go Run, Card, Run, Card. The roll still plays out; only the result is fixed. */
  equalizerFlip(w) {
    const out = this.eqNext[w] ?? "RUN";
    this.eqNext[w] = out === "RUN" ? "CARD" : "RUN";
    return out;
  }
  /** What the Equalizer will give this player next, for the flip prompt. Empty when the modifier is off. */
  equalizerHint(w) {
    if (!this.mods.equalizer) return "";
    return `Next: ${(this.eqNext[w] ?? "RUN") === "RUN" ? "Run" : "Card"}`;
  }
  async spinCoin(w, g) {
    await this.waitSwap(w, g);
    const out = this.mods.equalizer ? this.equalizerFlip(w) : coinFlip(pRun(this.mods));
    const rollMs = Math.max(1, Math.round(this.rollMs * rollFactor(this.mods)));
    const isHuman = this.matchPlayers[w].human;
    const cols = ["#7ed957", "#ff3131", "#fddc5c", "#38b6ff"];
    if (isHuman) {
      this.spinSeq += 1;
      this.dockByPlayer[w] = { kind: "coin", outcome: out, spinKey: this.spinSeq };
      this.emit();
    } else if (this.pace === "Turns") {
      for (const id of this.humanIds()) {
        this.dockByPlayer[id] = { kind: "message", big: `${this.matchPlayers[w].f} flips\u2026`, sub: "Watch its name" };
      }
      this.emit();
    }
    const steps = [0, 0.11, 0.27, 0.51, 0.84];
    for (let i = 0; i < steps.length; i++) {
      const waitMs = i === 0 ? 25 : Math.round((steps[i] - steps[i - 1]) * rollMs);
      await this.sleep(waitMs, g);
      if (this.busy[w] || this.over) break;
      for (const id of this.humanIds()) {
        if (id !== w) this.host.chipFlash(id, { playerId: w, color: cols[i % 4], durationMs: 140 });
      }
    }
    const remaining = Math.max(50, Math.round((1 - steps[steps.length - 1]) * rollMs));
    await this.sleep(remaining, g);
    const endColor = out === "RUN" ? "#5ec164" : "#ff3131";
    for (const id of this.humanIds()) {
      if (id !== w) this.host.chipFlash(id, { playerId: w, color: endColor, label: out, durationMs: 1200 });
    }
    this.recordFlop(w, out, g);
    this.recordRoll(g);
    return out;
  }
  sendCorner(p) {
    const others = this.order.filter((q) => q !== p).map((q) => this.pos[q]);
    this.pos[p] = pickRandom(returnTiles(this.matchPlayers[p].team, others));
  }
  winGame(w) {
    if (this.over) return;
    this.over = true;
    this.winnerId = w;
    this.winnerTeam = this.matchPlayers[w].team;
    for (const id of this.humanIds()) {
      const onWinningTeam = this.matchPlayers[id].team === this.winnerTeam;
      this.host.sound(id, onWinningTeam ? "win" : "lose");
      if (onWinningTeam) this.host.confetti(id);
      const big = w === id ? "You score!" : onWinningTeam ? "Your team scores!" : `${this.matchPlayers[w].f} scores`;
      const sub = onWinningTeam ? "Your team wins the game" : "Better luck next time";
      this.dockByPlayer[id] = {
        kind: "message",
        big,
        sub,
        tone: onWinningTeam ? "run" : "card"
      };
      this.finalDock[id] = this.dockByPlayer[id];
    }
    this.cancelAllPrompts();
    this.emit();
  }
  /** Show each side of a Challenge its own message (and a neutral one to everyone else in Turns pace). */
  challengeSay(ctx, fn) {
    if (this.over) return;
    const { att, def, both, humans } = ctx;
    for (const id of humans) {
      const other = id === att ? def : att;
      this.dockByPlayer[id] = { kind: "message", ...fn(id, other) };
    }
    if (this.pace === "Turns") {
      for (const id of this.humanIds()) {
        if (!both.includes(id)) {
          this.dockByPlayer[id] = {
            kind: "message",
            big: `${this.matchPlayers[att].f} vs ${this.matchPlayers[def].f}`,
            sub: "Challenge in progress",
            tone: "ch"
          };
        }
      }
    }
    this.emit();
  }
  /** A Challenge: reactions (Yellow/Red) -> card picks -> reveal -> optional tie-break -> trophy. */
  async runChallenge(att, def, g) {
    this.cancelSwapsFor(att);
    this.cancelSwapsFor(def);
    this.busy[att] = true;
    this.busy[def] = true;
    this.cancelPlayerPrompts(att);
    this.cancelPlayerPrompts(def);
    const both = [att, def];
    const ctx = {
      att,
      def,
      both,
      humans: both.filter((id) => this.matchPlayers[id]?.human),
      g,
      role: { [att]: "atk", [def]: "def" }
    };
    try {
      await this.sleep(320, g);
      this.challengeSay(ctx, (id) => ({
        big: "Challenge!",
        sub: `${att === id ? "You attack " : `${this.matchPlayers[att].f} attacks `}${def === id ? "you" : this.matchPlayers[def].f}`,
        tone: "ch"
      }));
      for (const id of ctx.humans) this.host.sound(id, "beepLow");
      await this.sleep(ctx.humans.length ? 850 : 550, g);
      if (await this.challengeReactions(ctx) === "kamikaze") return;
      if (this.over) return;
      const sel = await this.challengePicks(ctx);
      if (this.over) return;
      let winner = await this.challengeCompare(ctx, sel);
      if (this.over) return;
      if (!winner) winner = await this.challengeTieBreak(ctx);
      if (this.over) return;
      await this.challengeAward(ctx, winner);
    } finally {
      this.busy[att] = false;
      this.busy[def] = false;
    }
  }
  /** Players may flip roles (Yellow) or blow everything up (Red) before cards are chosen. */
  async challengeReactions(ctx) {
    const { att, def, both, humans: humanParticipants, g, role } = ctx;
    const sayParticipants = (fn) => this.challengeSay(ctx, fn);
    let cur = att;
    let passes = 0;
    while (passes < 2) {
      const o = cur === att ? def : att;
      const y = firstOfType(this.hands[cur], "yel");
      const r = firstOfType(this.hands[cur], "red");
      let act = "n";
      if (this.matchPlayers[cur].human && this.host.isConnected(cur)) {
        if (y || r) {
          const yrKey = `yr_${g}_${++this.promptSeq}`;
          if (this.matchPlayers[o].human && this.host.isConnected(o)) {
            this.setPlayerMsg(o, "Before the countdown", `Waiting for ${this.matchPlayers[cur].f}\u2026`, "ch", {
              timerMs: CHALLENGE_TIMER_MS,
              timerKey: yrKey
            });
          }
          const op = [];
          if (y) op.push([this.pace === "Live" ? "Yellow" : "Yellow \xB7 reverse", "y"]);
          if (r) op.push([this.pace === "Live" ? "Red" : "Red \xB7 kamikaze", "r"]);
          op.push(["Play cards", "n"]);
          const yrTimer = this.startChallengeTimer(CHALLENGE_TIMER_MS, g, () => {
            const pd = this.pendingDock[cur];
            if (!pd) return;
            this.pendingDock[cur] = null;
            this.clearPromptFallback(cur);
            pd.resolve("n");
          });
          try {
            act = await this.askDockPrompt(
              cur,
              "Before the countdown",
              `You are ${role[cur] === "atk" ? "attacking" : "defending"}`,
              role[cur],
              op,
              { timerMs: CHALLENGE_TIMER_MS, timerKey: yrKey }
            );
          } finally {
            yrTimer.cancel();
          }
        }
      } else if (!this.matchPlayers[cur].human) {
        act = botReact(cur, o, role, { ...this.hands, [cur]: this.challengeHand(cur) }, this.trophies, this.matchPlayers, this.levels[cur]);
      } else {
        act = "n";
      }
      if (act === "y" && !y) act = "n";
      if (act === "r" && !r) act = "n";
      if (act === "y" && y) {
        this.useCard(cur, y);
        const tmp = role[att];
        role[att] = role[def];
        role[def] = tmp;
        for (const id of humanParticipants) {
          this.host.sound(id, "beepHigh");
        }
        sayParticipants((id) => ({
          big: "Yellow card",
          sub: `${cur === id ? "You" : this.matchPlayers[cur].f} reversed the roles \xB7 you now ${role[id] === "atk" ? "attack" : "defend"}`,
          tone: "yel"
        }));
        await this.sleep(humanParticipants.length ? 1e3 : 650, g);
        passes = 0;
      } else if (act === "r" && r) {
        this.useCard(cur, r);
        for (const id of humanParticipants) {
          this.host.sound(id, "boom");
        }
        sayParticipants(() => ({
          big: "Red card",
          sub: "Kamikaze! Both hands are discarded. No trophy.",
          tone: "card"
        }));
        await this.sleep(humanParticipants.length ? 1450 : 760, g);
        both.forEach((p) => {
          this.hands[p].forEach((c) => this.discard(p, c));
          this.hands[p] = [];
          this.sendCorner(p);
        });
        both.forEach((p) => this.drawUp(p));
        return "kamikaze";
      } else {
        passes += 1;
      }
      cur = o;
    }
    return "proceed";
  }
  /** Both sides choose cards at once (humans against a shared timer; CPUs instantly). */
  async challengePicks(ctx) {
    const { att, def, both, humans: humanParticipants, g, role } = ctx;
    const sel = {};
    const pickKey = `chp_${g}_${++this.promptSeq}`;
    const pickTimer = humanParticipants.length ? this.startChallengeTimer(CHALLENGE_TIMER_MS, g, () => {
      for (const p of both) {
        const pending = this.pendingCard[p];
        if (!this.matchPlayers[p].human || !pending || pending.kind !== "challengePick") continue;
        this.pendingCard[p] = null;
        this.pickModeByPlayer[p] = null;
        this.clearPromptFallback(p);
        const playable = (this.hands[p] || []).filter((c) => canPlayRole(c, role[p]));
        const randCard = playable.length ? pickRandom(playable) : null;
        if (randCard) this.host.toast(p, "Time up \xB7 random card played");
        pending.resolve(randCard ? [randCard] : null);
      }
    }) : null;
    try {
      await Promise.all(
        both.map(async (p) => {
          if (this.matchPlayers[p].human && this.host.isConnected(p)) {
            const canPlay = this.hands[p].some((c) => canPlayRole(c, role[p]));
            if (!canPlay) {
              sel[p] = null;
              const other2 = p === att ? def : att;
              if (this.matchPlayers[other2].human && this.host.isConnected(other2)) {
                this.setPlayerMsg(p, "No playable card", `Waiting for ${this.matchPlayers[other2].f}\u2026`, "ch", {
                  timerMs: pickTimer ? pickTimer.remainingMs() : CHALLENGE_TIMER_MS,
                  timerKey: pickKey
                });
              }
              return;
            }
            const picked = await this.pickChallengeCardsPrompt(p, role[p], {
              timerMs: CHALLENGE_TIMER_MS,
              timerKey: pickKey
            });
            sel[p] = picked;
            const other = p === att ? def : att;
            if (this.matchPlayers[other].human && this.host.isConnected(other) && sel[other] === void 0) {
              this.setPlayerMsg(p, "Locked in", `Waiting for ${this.matchPlayers[other].f}\u2026`, "ch", {
                timerMs: pickTimer ? pickTimer.remainingMs() : 0,
                timerKey: pickKey
              });
            }
          } else {
            const picked = aiPickCombo(this.challengeHand(p), role[p], this.levels[p]);
            sel[p] = picked ? { p: picked.p, e: picked.e } : null;
          }
        })
      );
    } finally {
      pickTimer?.cancel();
    }
    return sel;
  }
  /** Compare picks. Returns the winner, or null when it's a tie or both sides forfeited. */
  async challengeCompare(ctx, sel) {
    const { att, def, both, humans: humanParticipants, g, role } = ctx;
    const sayParticipants = (fn) => this.challengeSay(ctx, fn);
    let winner = null;
    if (!sel[att] && !sel[def]) {
      sayParticipants(() => ({ big: "Both forfeit", sub: "Settled by a tie-break", tone: "ch" }));
      await this.sleep(humanParticipants.length ? 1100 : 500, g);
    } else if (!sel[att] || !sel[def]) {
      const lp = !sel[att] ? att : def;
      winner = lp === att ? def : att;
      sayParticipants((id) => ({
        big: "Forfeit",
        sub: `${lp === id ? "You have no " : `${this.matchPlayers[lp].f} has no `}${role[lp] === "atk" ? "Attack" : "Defense"} or Midfielder card`,
        tone: winner === id ? "run" : "card"
      }));
      await this.sleep(humanParticipants.length ? 1450 : 640, g);
    } else {
      if (humanParticipants.length) {
        for (let n = 3; n > 0; n--) {
          for (const id of humanParticipants) {
            this.dockByPlayer[id] = { kind: "countdown", count: n };
            this.host.sound(id, "cdTick");
          }
          this.emit();
          await this.sleep(550, g);
        }
        for (const id of humanParticipants) {
          this.dockByPlayer[id] = { kind: "message", big: "Go!", tone: "ch" };
          this.host.sound(id, "cdGo");
        }
        this.emit();
        await this.sleep(320, g);
      } else {
        await this.sleep(550, g);
      }
      const playedCards = {};
      const totals = {};
      both.forEach((p) => {
        const chosen = sel[p];
        playedCards[p] = chosen.e ? [chosen.p, chosen.e] : [chosen.p];
        totals[p] = calcTotal(chosen.p, chosen.e);
        playedCards[p].forEach((c) => {
          this.hands[p] = this.hands[p].filter((x) => x !== c);
          this.discard(p, c);
        });
      });
      if (humanParticipants.length) {
        for (const id of humanParticipants) {
          const other = id === att ? def : att;
          this.dockByPlayer[id] = {
            kind: "reveal",
            title: "Reveal",
            oppName: this.matchPlayers[other].f,
            oppCards: playedCards[other],
            oppTotal: totals[other],
            myCards: playedCards[id],
            myTotal: totals[id]
          };
        }
        this.emit();
        await this.sleep(2050, g);
      } else {
        this.emit();
      }
      winner = totals[att] > totals[def] ? att : totals[def] > totals[att] ? def : null;
    }
    return winner;
  }
  /** Highest drawn card wins; repeats until someone does. */
  async challengeTieBreak(ctx) {
    const { att, def, humans: humanParticipants, g } = ctx;
    let winner = null;
    let tieRounds = 0;
    while (!winner) {
      const a = this.piles.tieDraw(this.teamOf(att));
      const b = this.piles.tieDraw(this.teamOf(def));
      if (humanParticipants.length) {
        for (const id of humanParticipants) {
          const other = id === att ? def : att;
          const myCard = id === att ? a : b;
          const oppCard = id === att ? b : a;
          this.host.sound(id, "cdGo");
          this.dockByPlayer[id] = {
            kind: "reveal",
            title: "Tie-break \xB7 highest card wins",
            oppName: this.matchPlayers[other].f,
            oppCards: [oppCard],
            oppTotal: oppCard.r,
            myCards: [myCard],
            myTotal: myCard.r
          };
        }
        this.emit();
        await this.sleep(1800, g);
      } else {
        await this.sleep(640, g);
      }
      winner = a.r > b.r ? att : b.r > a.r ? def : null;
      if (!winner && ++tieRounds >= 8) winner = Math.random() < 0.5 ? att : def;
    }
    return winner;
  }
  async challengeAward(ctx, winner) {
    const { att, def, both, humans: humanParticipants, g } = ctx;
    const sayParticipants = (fn) => this.challengeSay(ctx, fn);
    const loser = winner === att ? def : att;
    this.trophies[winner] = Math.min(3, this.trophies[winner] + 1);
    this.sendCorner(loser);
    if (this.matchPlayers[winner].human) {
      this.host.sound(winner, "trophy");
    }
    if (humanParticipants.length) {
      sayParticipants((id) => ({
        big: winner === id ? "You win!" : `${this.matchPlayers[winner].f} wins`,
        sub: `Trophy flipped \xB7 ${winner === id ? this.matchPlayers[loser].f : "you"} ${winner === id ? "goes" : "go"} back to a corner`,
        tone: winner === id ? "run" : "card"
      }));
    }
    for (const id of this.humanIds()) {
      if (!both.includes(id)) this.host.toast(id, `${this.matchPlayers[winner].f} won a Challenge`);
    }
    this.emit();
    await this.sleep(humanParticipants.length ? 1450 : 760, g);
    this.drawUp(att);
    this.drawUp(def);
  }
  async moveFlow(w, range, isRun, g) {
    await this.waitSwap(w, g);
    const human = this.matchPlayers[w].human;
    if (!human) {
      await this.sleep(420, g);
      if (this.busy[w] || this.over) return;
    }
    let legal = getLegalMoves(w, range, this.boardPlayers(), this.order, this.pos, this.trophies, this.busy, this.mods.portals);
    if (!legal.length) {
      if (human) {
        this.setPlayerMsg(w, "No moves", "Nowhere to go");
        await this.sleep(760, g);
      }
      return;
    }
    let to = null;
    if (human) {
      const moveKey = `mv_${g}_${++this.promptSeq}`;
      this.setPlayerMsg(
        w,
        "Run",
        `Tap a glowing tile${range > 1 ? " (1 or 2 spaces)" : ""} \xB7 the outlined tile starts a Challenge`,
        "run",
        this.pace === "Live" ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: moveKey } : void 0
      );
      to = await this.pickTilePrompt(w, legal, range);
      if (!to || this.busy[w] || this.over) return;
    } else {
      to = botChooseMove(
        w,
        legal,
        this.boardPlayers(),
        this.order,
        this.pos,
        this.trophies,
        this.busy,
        this.dif,
        this.hands[w],
        this.mods.portals,
        (p, tile) => this.noEnergy(p, tile)
      );
      const tg = this.order.find((q) => q !== w && this.pos[q] === to);
      if (tg) {
        while (this.drawing[tg] && !this.busy[w] && !this.busy[tg]) await this.sleep(100, g);
      }
      if (this.busy[w] || this.over) return;
    }
    await this.waitSwap(w, g);
    legal = getLegalMoves(w, range, this.boardPlayers(), this.order, this.pos, this.trophies, this.busy, this.mods.portals);
    if (!to || !legal.includes(to)) return;
    this.pos[w] = to;
    if (human) this.host.sound(w, "move");
    this.emit();
    const goal = TILES[to]?.goal;
    if (goal && goal === (this.matchPlayers[w].team === "B" ? 1 : 2)) {
      await this.sleep(340, g);
      this.winGame(w);
      return;
    }
    if (isRun) this.drawUp(w);
    const defender = this.order.find(
      (q) => q !== w && this.pos[q] === to && this.matchPlayers[q].team !== this.matchPlayers[w].team && this.host.isConnected(q)
    );
    if (defender) {
      await this.runChallenge(w, defender, g);
      return;
    }
    if (!human) await this.sleep(340, g);
  }
  async cardFlow(w, g) {
    const want = this.mods.greed ? 2 : 1;
    let drawn = 0;
    for (let i = 0; i < want; i++) {
      const c = this.drawCard(w);
      if (!c) break;
      this.hands[w].push(c);
      drawn++;
    }
    if (!drawn) return;
    this.emit();
    if (this.matchPlayers[w].human) {
      this.drawing[w] = true;
      for (let i = 0; i < drawn; i++) {
        const sub = drawn === 1 ? "You drew a card \xB7 tap one to discard" : `Greed: you drew ${drawn} \xB7 tap a card to discard (${i + 1} of ${drawn})`;
        const picked = await this.pickDiscardPrompt(w, sub);
        if (!picked || this.busy[w] || this.over) break;
        this.useCard(w, picked, false);
      }
      this.drawing[w] = false;
    } else {
      for (let i = 0; i < drawn; i++) {
        const thr = this.foeHasThreat(w);
        const worst = this.hands[w].reduce((a, b) => cardScore(thr, b) < cardScore(thr, a) ? b : a);
        this.useCard(w, worst);
      }
      await this.sleep(420, g);
    }
  }
  async botAct(w, g) {
    const thr = this.foeHasThreat(w);
    const rc = firstOfType(this.hands[w], "run");
    const pr = Math.min(1, (thr ? 0.8 : this.trophies[w] >= 3 ? 0.7 : 0.3) * DIFFICULTY_CFG[this.levels[w]].run);
    const twoMoves = getLegalMoves(w, 2, this.boardPlayers(), this.order, this.pos, this.trophies, this.busy, this.mods.portals);
    if (rc && Math.random() < pr && twoMoves.length) {
      this.useCard(w, rc);
      for (const id of this.humanIds()) {
        this.host.chipFlash(id, { playerId: w, color: "", label: "RUN CARD", durationMs: 1200 });
      }
      await this.moveFlow(w, 2, true, g);
      return;
    }
    const out = await this.spinCoin(w, g);
    if (this.busy[w] || this.over) return;
    await this.sleep(210, g);
    if (this.busy[w] || this.over) return;
    if (out === "RUN") await this.moveFlow(w, this.coinRunRange(), false, g);
    else await this.cardFlow(w, g);
  }
  /** What `p` is asking for. A CPU asks for whichever Challenge role it can't currently play. */
  wants(p) {
    if (this.swaps[p]) return [];
    if (this.matchPlayers[p].human) return this.requests[p] || [];
    const has = (t) => (this.hands[p] || []).some((c) => c.t === t || c.t === "mid");
    return ["atk", "def"].filter((t) => !has(t));
  }
  /** May cards move between `a` and `b` this instant? */
  canSwap(a, b) {
    return [a, b].every(
      (p) => !this.busy[p] && !this.drawing[p] && (!this.matchPlayers[p].human || this.host.isConnected(p)) && // No second swap for anyone who is already part way through one.
      !this.swaps[p] && !Object.values(this.swaps).some((s) => s.toId === p)
    );
  }
  moveCard(from, to, card) {
    this.hands[from] = this.hands[from].filter((c) => c !== card);
    this.hands[to] = [...this.hands[to], card];
    this.emit();
  }
  giveCard(from, to, card) {
    if (!this.canSwap(from, to) || this.matchPlayers[from].human && this.pickModeByPlayer[from]) return false;
    const swap = { toId: from, gotCardId: card.id };
    this.swaps[to] = swap;
    delete this.requests[to];
    this.moveCard(from, to, card);
    this.host.toast(to, `${this.matchPlayers[from].n} sent you a card`);
    const g = this.gid;
    this.sleep(this.matchPlayers[to].human ? SEND_BACK_MS : CPU_HELP_MS, g).then(() => {
      if (this.swaps[to] === swap) this.settleSwap(to);
    }).catch(() => {
    });
    return true;
  }
  payBack(p, card) {
    const swap = this.swaps[p];
    delete this.swaps[p];
    this.moveCard(p, swap.toId, card);
  }
  /** Pay a pending swap back with the owing player's lowest card. */
  settleSwap(p) {
    const swap = this.swaps[p];
    if (!swap) return;
    const hand = this.hands[p] || [];
    const spare = hand.filter((c) => c.id !== swap.gotCardId);
    if (!spare.length) {
      delete this.swaps[p];
      return;
    }
    const threat = hand.some((c) => c.t === "atk" || c.t === "def" || c.t === "mid");
    this.payBack(p, argmin(spare, (c) => cardScore(threat, c)));
  }
  /** Settle every swap that `p` is either side of. */
  settleSwapsFor(p) {
    for (const [id, swap] of Object.entries(this.swaps)) if (id === p || swap.toId === p) this.settleSwap(id);
  }
  /** Undo every swap that `p` is either side of. */
  cancelSwapsFor(p) {
    for (const [owing, swap] of Object.entries(this.swaps)) {
      if (owing !== p && swap.toId !== p) continue;
      const card = (this.hands[owing] || []).find((c) => c.id === swap.gotCardId);
      if (!card) {
        this.settleSwap(owing);
        continue;
      }
      delete this.swaps[owing];
      this.moveCard(owing, swap.toId, card);
      for (const id of [owing, swap.toId]) {
        if (this.matchPlayers[id].human) this.host.toast(id, "Challenge! The card swap is cancelled");
      }
    }
  }
  /** CPU teammates answer requests, without giving up their only Attack or only Defense. */
  cpuHelp() {
    const g = this.gid;
    this.sleep(CPU_HELP_MS, g).then(() => {
      if (this.over) return;
      for (const to of this.order) {
        const need = this.wants(to);
        if (!need.length || !this.matchPlayers[to].human) continue;
        for (const from of this.teammates(to)) {
          if (this.matchPlayers[from].human) continue;
          const hand = this.hands[from] || [];
          const spare = hand.filter((c) => need.includes(c.t)).filter((c) => c.t !== "atk" && c.t !== "def" || hand.filter((x) => x.t === c.t || x.t === "mid").length > 1);
          if (spare.length && this.giveCard(from, to, argmin(spare, (c) => c.r))) break;
        }
      }
    }).catch(() => {
    });
  }
  /** Part way through a swap: holding six cards, or four. No flipping or moving until it's done, and a Challenge cancels it. */
  swapping(p) {
    return Boolean(this.swaps[p]) || Object.values(this.swaps).some((s) => s.toId === p);
  }
  async waitSwap(p, g) {
    while (this.swapping(p) && !this.over) await this.sleep(100, g);
  }
  teammates(p) {
    const team = this.matchPlayers[p]?.team;
    return this.order.filter((q) => q !== p && this.matchPlayers[q].team === team);
  }
  async tradeFlow(w, mate, g) {
    const offer = await this.pickTradeOfferPrompt(w);
    if (!offer || !offer.length || this.busy[w] || this.over) return;
    const offeredCard = offer[0];
    if (!this.hands[w]?.includes(offeredCard) || !(this.hands[mate]?.length > 0)) return;
    const out = [offeredCard];
    if (!this.matchPlayers[mate].human) {
      const mateThr = this.foeHasThreat(mate);
      const giveCard = this.hands[mate].slice().sort((a, b) => cardScore(mateThr, a) - cardScore(mateThr, b))[0];
      if (!giveCard) return;
      const ov = cardScore(mateThr, offeredCard);
      const gv = cardScore(mateThr, giveCard);
      if (ov + 0.2 < gv) {
        this.setPlayerMsg(w, "No deal", "Your teammate keeps their cards", "ch");
        await this.sleep(1100, g);
        return;
      }
      const confirm = await this.askDockPrompt(
        w,
        `${this.matchPlayers[mate].f} offers`,
        "Accept this trade?",
        "ch",
        [
          ["Decline", "decline"],
          ["Accept", "accept"]
        ],
        { cards: [giveCard] }
      );
      if (this.busy[w] || this.over) return;
      if (confirm !== "accept" || !this.hands[w].includes(offeredCard) || !this.hands[mate].includes(giveCard)) {
        this.setPlayerMsg(w, "No deal", "Trade declined", "ch");
        await this.sleep(950, g);
        return;
      }
      this.hands[w] = this.hands[w].filter((c) => c !== offeredCard).concat(giveCard);
      this.hands[mate] = this.hands[mate].filter((c) => c !== giveCard).concat(offeredCard);
      this.host.sound(w, "trophy");
      this.dockByPlayer[w] = { kind: "tradeResult", count: 1, received: [giveCard] };
      this.emit();
      await this.sleep(1300, g);
      return;
    }
    if (this.busy[mate] || this.pace === "Live" && !this.idleByPlayer[mate]) {
      this.setPlayerMsg(w, "Trade cancelled", `${this.matchPlayers[mate].f} is busy`, "ch");
      await this.sleep(1e3, g);
      return;
    }
    this.busy[mate] = true;
    this.cancelPlayerPrompts(mate);
    this.setPlayerMsg(w, "Offer sent", `Waiting for ${this.matchPlayers[mate].f}\u2026`, "ch", { cards: out });
    try {
      const resp = await this.askTradeRespondPrompt(mate, this.matchPlayers[w].f, out);
      if (this.busy[w] || this.over) return;
      if (!resp.accept || resp.cards.length !== 1) {
        this.setPlayerMsg(w, "No deal", `${this.matchPlayers[mate].f} declined`, "ch");
        await this.sleep(1e3, g);
        return;
      }
      const giveCard = resp.cards[0];
      if (!this.hands[mate].includes(giveCard) || !this.hands[w].includes(offeredCard)) {
        this.setPlayerMsg(w, "Trade cancelled", "Cards are no longer available", "ch");
        await this.sleep(950, g);
        return;
      }
      this.setPlayerMsg(mate, "Offer sent", `Waiting for ${this.matchPlayers[w].f}\u2026`, "ch", { cards: [giveCard] });
      const confirm = await this.askDockPrompt(
        w,
        `${this.matchPlayers[mate].f} offers`,
        "Accept this trade?",
        "ch",
        [
          ["Decline", "decline"],
          ["Accept", "accept"]
        ],
        { cards: [giveCard] }
      );
      if (this.busy[w] || this.over) return;
      if (confirm !== "accept" || !this.hands[w].includes(offeredCard) || !this.hands[mate].includes(giveCard)) {
        this.setPlayerMsg(w, "No deal", "You declined the trade", "ch");
        this.setPlayerMsg(mate, "No deal", `${this.matchPlayers[w].f} declined`, "ch");
        await this.sleep(1e3, g);
        return;
      }
      this.hands[w] = this.hands[w].filter((c) => c !== offeredCard).concat(giveCard);
      this.hands[mate] = this.hands[mate].filter((c) => c !== giveCard).concat(offeredCard);
      this.host.sound(w, "trophy");
      this.host.sound(mate, "trophy");
      this.dockByPlayer[w] = { kind: "tradeResult", count: 1, received: [giveCard] };
      this.dockByPlayer[mate] = { kind: "tradeResult", count: 1, received: [offeredCard] };
      this.emit();
      await this.sleep(1300, g);
    } finally {
      this.busy[mate] = false;
    }
  }
  /** The Run card a player chose to play (or their first one), removed from their hand. */
  takeRunCard(w) {
    const picked = this.runCardPickByPlayer[w];
    this.runCardPickByPlayer[w] = void 0;
    const card = (picked && this.hands[w]?.includes(picked) ? picked : void 0) ?? firstOfType(this.hands[w], "run");
    if (card) this.useCard(w, card);
    return card;
  }
  waitFree(w, g) {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (g !== this.gid) reject(new Error("stale"));
        else if (!this.busy[w] || this.over) resolve();
        else setTimeout(check, 30);
      };
      check();
    });
  }
  waitConnected(w, g) {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (g !== this.gid) reject(new Error("stale"));
        else if (this.over || !this.matchPlayers[w]?.human || this.host.isConnected(w)) resolve();
        else setTimeout(check, 100);
      };
      check();
    });
  }
  async runTurn(w, g) {
    this.turnPlayerId = w;
    if (this.matchPlayers[w].human) {
      if (!this.host.isConnected(w)) {
        for (const id of this.humanIds()) {
          if (id !== w) this.host.toast(id, `${this.matchPlayers[w].f} is offline \xB7 turn skipped`);
        }
        return;
      }
      let action = "";
      for (; ; ) {
        const hr = firstOfType(this.hands[w], "run");
        const opts = [["Flip coin", "f"]];
        for (const id of this.humanIds()) {
          if (id !== w) this.dockByPlayer[id] = { kind: "message", big: `${this.matchPlayers[w].f}\u2019s turn`, sub: "" };
        }
        this.idleByPlayer[w] = true;
        action = await this.askDockPrompt(
          w,
          "Your move",
          (hr ? "Flip coin, or tap a green Run card in hand for 1\u20132 spaces" : "Flip the coin") + (this.mods.equalizer ? ` \xB7 ${this.equalizerHint(w)}` : ""),
          "",
          opts
        );
        this.idleByPlayer[w] = false;
        if (action === "offline") {
          for (const id of this.humanIds()) {
            if (id !== w) this.host.toast(id, `${this.matchPlayers[w].f} is offline \xB7 turn skipped`);
          }
          return;
        }
        const mate = this.tradeReqByPlayer[w];
        if (mate) {
          delete this.tradeReqByPlayer[w];
          await this.tradeFlow(w, mate, g);
          continue;
        }
        if (action !== "lock") break;
      }
      if (action === "r" && this.takeRunCard(w)) {
        await this.moveFlow(w, 2, true, g);
        return;
      }
      const out = await this.spinCoin(w, g);
      await this.sleep(260, g);
      if (out === "RUN") await this.moveFlow(w, this.coinRunRange(), false, g);
      else await this.cardFlow(w, g);
      return;
    }
    for (const id of this.humanIds()) {
      this.dockByPlayer[id] = { kind: "message", big: `${this.matchPlayers[w].f}\u2019s turn`, sub: "" };
    }
    this.emit();
    await this.sleep(600, g);
    await this.botAct(w, g);
  }
  async runTurnLoop(g) {
    let i = 0;
    try {
      while (!this.over && g === this.gid) {
        const w = this.order[i % this.order.length];
        await this.runTurn(w, g);
        if (!this.over && g === this.gid) this.drawUp(w);
        i += 1;
      }
    } catch {
    }
  }
  /** Live pace: one independent loop per player. Re-checks human/CPU each step, so a player who leaves becomes a bot cleanly. */
  async runLiveLoop(g, w) {
    try {
      while (!this.over && g === this.gid) {
        if (this.matchPlayers[w].human) await this.humanLiveStep(g, w);
        else await this.botLiveStep(g, w);
      }
    } catch {
    }
  }
  /** Pull a player off the "Flip coin" prompt so their loop can notice a block or a Subs window. */
  interruptIdle(id) {
    const pd = this.pendingDock[id];
    if (pd && this.idleByPlayer[id]) {
      this.clearPromptFallback(id);
      this.pendingDock[id] = null;
      this.idleByPlayer[id] = false;
      pd.cancel();
    }
  }
  // ───────────────────────── Subs ─────────────────────────
  subsActive() {
    return this.mods.subs && this.pace === "Live";
  }
  /** Teammate pairs that include at least one human (CPU-only pairs have nothing to swap). */
  subsComputePairs() {
    const pairs = [];
    for (const team of ["B", "T"]) {
      const ids = this.order.filter((id) => this.matchPlayers[id]?.team === team);
      if (ids.length === 2 && (this.matchPlayers[ids[0]].human || this.matchPlayers[ids[1]].human)) {
        pairs.push([ids[0], ids[1]]);
      }
    }
    return pairs;
  }
  subsMateOf(id) {
    for (const [a, b] of this.subsPairs) {
      if (a === id) return b;
      if (b === id) return a;
    }
    return null;
  }
  /** Count a coin flip towards the next Subs window. */
  recordRoll(g) {
    if (!this.subsActive()) return;
    this.rollCount++;
    if (this.rollCount % SUBS_EVERY[this.mods.subsEveryIdx] !== 0) return;
    if (this.subsOn || !this.subsComputePairs().length) return;
    this.subsDue = true;
    this.launchSubs(g);
  }
  /** Wait for a quiet moment (nobody mid-action or in a challenge), then open the window. */
  launchSubs(g) {
    if (this.subsLauncher) return;
    this.subsLauncher = true;
    void (async () => {
      try {
        while (this.subsDue && !this.over && g === this.gid) {
          const quiet = this.order.every((id) => !this.inAction[id] && !this.busy[id] && !this.drawing[id]);
          if (quiet) {
            await this.runSubsWindow(g);
            break;
          }
          await this.sleep(50, g);
        }
      } catch {
      } finally {
        this.subsLauncher = false;
      }
    })();
  }
  async runSubsWindow(g) {
    const pairs = this.subsComputePairs();
    this.subsDue = false;
    if (!pairs.length) return;
    this.subsPairs = pairs;
    this.subsOn = true;
    this.subsWindowId++;
    this.subsTotalMs = SUBS_SECS[this.mods.subsSecsIdx] * 1e3;
    this.subsLeftMs = this.subsTotalMs;
    this.subsOffer = {};
    this.subsWant = {};
    this.subsReady = {};
    this.subsNote = {};
    const inPair = new Set(pairs.flat());
    for (const id of this.order) {
      this.interruptIdle(id);
      if (!this.matchPlayers[id].human) continue;
      this.dockByPlayer[id] = inPair.has(id) ? { kind: "message", big: "Subs", sub: `Swap cards with ${this.matchPlayers[this.subsMateOf(id)].f}`, tone: "card" } : {
        kind: "message",
        big: "Subs",
        sub: "Teammates are swapping\u2026",
        tone: "ch",
        timerMs: this.subsTotalMs,
        timerKey: `subs${this.subsWindowId}`
      };
      this.host.sound(id, "beepHigh");
    }
    this.emit();
    for (const [a, b] of pairs) {
      if (!this.matchPlayers[a].human) void this.runSubsBot(a, b, g);
      else if (!this.matchPlayers[b].human) void this.runSubsBot(b, a, g);
    }
    try {
      while (this.subsLeftMs > 0 && !this.over && g === this.gid) {
        await this.sleep(250, g);
        this.subsLeftMs = Math.max(0, this.subsLeftMs - 250);
        if (this.subsLeftMs % 1e3 === 0) this.emit();
      }
    } catch {
    }
    this.endSubs(g);
  }
  endSubs(g) {
    if (g !== this.gid) return;
    this.subsOn = false;
    this.subsPairs = [];
    this.subsOffer = {};
    this.subsWant = {};
    this.subsReady = {};
    this.subsNote = {};
    this.emit();
  }
  /** Keep the loops of everyone not swapping parked until the window closes. */
  async waitSubs(w, g) {
    let shown = false;
    while ((this.subsDue || this.subsOn) && !this.over) {
      if (!shown && this.subsDue && !this.subsOn && this.matchPlayers[w].human) {
        shown = true;
        this.dockByPlayer[w] = { kind: "message", big: "Subs", sub: "Starting\u2026", tone: "card" };
        this.emit();
      }
      await this.sleep(100, g);
    }
  }
  subsViewFor(id) {
    if (!this.subsOn) return null;
    const mate = this.subsMateOf(id);
    if (!mate) return null;
    const myOffer = this.subsOffer[id] || [];
    const mateOffer = this.subsOffer[mate] || [];
    return {
      windowId: this.subsWindowId,
      leftMs: this.subsLeftMs,
      totalMs: this.subsTotalMs,
      mateId: mate,
      mateName: this.matchPlayers[mate].f,
      mateHand: this.hands[mate] || [],
      myOffer,
      mateOffer,
      myWant: this.subsWant[id] || [],
      mateWant: this.subsWant[mate] || [],
      ready: !!this.subsReady[id],
      mateReady: !!this.subsReady[mate],
      canReady: myOffer.length > 0 && myOffer.length === mateOffer.length,
      note: this.subsNote[id] || void 0
    };
  }
  /** Keep only distinct ids that really are in this hand. Returns null if any id isn't. */
  subsCleanIds(ids, hand) {
    const out = [];
    for (const id of ids) {
      if (out.includes(id)) continue;
      if (!hand.some((c) => c.id === id)) return null;
      out.push(id);
    }
    return out;
  }
  subsSetOffer(id, ids) {
    if (!this.subsOn) return;
    const mate = this.subsMateOf(id);
    if (!mate) return;
    const clean = this.subsCleanIds(ids, this.hands[id] || []);
    if (!clean) return;
    this.subsOffer[id] = clean;
    this.subsReady[id] = false;
    this.subsReady[mate] = false;
    this.subsNote[mate] = "";
    this.emit();
  }
  subsSetWant(id, ids) {
    if (!this.subsOn) return;
    const mate = this.subsMateOf(id);
    if (!mate) return;
    const clean = this.subsCleanIds(ids, this.hands[mate] || []);
    if (!clean) return;
    this.subsWant[id] = clean;
    this.emit();
  }
  subsSetReady(id, ready) {
    if (!this.subsOn) return;
    const mate = this.subsMateOf(id);
    if (!mate) return;
    if (!ready) {
      this.subsReady[id] = false;
      this.emit();
      return;
    }
    const mine = this.subsOffer[id] || [];
    const theirs = this.subsOffer[mate] || [];
    if (mine.length === 0 || mine.length !== theirs.length) return;
    this.subsReady[id] = true;
    if (this.subsReady[mate]) this.subsSwap(id, mate);
    else this.emit();
  }
  subsSwap(a, b) {
    const aIds = this.subsOffer[a] || [];
    const bIds = this.subsOffer[b] || [];
    const aCards = (this.hands[a] || []).filter((c) => aIds.includes(c.id));
    const bCards = (this.hands[b] || []).filter((c) => bIds.includes(c.id));
    if (!aCards.length || aCards.length !== bCards.length || aCards.length !== aIds.length || bCards.length !== bIds.length) return;
    this.hands[a] = (this.hands[a] || []).filter((c) => !aCards.includes(c)).concat(bCards);
    this.hands[b] = (this.hands[b] || []).filter((c) => !bCards.includes(c)).concat(aCards);
    for (const id of [a, b]) {
      this.subsOffer[id] = [];
      this.subsWant[id] = [];
      this.subsReady[id] = false;
      this.subsNote[id] = "";
      if (this.matchPlayers[id].human) {
        this.host.sound(id, "trophy");
        this.host.toast(id, `Swapped ${aCards.length} card${aCards.length > 1 ? "s" : ""}`);
      }
    }
    this.emit();
  }
  /** A CPU teammate: answers the human's offer with the same number of cards, favouring ones they marked. */
  async runSubsBot(bot, human, g) {
    try {
      while (this.subsOn && !this.over && g === this.gid) {
        await this.sleep(400, g);
        if (!this.subsOn) break;
        this.subsBotThink(bot, human);
      }
    } catch {
    }
  }
  subsBotThink(bot, human) {
    const theirIds = this.subsOffer[human] || [];
    const mine = this.subsOffer[bot] || [];
    const hand = this.hands[bot] || [];
    if (theirIds.length === 0) {
      if (mine.length) this.subsSetOffer(bot, []);
      return;
    }
    const n = Math.min(theirIds.length, hand.length);
    const thr = this.foeHasThreat(bot);
    const theirCards = (this.hands[human] || []).filter((c) => theirIds.includes(c.id));
    const wanted = hand.filter((c) => (this.subsWant[human] || []).includes(c.id));
    const rest = hand.filter((c) => !wanted.includes(c)).sort((x, y) => cardScore(thr, x) - cardScore(thr, y));
    const give = [...wanted, ...rest].slice(0, n);
    const ov = theirCards.reduce((sum, c) => sum + cardScore(thr, c), 0);
    const gv = give.reduce((sum, c) => sum + cardScore(thr, c), 0);
    if (ov + 0.2 * n < gv) {
      this.subsNote[human] = `${this.matchPlayers[bot].f} isn't interested`;
      if (mine.length) this.subsSetOffer(bot, []);
      else this.emit();
      return;
    }
    const giveIds = give.map((c) => c.id);
    const same = mine.length === giveIds.length && giveIds.every((id) => mine.includes(id));
    if (!same) {
      this.subsSetOffer(bot, giveIds);
      return;
    }
    if (!this.subsReady[bot]) this.subsSetReady(bot, true);
  }
  /** Flop: track a player's streak of identical coin results; a long enough one blocks the other team. */
  recordFlop(w, out, g) {
    if (!this.mods.flop || this.pace !== "Live") return;
    const prev = this.flopStreak[w];
    const count = prev && prev.type === out ? prev.count + 1 : 1;
    this.flopStreak[w] = { type: out, count };
    if (!flopCounts(this.mods, out)) return;
    const word = out === "RUN" ? "Runs" : "Cards";
    if (count < FLOP_STREAK) {
      if (count >= 3 && this.matchPlayers[w].human) this.host.toast(w, `${count} ${word} in a row`);
      return;
    }
    this.flopStreak[w] = { type: null, count: 0 };
    const secs = FLOP_SECS[this.mods.flopSecsIdx];
    const team = this.matchPlayers[w].team;
    for (const id of this.order) {
      const human = this.matchPlayers[id].human;
      if (this.matchPlayers[id].team === team) {
        if (human) {
          this.host.toast(id, `Flop! ${FLOP_STREAK} ${word} in a row \xB7 opponents blocked ${secs}s`);
          this.host.sound(id, "beepHigh");
        }
        continue;
      }
      this.blockPlayer(id, secs * 1e3, g);
      if (human) {
        this.host.toast(id, `Blocked for ${secs}s`);
        this.host.sound(id, "beepLow");
      }
    }
  }
  /** Block a player from flipping. A longer block already running wins. Whatever they're doing finishes first. */
  blockPlayer(id, ms, g) {
    this.blockMs[id] = Math.max(this.blockMs[id] || 0, ms);
    this.interruptIdle(id);
    const loops = this.blockLoops;
    if (!loops.has(id)) {
      loops.add(id);
      void (async () => {
        try {
          while ((this.blockMs[id] || 0) > 0 && !this.over && g === this.gid) {
            await this.sleep(100, g);
            this.blockMs[id] = Math.max(0, (this.blockMs[id] || 0) - 100);
          }
        } catch {
        } finally {
          loops.delete(id);
        }
      })();
    }
    this.emit();
  }
  /** Sit out any remaining block, showing a countdown to humans. */
  async waitUnblocked(w, g) {
    let shown = -1;
    while ((this.blockMs[w] || 0) > 0 && !this.over) {
      const secs = Math.ceil((this.blockMs[w] || 0) / 1e3);
      if (secs !== shown && this.matchPlayers[w].human) {
        shown = secs;
        this.dockByPlayer[w] = { kind: "message", big: "Blocked", sub: `Flip again in ${secs}s`, tone: "ch" };
        this.emit();
      }
      await this.sleep(100, g);
    }
  }
  async humanLiveStep(g, w) {
    await this.waitFree(w, g);
    if (this.over || g !== this.gid) return;
    if (!this.host.isConnected(w)) {
      await this.waitConnected(w, g);
      return;
    }
    if (this.subsDue || this.subsOn) {
      await this.waitSubs(w, g);
      return;
    }
    if ((this.blockMs[w] || 0) > 0) {
      await this.waitUnblocked(w, g);
      return;
    }
    const opts = [["Flip coin", "f"]];
    this.idleByPlayer[w] = true;
    const a = await this.askDockPrompt(w, this.equalizerHint(w), void 0, "", opts);
    this.idleByPlayer[w] = false;
    if (a === "offline") return;
    this.inAction[w] = true;
    try {
      await this.humanAct(w, g, a);
    } finally {
      this.inAction[w] = false;
    }
  }
  /** What a human does after pressing a button on the idle prompt. True if they completed a normal turn. */
  async humanAct(w, g, a) {
    const mate = this.tradeReqByPlayer[w];
    if (mate) {
      delete this.tradeReqByPlayer[w];
      await this.tradeFlow(w, mate, g);
      return false;
    }
    if (a === "lock" || this.busy[w] || !this.matchPlayers[w].human) return false;
    if (a === "r") {
      if (this.takeRunCard(w)) await this.moveFlow(w, 2, true, g);
    } else {
      const out = await this.spinCoin(w, g);
      if (this.busy[w] || this.over) return false;
      await this.sleep(200, g);
      if (this.busy[w] || this.over) return false;
      if (out === "RUN") await this.moveFlow(w, this.coinRunRange(), false, g);
      else await this.cardFlow(w, g);
    }
    if (!this.busy[w] && !this.over) this.drawUp(w);
    return true;
  }
  async botLiveStep(g, w) {
    const thr = this.foeHasThreat(w);
    await this.sleep(
      (1350 + Math.random() * 1550) * (this.order.length > 2 ? 1.2 : 1) * (thr ? 0.6 : 1) * DIFFICULTY_CFG[this.dif].spd,
      g
    );
    if (this.over || g !== this.gid) return;
    if (this.busy[w]) {
      await this.waitFree(w, g);
      await this.sleep(600, g);
      return;
    }
    if (this.subsDue || this.subsOn) {
      await this.waitSubs(w, g);
      return;
    }
    if ((this.blockMs[w] || 0) > 0) {
      await this.waitUnblocked(w, g);
      return;
    }
    this.inAction[w] = true;
    try {
      await this.botAct(w, g);
      if (!this.busy[w] && !this.over) this.drawUp(w);
    } finally {
      this.inAction[w] = false;
    }
  }
  start(cfg) {
    this.gid += 1;
    const g = this.gid;
    this.cancelAllPrompts();
    this.active = true;
    this.pace = cfg.pace;
    this.dif = cfg.dif;
    this.mods = sanitizeModifiers(cfg.mods);
    this.paused = false;
    this.over = false;
    this.winnerTeam = null;
    this.winnerId = null;
    this.busy = {};
    this.drawing = {};
    this.dockByPlayer = {};
    this.legalMovesByPlayer = {};
    this.pickModeByPlayer = {};
    this.idleByPlayer = {};
    this.tradeReqByPlayer = {};
    this.runCardPickByPlayer = {};
    this.requests = {};
    this.swaps = {};
    this.flopStreak = {};
    this.blockMs = {};
    this.blockLoops = /* @__PURE__ */ new Set();
    this.eqNext = {};
    this.finalDock = {};
    this.rollCount = 0;
    this.subsDue = false;
    this.subsOn = false;
    this.subsLauncher = false;
    this.subsPairs = [];
    this.subsOffer = {};
    this.subsWant = {};
    this.subsReady = {};
    this.subsNote = {};
    this.inAction = {};
    const teamB = cfg.players.filter((s) => s.team === "B");
    const teamT = cfg.players.filter((s) => s.team === "T");
    const orderedSlots = [];
    const maxTeam = Math.max(teamB.length, teamT.length);
    for (let i = 0; i < maxTeam; i++) {
      if (teamB[i]) orderedSlots.push(teamB[i]);
      if (teamT[i]) orderedSlots.push(teamT[i]);
    }
    const totalCpus = orderedSlots.filter((s) => !s.human).length;
    let cpuIdx = 0;
    this.matchPlayers = {};
    this.levels = {};
    this.order = [];
    this.pos = {};
    this.hands = {};
    this.trophies = {};
    const startPositions = {
      B: teamB.length > 2 ? ["0,11", "6,11", "3,10"] : teamB.length > 1 ? ["0,11", "6,11"] : ["3,10"],
      T: teamT.length > 2 ? ["0,1", "6,1", "3,2"] : teamT.length > 1 ? ["0,1", "6,1"] : ["3,2"]
    };
    const posIdx = { B: 0, T: 0 };
    for (const s of orderedSlots) {
      let label = s.name;
      if (!s.human) {
        cpuIdx += 1;
        label = totalCpus > 1 ? `CPU ${cpuIdx}` : "CPU";
      }
      this.matchPlayers[s.id] = {
        id: s.id,
        team: s.team,
        human: s.human,
        n: label,
        f: label,
        color: s.color
      };
      this.levels[s.id] = s.dif || cfg.dif;
      this.order.push(s.id);
      this.pos[s.id] = startPositions[s.team][posIdx[s.team]++];
      this.hands[s.id] = [];
      this.trophies[s.id] = 0;
    }
    const split = teamB.length > 1 || teamT.length > 1;
    this.piles = new Piles(split, shuffle(mkDeck()), () => {
      for (const id of this.humanIds()) this.host.toast(id, "Halftime \xB7 discards reshuffled");
    });
    for (const id of this.order) {
      while (this.hands[id].length < 5) {
        const c = this.drawCard(id);
        if (!c) break;
        this.hands[id].push(c);
      }
    }
    this.turnPlayerId = this.order[0];
    this.emit();
    const modNames = activeModNames(this.mods);
    if (modNames.length) {
      for (const id of this.humanIds()) this.host.toast(id, `Modifiers: ${modNames.join(" \xB7 ")}`);
    }
    if (this.pace === "Live") {
      for (const id of this.order) this.runLiveLoop(g, id);
    } else {
      this.runTurnLoop(g);
    }
  }
};

// server/validate.ts
var MAX_STR = 64;
var MAX_CARD_IDS = 5;
var isStr = (v, max = MAX_STR) => typeof v === "string" && v.length <= max;
var isTeam = (v) => v === "B" || v === "T";
var isCardIds = (v) => Array.isArray(v) && v.length <= MAX_CARD_IDS && v.every((n) => Number.isInteger(n));
var isCardType = (v) => typeof v === "string" && Object.hasOwn(CARD_TYPE_NAMES, v);
function parseClientMessage(raw) {
  if (!raw || typeof raw !== "object") return null;
  const m = raw;
  switch (m.type) {
    case "room:create": {
      if (!isStr(m.name, 200)) return null;
      const color = isValidPlayerColor(m.color) ? m.color : void 0;
      const mods = m.mods && typeof m.mods === "object" ? sanitizeModifiers(m.mods) : void 0;
      return { type: "room:create", name: m.name, ...color ? { color } : void 0, ...mods ? { mods } : void 0 };
    }
    case "room:join": {
      if (!isStr(m.code, 16) || !isStr(m.name, 200)) return null;
      if (m.token !== void 0 && !isStr(m.token, 128)) return null;
      const color = isValidPlayerColor(m.color) ? m.color : void 0;
      return {
        type: "room:join",
        code: m.code,
        name: m.name,
        token: m.token,
        ...color ? { color } : void 0
      };
    }
    case "room:leave":
    case "lobby:start":
    case "lobby:rematch":
    case "lobby:backToLobby":
      return { type: m.type };
    case "lobby:setCpuLevel":
      return isStr(m.cpuId) && (m.dif === "easy" || m.dif === "med" || m.dif === "hard") ? { type: m.type, cpuId: m.cpuId, dif: m.dif } : null;
    case "lobby:setName":
      return typeof m.name === "string" && m.name.length <= 64 ? { type: m.type, name: m.name } : null;
    case "lobby:switchTeam":
      return isTeam(m.team) ? { type: m.type, team: m.team } : null;
    case "lobby:setColor":
      return isValidPlayerColor(m.color) ? { type: m.type, color: m.color } : null;
    case "lobby:addCpu":
      return isTeam(m.team) ? { type: m.type, team: m.team } : null;
    case "lobby:removeCpu":
      return isStr(m.cpuId) ? { type: m.type, cpuId: m.cpuId } : null;
    case "lobby:setConfig": {
      const pace = m.pace === "Live" || m.pace === "Turns" ? m.pace : void 0;
      const dif = m.dif === "easy" || m.dif === "med" || m.dif === "hard" ? m.dif : void 0;
      const mods = m.mods && typeof m.mods === "object" ? sanitizeModifiers(m.mods) : void 0;
      return { type: m.type, pace, dif, mods };
    }
    case "game:dockPick":
      return isStr(m.promptId) && isStr(m.value) ? { type: m.type, promptId: m.promptId, value: m.value } : null;
    case "game:tilePick":
      return isStr(m.promptId) && isStr(m.tileKey) ? { type: m.type, promptId: m.promptId, tileKey: m.tileKey } : null;
    case "game:cardPick":
      return isStr(m.promptId) && isCardIds(m.cardIds) ? { type: m.type, promptId: m.promptId, cardIds: m.cardIds } : null;
    case "game:request":
      return Array.isArray(m.cardTypes) && m.cardTypes.length <= MAX_REQUESTS && m.cardTypes.every(isCardType) ? { type: m.type, cardTypes: m.cardTypes } : null;
    case "game:send":
      return isStr(m.toId) && Number.isInteger(m.cardId) ? { type: m.type, toId: m.toId, cardId: m.cardId } : null;
    case "game:sendBack":
      return Number.isInteger(m.cardId) ? { type: m.type, cardId: m.cardId } : null;
    case "game:playRunCard":
      if (m.cardId !== void 0 && !Number.isInteger(m.cardId)) return null;
      return { type: m.type, ...m.cardId !== void 0 ? { cardId: m.cardId } : void 0 };
    case "game:subsOffer":
    case "game:subsWant":
      return isCardIds(m.cardIds) ? { type: m.type, cardIds: m.cardIds } : null;
    case "game:subsReady":
      return typeof m.ready === "boolean" ? { type: m.type, ready: m.ready } : null;
    case "game:tradeRespond":
      return isStr(m.promptId) && typeof m.accept === "boolean" && isCardIds(m.cardIds) ? { type: m.type, promptId: m.promptId, accept: m.accept, cardIds: m.cardIds } : null;
    default:
      return null;
  }
}

// server/gameRoom.ts
var DEFAULT_RECONNECT_GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 9e4;
var ROOM_ALPHABET = "ABCDEFGHJKLMNPQRSTUVWXYZ23456789";
function sanitizeName(raw) {
  if (typeof raw !== "string") return "Player";
  const cleaned = raw.replace(/\s+/g, " ").trim().slice(0, 14);
  return cleaned || "Player";
}
function makeRoomCode(existing) {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = "";
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(2).toString("hex").toUpperCase();
}
var GameRoom = class {
  code;
  hostId;
  pace = "Live";
  dif = "med";
  mods = DEFAULT_MODIFIERS;
  started = false;
  slots = [];
  humanSeq = 0;
  cpuSeq = 0;
  cleanupCb;
  emptyRoomTimer = null;
  engine;
  reconnectGraceMs;
  constructor(code, hostName, hostWs, cleanupCb, hostColor, reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS) {
    this.code = code;
    this.reconnectGraceMs = reconnectGraceMs;
    this.cleanupCb = cleanupCb;
    this.engine = new MatchEngine(
      {
        isConnected: (id) => this.slots.find((s) => s.id === id)?.connected ?? true,
        stateChanged: () => this.broadcastMatchState(),
        meta: () => ({ code: this.code, hostId: this.hostId }),
        sound: (id, sound) => this.sendToPlayer(id, { type: "game:sound", sound }),
        toast: (id, message) => this.sendToPlayer(id, { type: "game:toast", message }),
        chipFlash: (id, f) => this.sendToPlayer(id, { type: "game:chipFlash", ...f }),
        confetti: (id) => this.sendToPlayer(id, { type: "game:confetti" })
      },
      // SCORE_TIME_SCALE speeds up pacing for automated tests only
      { timeScale: Number(process.env.SCORE_TIME_SCALE) || 1 }
    );
    const host = this.createHumanSlot(hostName, "B", hostWs, hostColor);
    this.hostId = host.id;
    this.recomputeColors();
  }
  pickColorForTeam(team, excludeSlotId) {
    const used = this.slots.filter((s) => s.id !== excludeSlotId).map((s) => s.color);
    return pickTeamColor(team, used);
  }
  createHumanSlot(name, team, ws, preferredColor) {
    this.humanSeq += 1;
    const id = `h${this.humanSeq}`;
    let color = this.pickColorForTeam(team);
    if (isValidPlayerColor(preferredColor)) {
      const takenByHuman = this.slots.some((s) => s.human && s.color === preferredColor);
      if (!takenByHuman) {
        const cpu = this.slots.find((s) => !s.human && s.color === preferredColor);
        color = preferredColor;
        if (cpu) {
          const used = this.slots.filter((s) => s.id !== cpu.id).map((s) => s.color).concat(color);
          cpu.color = pickTeamColor(cpu.team, used);
        }
      }
    }
    const slot = {
      id,
      name: sanitizeName(name),
      team,
      human: true,
      token: crypto.randomBytes(16).toString("hex"),
      ws,
      connected: true,
      color,
      disconnectTimer: null
    };
    this.slots.push(slot);
    return slot;
  }
  createCpuSlot(team) {
    this.cpuSeq += 1;
    const slot = {
      id: `c${this.cpuSeq}`,
      name: "CPU",
      team,
      human: false,
      token: "",
      ws: null,
      connected: true,
      color: this.pickColorForTeam(team),
      disconnectTimer: null
    };
    this.slots.push(slot);
    return slot;
  }
  recomputeColors() {
    const used = /* @__PURE__ */ new Set();
    for (const s of this.slots) {
      if (!s.human) continue;
      if (isValidPlayerColor(s.color) && !used.has(s.color)) {
        used.add(s.color);
      } else {
        s.color = pickTeamColor(s.team, used);
        used.add(s.color);
      }
    }
    for (const s of this.slots) {
      if (s.human) continue;
      if (isValidPlayerColor(s.color) && !used.has(s.color)) {
        used.add(s.color);
      } else {
        s.color = pickTeamColor(s.team, used);
        used.add(s.color);
      }
    }
  }
  teamCount(team) {
    return this.slots.filter((s) => s.team === team).length;
  }
  send(ws, msg) {
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
    }
  }
  sendToPlayer(playerId, msg) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (slot?.human && slot.connected) {
      this.send(slot.ws, msg);
    }
  }
  broadcastAll(msg) {
    for (const s of this.slots) {
      if (s.human && s.connected) this.send(s.ws, msg);
    }
  }
  getLobbyState() {
    const players = this.slots.map((s) => ({
      id: s.id,
      name: s.name,
      team: s.team,
      human: s.human,
      color: s.color,
      connected: s.connected,
      isHost: s.id === this.hostId,
      dif: s.human ? void 0 : s.dif || "med"
    }));
    return {
      code: this.code,
      hostId: this.hostId,
      pace: this.pace,
      dif: this.dif,
      mods: this.mods,
      players,
      started: this.started
    };
  }
  broadcastLobby() {
    this.broadcastAll({ type: "lobby:state", lobby: this.getLobbyState() });
  }
  broadcastMatchState() {
    if (!this.started) return;
    const matchJson = JSON.stringify(this.engine.publicState());
    for (const s of this.slots) {
      if (!s.human || !s.connected || !s.ws || s.ws.readyState !== 1) continue;
      try {
        s.ws.send(`{"type":"game:state","match":${matchJson},"self":${JSON.stringify(this.engine.privateState(s.id))}}`);
      } catch {
      }
    }
  }
  sendInitialToHost(ws) {
    const host = this.slots.find((s) => s.id === this.hostId);
    if (!host) return;
    this.send(ws, {
      type: "room:joined",
      code: this.code,
      playerId: host.id,
      token: host.token,
      lobby: this.getLobbyState()
    });
  }
  joinPlayer(ws, name, token, preferredColor) {
    if (this.emptyRoomTimer) {
      clearTimeout(this.emptyRoomTimer);
      this.emptyRoomTimer = null;
    }
    const reconnectSlot = (existing) => {
      if (existing.disconnectTimer) {
        clearTimeout(existing.disconnectTimer);
        existing.disconnectTimer = null;
      }
      const oldWs = existing.ws;
      existing.ws = ws;
      existing.connected = true;
      if (oldWs && oldWs !== ws) {
        try {
          oldWs.close();
        } catch {
        }
      }
      this.engine.playerReconnected(existing.id);
      this.send(ws, {
        type: "room:joined",
        code: this.code,
        playerId: existing.id,
        token: existing.token,
        lobby: this.getLobbyState()
      });
      if (this.started) {
        this.broadcastMatchState();
        for (const s of this.slots) {
          if (s.human && s.connected && s.id !== existing.id) {
            this.sendToPlayer(s.id, { type: "game:toast", message: `${existing.name} rejoined` });
          }
        }
      } else {
        this.broadcastLobby();
      }
      return { ok: true, playerId: existing.id };
    };
    if (token) {
      const existing = this.slots.find((s) => s.human && s.token === token);
      if (existing) return reconnectSlot(existing);
    }
    if (this.started) return { ok: false, error: "Match already in progress" };
    const humans = this.slots.filter((s) => s.human);
    if (humans.length >= MAX_PLAYERS) {
      return { ok: false, error: `Room is full (${MAX_PLAYERS} players max)` };
    }
    let targetTeam = this.teamCount("B") <= this.teamCount("T") ? "B" : "T";
    if (this.slots.length >= 4) {
      const cpuIdx = this.slots.findIndex((s) => !s.human && s.team === targetTeam);
      const anyCpuIdx = cpuIdx >= 0 ? cpuIdx : this.slots.findIndex((s) => !s.human);
      if (anyCpuIdx >= 0) {
        targetTeam = this.slots[anyCpuIdx].team;
        this.slots.splice(anyCpuIdx, 1);
      } else if (this.slots.length >= MAX_PLAYERS) {
        return { ok: false, error: "Room is full" };
      }
    }
    const joined = this.createHumanSlot(name, targetTeam, ws, preferredColor);
    this.recomputeColors();
    this.send(ws, {
      type: "room:joined",
      code: this.code,
      playerId: joined.id,
      token: joined.token,
      lobby: this.getLobbyState()
    });
    this.broadcastLobby();
    return { ok: true, playerId: joined.id };
  }
  handleDisconnect(playerId, ws) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (!slot) return;
    if (ws && slot.ws && slot.ws !== ws) return;
    slot.connected = false;
    slot.ws = null;
    if (!this.started) {
      slot.disconnectTimer = setTimeout(() => {
        this.removeHuman(playerId);
      }, 15e3);
      this.broadcastLobby();
      this.scheduleEmptyCleanupIfNeeded();
      return;
    }
    for (const s of this.slots) {
      if (s.human && s.connected && s.id !== playerId) {
        this.sendToPlayer(s.id, { type: "game:toast", message: `${slot.name} disconnected` });
      }
    }
    this.engine.playerDisconnected(playerId);
    this.broadcastMatchState();
    if (slot.disconnectTimer) clearTimeout(slot.disconnectTimer);
    slot.disconnectTimer = setTimeout(() => {
      slot.disconnectTimer = null;
      if (slot.connected || !slot.human) return;
      for (const s of this.slots) {
        if (s.human && s.connected) this.sendToPlayer(s.id, { type: "game:toast", message: `${slot.name} left \xB7 a CPU takes over` });
      }
      this.removeHuman(playerId);
    }, this.reconnectGraceMs);
    this.scheduleEmptyCleanupIfNeeded();
  }
  leavePlayer(playerId) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (!slot) return;
    if (slot.disconnectTimer) {
      clearTimeout(slot.disconnectTimer);
      slot.disconnectTimer = null;
    }
    this.sendToPlayer(playerId, { type: "room:left" });
    this.removeHuman(playerId);
  }
  removeHuman(playerId) {
    const idx = this.slots.findIndex((s) => s.id === playerId);
    if (idx < 0) return;
    if (!this.started) {
      this.slots.splice(idx, 1);
      const nextHost2 = this.slots.find((s) => s.human && s.connected) || this.slots.find((s) => s.human);
      if (!nextHost2) {
        this.destroy();
        return;
      }
      if (this.hostId === playerId) this.hostId = nextHost2.id;
      this.recomputeColors();
      this.broadcastLobby();
      return;
    }
    const slot = this.slots[idx];
    slot.human = false;
    slot.dif = "med";
    slot.connected = true;
    slot.ws = null;
    slot.name = "CPU";
    const nextHost = this.slots.find((s) => s.human && s.connected) || this.slots.find((s) => s.human);
    if (!nextHost) {
      this.destroy();
      return;
    }
    if (this.hostId === playerId) this.hostId = nextHost.id;
    this.engine.convertToCpu(playerId);
    this.broadcastLobby();
  }
  scheduleEmptyCleanupIfNeeded() {
    const anyConnected = this.slots.some((s) => s.human && s.connected);
    if (anyConnected) return;
    if (this.emptyRoomTimer) clearTimeout(this.emptyRoomTimer);
    this.emptyRoomTimer = setTimeout(() => {
      const stillAny = this.slots.some((s) => s.human && s.connected);
      if (!stillAny) this.destroy();
    }, 12e4);
  }
  destroy() {
    this.engine.stop();
    if (this.emptyRoomTimer) clearTimeout(this.emptyRoomTimer);
    for (const s of this.slots) {
      if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    }
    this.cleanupCb(this.code);
  }
  handleMessage(playerId, msg) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (!slot) return;
    switch (msg.type) {
      case "room:leave":
        this.leavePlayer(playerId);
        return;
      case "lobby:switchTeam": {
        if (this.started) return;
        const target = msg.team;
        if (slot.team === target) return;
        if (this.teamCount(target) < MAX_TEAM) {
          slot.team = target;
        } else {
          const cpu = this.slots.find((s) => !s.human && s.team === target);
          if (!cpu) return;
          cpu.team = slot.team;
          slot.team = target;
        }
        this.recomputeColors();
        this.broadcastLobby();
        return;
      }
      case "lobby:setColor": {
        if (this.started || !isValidPlayerColor(msg.color)) return;
        if (slot.color === msg.color) return;
        const takenByHuman = this.slots.some((s) => s.id !== playerId && s.human && s.color === msg.color);
        if (takenByHuman) return;
        const prevColor = slot.color;
        const clashCpu = this.slots.find((s) => s.id !== playerId && !s.human && s.color === msg.color);
        slot.color = msg.color;
        if (clashCpu) {
          const used = this.slots.filter((s) => s.id !== clashCpu.id).map((s) => s.color);
          clashCpu.color = !used.includes(prevColor) ? prevColor : pickTeamColor(clashCpu.team, used);
        }
        this.broadcastLobby();
        return;
      }
      case "lobby:setCpuLevel": {
        if (this.started || playerId !== this.hostId) return;
        const cpu = this.slots.find((s) => s.id === msg.cpuId && !s.human);
        if (!cpu) return;
        cpu.dif = msg.dif;
        this.broadcastLobby();
        return;
      }
      case "lobby:setName": {
        if (this.started) return;
        slot.name = sanitizeName(msg.name);
        this.broadcastLobby();
        return;
      }
      case "lobby:addCpu": {
        if (this.started || playerId !== this.hostId) return;
        if (this.slots.length >= MAX_PLAYERS || this.teamCount(msg.team) >= MAX_TEAM) return;
        this.createCpuSlot(msg.team);
        this.recomputeColors();
        this.broadcastLobby();
        return;
      }
      case "lobby:removeCpu": {
        if (this.started || playerId !== this.hostId) return;
        const idx = this.slots.findIndex((s) => s.id === msg.cpuId && !s.human);
        if (idx < 0) return;
        this.slots.splice(idx, 1);
        this.recomputeColors();
        this.broadcastLobby();
        return;
      }
      case "lobby:setConfig": {
        if (this.started || playerId !== this.hostId) return;
        if (msg.pace === "Live" || msg.pace === "Turns") this.pace = msg.pace;
        if (msg.dif === "easy" || msg.dif === "med" || msg.dif === "hard") this.dif = msg.dif;
        if (msg.mods) this.mods = sanitizeModifiers(msg.mods);
        this.broadcastLobby();
        return;
      }
      case "lobby:start": {
        if (this.started || playerId !== this.hostId) return;
        if (this.teamCount("B") < 1 || this.teamCount("T") < 1) {
          this.sendToPlayer(playerId, { type: "room:error", message: "Both teams need at least 1 player" });
          return;
        }
        this.startMatch();
        return;
      }
      case "lobby:rematch": {
        if (!this.started || !this.engine.isOver || playerId !== this.hostId) return;
        this.startMatch();
        return;
      }
      case "lobby:backToLobby": {
        if (!this.started || playerId !== this.hostId) return;
        this.engine.stop();
        this.started = false;
        this.broadcastLobby();
        return;
      }
      case "game:dockPick":
      case "game:tilePick":
      case "game:cardPick":
      case "game:playRunCard":
      case "game:request":
      case "game:send":
      case "game:sendBack":
      case "game:tradeRespond":
        if (this.started) this.engine.handle(playerId, msg);
        return;
    }
  }
  startMatch() {
    this.started = true;
    this.broadcastLobby();
    this.engine.start({
      players: this.slots.map((s) => ({ id: s.id, team: s.team, human: s.human, name: s.name, color: s.color, dif: s.human ? void 0 : s.dif || "med" })),
      pace: this.pace,
      dif: this.dif,
      mods: this.mods
    });
  }
};
var DEFAULT_LIMITS = {
  maxRooms: Number(process.env.MAX_ROOMS) || 500,
  maxSocketsPerIp: Number(process.env.MAX_SOCKETS_PER_IP) || 12,
  maxCreatesPerWindow: 8,
  createWindowMs: 10 * 6e4
};
var RoomManager = class {
  constructor(limits = DEFAULT_LIMITS) {
    this.limits = limits;
  }
  limits;
  rooms = /* @__PURE__ */ new Map();
  socketPlayer = /* @__PURE__ */ new WeakMap();
  socketsByIp = /* @__PURE__ */ new Map();
  createLog = /* @__PURE__ */ new Map();
  /** Returns true if this address may create another room right now (and records the attempt). */
  allowCreate(ip) {
    const now = Date.now();
    const recent = (this.createLog.get(ip) || []).filter((t) => now - t < this.limits.createWindowMs);
    if (recent.length >= this.limits.maxCreatesPerWindow) {
      this.createLog.set(ip, recent);
      return false;
    }
    recent.push(now);
    this.createLog.set(ip, recent);
    if (this.createLog.size > 5e3) {
      for (const [k, v] of this.createLog) if (!v.some((t) => now - t < this.limits.createWindowMs)) this.createLog.delete(k);
    }
    return true;
  }
  handleConnection(ws, ip = "unknown") {
    const open = this.socketsByIp.get(ip) || 0;
    if (open >= this.limits.maxSocketsPerIp) {
      ws.close(1013, "Too many connections");
      return;
    }
    this.socketsByIp.set(ip, open + 1);
    let windowStart = Date.now();
    let windowCount = 0;
    ws.on("message", (raw) => {
      const nowMs = Date.now();
      if (nowMs - windowStart > 2e3) {
        windowStart = nowMs;
        windowCount = 0;
      }
      if (++windowCount > 40) {
        ws.close(1008, "Too many messages");
        return;
      }
      let parsed;
      try {
        parsed = JSON.parse(String(raw));
      } catch {
        return;
      }
      const msg = parseClientMessage(parsed);
      if (!msg) return;
      try {
        this.dispatch(ws, msg, ip);
      } catch (err) {
        console.error("Error handling message", msg.type, err);
      }
    });
    ws.on("close", () => {
      const left = (this.socketsByIp.get(ip) || 1) - 1;
      if (left > 0) this.socketsByIp.set(ip, left);
      else this.socketsByIp.delete(ip);
      const binding = this.socketPlayer.get(ws);
      if (binding) {
        this.socketPlayer.delete(ws);
        binding.room.handleDisconnect(binding.playerId, ws);
      }
    });
  }
  sendError(ws, message) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: "room:error", message }));
  }
  dispatch(ws, msg, ip) {
    if (msg.type === "room:create") {
      const existing = this.socketPlayer.get(ws);
      if (existing) {
        existing.room.leavePlayer(existing.playerId);
        this.socketPlayer.delete(ws);
      }
      if (this.rooms.size >= this.limits.maxRooms) {
        this.sendError(ws, "Server is busy. Please try again in a few minutes.");
        return;
      }
      if (!this.allowCreate(ip)) {
        this.sendError(ws, "Too many rooms created. Please wait a few minutes.");
        return;
      }
      const code = makeRoomCode(new Set(this.rooms.keys()));
      const room = new GameRoom(code, msg.name, ws, (c) => this.rooms.delete(c), msg.color, this.limits.reconnectGraceMs);
      if (msg.mods) room.mods = sanitizeModifiers(msg.mods);
      this.rooms.set(code, room);
      this.socketPlayer.set(ws, { room, playerId: room.hostId });
      room.sendInitialToHost(ws);
      return;
    }
    if (msg.type === "room:join") {
      const existing = this.socketPlayer.get(ws);
      if (existing) {
        existing.room.leavePlayer(existing.playerId);
        this.socketPlayer.delete(ws);
      }
      const code = typeof msg.code === "string" ? msg.code.trim().toUpperCase() : "";
      const room = this.rooms.get(code);
      if (!room) {
        this.sendError(ws, `Room "${code}" not found`);
        return;
      }
      const res = room.joinPlayer(ws, msg.name, msg.token, msg.color);
      if (!res.ok) {
        this.sendError(ws, res.error);
        return;
      }
      this.socketPlayer.set(ws, { room, playerId: res.playerId });
      return;
    }
    const binding = this.socketPlayer.get(ws);
    if (!binding) return;
    if (msg.type === "room:leave") {
      this.socketPlayer.delete(ws);
    }
    binding.room.handleMessage(binding.playerId, msg);
  }
};

// server.ts
var __dirname = path.dirname(fileURLToPath(import.meta.url));
var PORT = Number(process.env.PORT) || 3e3;
var IS_PROD = process.env.NODE_ENV === "production";
var HEARTBEAT_MS = 3e4;
process.on("uncaughtException", (err) => console.error("Uncaught exception:", err));
process.on("unhandledRejection", (err) => console.error("Unhandled rejection:", err));
function clientIp(req) {
  if (process.env.TRUST_PROXY) {
    const fwd = req.headers["x-forwarded-for"];
    const first = (Array.isArray(fwd) ? fwd[0] : fwd)?.split(",")[0]?.trim();
    if (first) return first;
  }
  return req.socket.remoteAddress || "unknown";
}
var HASHED_ASSET = /\/assets\/.+-[\w-]{8,}\.(?:js|css|woff2?|png|jpe?g|webp|svg)$/;
async function startServer() {
  const app = express();
  const server = http.createServer(app);
  const wss = new WebSocketServer({ server, path: "/ws", maxPayload: 16 * 1024 });
  const roomManager = new RoomManager();
  app.disable("x-powered-by");
  if (process.env.TRUST_PROXY) app.set("trust proxy", 1);
  app.use(compression());
  app.get("/api/health", (_req, res) => {
    res.json({ ok: true });
  });
  const alive = /* @__PURE__ */ new WeakSet();
  wss.on("connection", (ws, req) => {
    alive.add(ws);
    ws.on("pong", () => alive.add(ws));
    ws.on("error", (err) => console.error("WebSocket error:", err));
    roomManager.handleConnection(ws, clientIp(req));
  });
  const heartbeat = setInterval(() => {
    for (const ws of wss.clients) {
      if (!alive.has(ws)) {
        ws.terminate();
        continue;
      }
      alive.delete(ws);
      ws.ping();
    }
  }, HEARTBEAT_MS);
  wss.on("close", () => clearInterval(heartbeat));
  if (IS_PROD) {
    const distDir = path.resolve(__dirname, "dist");
    app.use(
      express.static(distDir, {
        index: false,
        setHeaders(res, filePath) {
          const p = filePath.replace(/\\/g, "/");
          if (HASHED_ASSET.test(p)) res.setHeader("Cache-Control", "public, max-age=31536000, immutable");
          else if (/\/(?:index\.html|sw\.js|manifest\.webmanifest)$/.test(p)) res.setHeader("Cache-Control", "no-cache");
          else res.setHeader("Cache-Control", "public, max-age=86400");
        }
      })
    );
    app.use((req, res, next) => {
      if (req.method !== "GET" && req.method !== "HEAD") return next();
      if (path.extname(req.path)) return next();
      res.setHeader("Cache-Control", "no-cache");
      res.sendFile(path.join(distDir, "index.html"));
    });
  } else {
    const { createServer: createViteServer } = await import("vite");
    const vite = await createViteServer({
      server: { middlewareMode: true },
      appType: "spa"
    });
    app.use(vite.middlewares);
  }
  server.listen(PORT, "0.0.0.0", () => {
    console.log(`Score server listening on http://0.0.0.0:${PORT} (${IS_PROD ? "production" : "development"})`);
  });
  const shutdown = () => {
    clearInterval(heartbeat);
    wss.close();
    server.close(() => process.exit(0));
    setTimeout(() => process.exit(0), 3e3).unref();
  };
  process.on("SIGTERM", shutdown);
  process.on("SIGINT", shutdown);
}
startServer().catch((err) => {
  console.error("Failed to start server:", err);
  process.exit(1);
});
