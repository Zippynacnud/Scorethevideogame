import { MAX_REQUESTS, type CardType } from '../types.ts';
import { argmin } from './bots.ts';
import { boardTiles, dreadBlocks, getLegalMoves, returnTiles, startTiles, passPaths, hexDist, targetGoal } from '../board.ts';
import { calcTotal, canPlayRole, firstOfType, mkDeck } from '../cards.ts';
import { pickTeamColor } from '../colors.ts';
import type {
  ClientMessage,
  MatchPublicState,
  MatchSound,
  PlayerPrivateState,
  ServerDockView,
} from '../mpTypes.ts';
import {
  DEFAULT_MODIFIERS,
  FLOP_SECS,
  FLOP_STREAK,
  activeModNames,
  flopCounts,
  pRun, rollFactor,
  sanitizeModifiers,
  type Modifiers,
  BREAK_EVERY,
  BREAK_SECS,
} from '../modifiers.ts';
import { coinFlip, pickRandom, shuffle } from '../random.ts';
import type { Card, CoinOutcome, Difficulty, Pace, PlayerMeta, Role, Team } from '../types.ts';
import { DIFFICULTY_CFG, aiPickCombo, botChooseMove, botReact, cardScore } from './bots.ts';
import { Piles } from './piles.ts';

type DockTone = '' | 'run' | 'card' | 'ch' | 'atk' | 'def' | 'yel';

type Timer = ReturnType<typeof setTimeout>;

/** A prompt waiting on one player. `cancel` unblocks whoever is awaiting it when the prompt is abandoned. */
interface PendingBase {
  promptId: string;
  cancel: () => void;
  /** Set while the player is offline: after a short wait a CPU answers for them. */
  fallbackTimer?: Timer;
}

interface PendingDock extends PendingBase {
  resolve: (value: string) => void;
}

interface PendingTile extends PendingBase {
  range: number;
  legal: string[];
  resolve: (tileKey: string | null) => void;
}

interface PendingCard extends PendingBase {
  kind: 'discard' | 'challengePick';
  role?: Role;
  resolve: (cards: Card[] | null) => void;
}

/** Everything the phases of a Challenge share. `role` is mutated when a Yellow card swaps sides. */
interface ChallengeCtx {
  att: string;
  def: string;
  both: string[];
  /** The human participants (CPUs need no UI). */
  humans: string[];
  g: number;
  role: Record<string, Role>;
}

type Selection = { p: Card; e: Card | null } | null;
type SayFn = (id: string, other: string) => { big: string; sub?: string; tone: DockTone };

/** How the outside world (a websocket room, or the local single-player session) plugs into a match. */
const BALL_START = '3,6';

export interface MatchHost {
  /** Is this human currently reachable? CPUs should report true. */
  isConnected(playerId: string): boolean;
  /** Match state changed: push fresh `publicState()` + `privateState(id)` to every connected human. */
  stateChanged(): void;
  /** Room code and host id, shown in the public state. */
  meta(): { code: string; hostId: string };
  sound(playerId: string, sound: MatchSound): void;
  toast(playerId: string, message: string): void;
  chipFlash(playerId: string, flash: { playerId: string; color: string; label?: string; durationMs: number }): void;
  confetti(playerId: string): void;
}

export interface MatchPlayerInit {
  id: string;
  team: Team;
  human: boolean;
  name: string;
  color: string;
  /** A CPU's own level; the match level applies if unset. */
  dif?: Difficulty;
}

export interface MatchConfig {
  /** Players in lobby order; turn order interleaves the two teams. */
  players: MatchPlayerInit[];
  pace: Pace;
  dif: Difficulty;
  /** Optional rule modifiers (see modifiers.ts). Anything missing or invalid falls back to off. */
  mods?: Modifiers;
}

export interface MatchOptions {
  /** Coin-roll animation length (ms). */
  rollMs?: number;
  /** Multiplies every pacing delay. Tests use a tiny value. */
  timeScale?: number;
}

const CHALLENGE_TIMER_MS = 12_000;
const LIVE_HINT_DELAY_MS = 6_000;
/** How long an offline player's prompt waits before a CPU answers for them. */
const OFFLINE_PROMPT_FALLBACK_MS = 2_000;

/**
 * The one and only Score rules engine. It runs identically inside the multiplayer server
 * and inside the browser for single-player; each plugs in through a `MatchHost`.
 */
const SEND_BACK_MS = 10000;
const CPU_HELP_MS = 1200;

export class MatchEngine {
  pace: Pace = 'Live';
  dif: Difficulty = 'med';
  /** Each player's CPU level (used when a CPU, or a stand-in, chooses for them). */
  private levels: Record<string, Difficulty> = {};
  paused = false;
  private active = false;
  private emitQueued = false;
  private readonly host: MatchHost;
  private readonly rollMs: number;
  private mods: Modifiers = DEFAULT_MODIFIERS;
  /** The score announcement, kept so nothing still unwinding after the game ends can replace it. */
  private finalDock: Record<string, PlayerPrivateState['dock']> = {};
  /** Equalizer: what each player's next flip will be. */
  private eqNext: Record<string, CoinOutcome> = {};
  /** Flop: each player's current run of identical coin results. */
  private flopStreak: Record<string, { type: CoinOutcome | null; count: number }> = {};
  /** Flop: game-milliseconds of block each player has left. */
  private blockMs: Record<string, number> = {};
  private blockLoops = new Set<string>();
  /** True from the moment a player commits to an action until it finishes. */
  private inAction: Record<string, boolean> = {};
  private readonly timeScale: number;

  // Match state
  private gid = 0;
  private over = false;
  private winnerTeam: Team | null = null;
  private winnerId: string | null = null;
  private turnPlayerId = '';
  private order: string[] = [];
  private matchPlayers: Record<string, PlayerMeta> = {};
  private pos: Record<string, string> = {};
  private hands: Record<string, Card[]> = {};
  private trophies: Record<string, number> = {};
  private busy: Record<string, boolean> = {};
  private drawing: Record<string, boolean> = {};
  private piles!: Piles;
  private spinSeq = 0;
  private promptSeq = 0;

  private dockByPlayer: Record<string, ServerDockView> = {};
  private legalMovesByPlayer: Record<string, string[]> = {};
  private requests: Record<string, CardType[]> = {};
  private flips = 0;
  /** Soccer: who has the ball, team scores, and seconds left before the next kickoff. */
  private holder: string | null = null;
  private score: Record<Team, number> = { B: 0, T: 0 };
  private kickLeft = 0;
  /** Soccer, Turns pace: the team that was just scored on, so it plays next. */
  private kickTeam: Team | null = null;
  /** Soccer: where the ball lies while nobody holds it. */
  private ballAt = BALL_START;
  private breakDue = false;
  /** Seconds left in the current trading break; 0 when play is running. */
  private breakLeft = 0;
  /** Keyed by who owes a card back. */
  private swaps: Record<string, { toId: string; gotCardId: number }> = {};
  private tilePromptIdByPlayer: Record<string, string | undefined> = {};
  private pickModeByPlayer: Record<string, PlayerPrivateState['pickMode']> = {};
  private idleByPlayer: Record<string, boolean> = {};
  private runCardPickByPlayer: Record<string, Card | undefined> = {};

  private pendingDock: Record<string, PendingDock | null> = {};
  private pendingTile: Record<string, PendingTile | null> = {};
  private pendingCard: Record<string, PendingCard | null> = {};

  constructor(host: MatchHost, opts: MatchOptions = {}) {
    this.host = host;
    this.rollMs = opts.rollMs ?? 680;
    this.timeScale = opts.timeScale ?? 1;
  }

  // ---- Public API -----------------------------------------------------------------------

  get isOver(): boolean {
    return this.over;
  }

  get isActive(): boolean {
    return this.active;
  }

  setDifficulty(dif: Difficulty) {
    this.dif = dif;
  }

  setPlayerColor(playerId: string, color: string) {
    const target = this.matchPlayers[playerId];
    if (!target || target.color === color) return;
    const prevColor = target.color;
    const clashCpu = this.order.find(
      (id) => id !== playerId && !this.matchPlayers[id]?.human && this.matchPlayers[id]?.color === color
    );
    target.color = color;
    if (clashCpu && this.matchPlayers[clashCpu]) {
      const used = this.order.filter((id) => id !== clashCpu).map((id) => this.matchPlayers[id].color);
      this.matchPlayers[clashCpu].color = !used.includes(prevColor)
        ? prevColor
        : pickTeamColor(this.matchPlayers[clashCpu].team, used);
    }
    this.emit();
  }

  setPaused(paused: boolean) {
    this.paused = paused;
  }

  /** Abandon the running match; in-flight flows exit on their next tick. */
  stop() {
    this.gid += 1;
    this.active = false;
    this.paused = false;
    this.cancelAllPrompts();
  }

  humanIds(): string[] {
    return this.order.filter((id) => this.matchPlayers[id]?.human);
  }

  /** A human's connection dropped: grey them out, stop idle actions, and resolve any active prompts quickly. */
  playerDisconnected(playerId: string) {
    this.settleSwapsFor(playerId);
    if (this.idleByPlayer[playerId] && this.pendingDock[playerId]) {
      const pd = this.pendingDock[playerId]!;
      this.pendingDock[playerId] = null;
      this.idleByPlayer[playerId] = false;
      this.clearPromptFallback(playerId);
      pd.resolve('offline');
    } else {
      this.schedulePromptFallback(playerId);
    }
    this.refreshTilePrompts();
    this.emit();
  }

  playerReconnected(playerId: string) {
    this.clearPromptFallback(playerId);
    this.refreshTilePrompts();
    this.emit();
  }

  /** A human left for good mid-match: a CPU takes over their seat. */
  convertToCpu(playerId: string) {
    const m = this.matchPlayers[playerId];
    if (!m) return;
    this.settleSwapsFor(playerId);
    m.human = false;
    m.n = 'CPU';
    m.f = 'CPU';
    this.levels[playerId] = 'med';
    this.clearPromptFallback(playerId);
    this.resolveDisconnectedAsBot(playerId);
    this.refreshTilePrompts();
    this.emit();
  }

  private boardPlayers(): Record<string, PlayerMeta> {
    const out: Record<string, PlayerMeta> = {};
    for (const id of this.order) {
      const m = this.matchPlayers[id];
      if (!m) continue;
      out[id] = { ...m, connected: this.host.isConnected(id) };
    }
    return out;
  }

  private refreshTilePrompts() {
    const bp = this.boardPlayers();
    for (const id of Object.keys(this.pendingTile)) {
      const pt = this.pendingTile[id];
      if (!pt) continue;
      const legal = getLegalMoves(id, pt.range, bp, this.order, this.pos, this.marks(), this.busy, this.mods.portals, this.mods.bigboard);
      pt.legal = legal;
      this.legalMovesByPlayer[id] = legal;
      if (!legal.length) {
        this.pendingTile[id] = null;
        this.tilePromptIdByPlayer[id] = undefined;
        this.clearPromptFallback(id);
        pt.resolve(null);
      }
    }
  }

  publicState(): MatchPublicState {
    const { code, hostId } = this.host.meta();
    const players: MatchPublicState['players'] = {};
    for (const id of this.order) {
      const m = this.matchPlayers[id];
      if (!m) continue;
      players[id] = { ...m, connected: this.host.isConnected(id), handCount: (this.hands[id] || []).length };
    }
    return {
      code,
      hostId,
      live: this.pace === 'Live',
      dif: this.dif,
      mods: this.mods,
      over: this.over,
      winnerTeam: this.winnerTeam,
      winnerId: this.winnerId,
      turnPlayerId: this.turnPlayerId,
      order: this.order,
      players,
      pos: { ...this.pos },
      trophies: { ...this.trophies },
      soccer: this.mods.soccer ? { holder: this.holder, tile: this.holder ? this.pos[this.holder] : this.ballAt } : null,
    };
  }

  /** Flip and the other dock buttons can't be used mid-swap, so say what to do instead of offering them. */
  /** What movement and CPUs treat as trophies: in Soccer only the ball carrier "has three". */
  private marks(): Record<string, number> {
    if (!this.mods.soccer) return this.trophies;
    return Object.fromEntries(this.order.map((p) => [p, p === this.holder ? 3 : 0]));
  }

  /** Teammates the carrier has a clear line to, with the route. Only opponents block it. */
  private passTargets(w: string): { id: string; path: string[] }[] {
    if (!this.mods.soccer || this.holder !== w || this.over || this.kickLeft) return [];
    const team = this.matchPlayers[w].team;
    const blocked = new Set(this.order.filter((q) => this.matchPlayers[q].team !== team).map((q) => this.pos[q]));
    return this.teammates(w).flatMap((mate) => {
      if (this.busy[mate] || !this.host.isConnected(mate)) return [];
      const path = passPaths(this.pos[w], this.pos[mate], this.mods.bigboard, this.mods.portals).find(
        (route) => !route.slice(1, -1).some((k) => blocked.has(k))
      );
      return path ? [{ id: mate, path }] : [];
    });
  }

  /**
   * CPU defense: the reachable tile that cuts the most open passing lines. Null when there is nothing to cut,
   * or the carrier can be challenged right now.
   */
  private blockTile(w: string, legal: string[]): string | null {
    const carrier = this.holder;
    if (!carrier) return null;
    const team = this.matchPlayers[carrier].team;
    if (this.matchPlayers[w].team === team || legal.includes(this.pos[carrier])) return null;
    const standing = new Set(
      this.order.filter((q) => q !== w && this.matchPlayers[q].team !== team).map((q) => this.pos[q])
    );
    const open = this.teammates(carrier).flatMap((mate) =>
      passPaths(this.pos[carrier], this.pos[mate], this.mods.bigboard, this.mods.portals)
        .map((path) => path.slice(1, -1))
        .filter((between) => between.length && !between.some((k) => standing.has(k)))
    );
    const cuts = (k: string) => open.filter((between) => between.includes(k)).length;
    const best = Math.max(0, ...legal.map(cuts));
    if (!best) return null;
    return argmin(legal.filter((k) => cuts(k) === best), (k) => hexDist(k, this.pos[carrier]));
  }

  /** A turn prompt (Flip, or Run and Card) is waiting on this player. */
  private canPassNow(w: string): boolean {
    const d = this.dockByPlayer[w];
    return Boolean(this.pendingDock[w] && d?.kind === 'message' && d.buttons?.some((b) => b.value === 'f' || b.value === 'run'));
  }

  private pass(w: string, to: string) {
    if (!this.passTargets(w).some((t) => t.id === to)) return;
    this.holder = to;
    this.host.sound(w, 'move');
    this.emit();
  }

  private goalScored(w: string, g: number) {
    const team = this.matchPlayers[w].team;
    const mine = this.order.filter((p) => this.matchPlayers[p].team === team);
    this.score[team]++;
    for (const p of mine) this.trophies[p] = this.score[team];
    if (this.score[team] >= 3) return this.winGame(w);
    this.holder = null;
    this.ballAt = BALL_START;
    for (const t of ['B', 'T'] as Team[]) {
      const side = this.order.filter((p) => this.matchPlayers[p].team === t);
      const spots = startTiles(t, side.length, this.mods.bigboard);
      side.forEach((p, i) => (this.pos[p] = spots[i]));
    }
    this.kickTeam = team === 'B' ? 'T' : 'B';
    this.kickLeft = 3;
    void (async () => {
      while (this.kickLeft > 0 && !this.over) {
        this.emit();
        await this.sleep(1000, g);
        this.kickLeft--;
      }
      this.emit();
    })().catch(() => {});
  }

  private dockFor(id: string): ServerDockView {
    if (this.over && this.finalDock[id]) return this.finalDock[id];
    if (!this.over && this.kickLeft) {
      return { kind: 'message', big: 'Goal!', sub: `Kickoff in ${this.kickLeft}`, tone: 'run' };
    }
    if (!this.over && this.breakLeft) {
      const sub = this.swaps[id] ? 'Tap a card to send back' : 'Trade cards with your team';
      return { kind: 'message', big: `Break ${this.breakLeft}s`, sub, tone: 'card' };
    }
    const dock: ServerDockView = this.dockByPlayer[id] || { kind: 'message', big: 'Score', sub: '' };
    if (this.over || dock.kind !== 'message' || !dock.buttons?.length || !this.swapping(id)) return dock;
    const label = this.swaps[id] ? 'Send a card back first' : 'Waiting for card…';
    return { ...dock, buttons: [{ value: 'swap-wait', label, alt: true, disabled: true }] };
  }

  privateState(id: string): PlayerPrivateState {
    return {
      myId: id,
      myTeam: this.matchPlayers[id]?.team ?? 'B',
      hand: this.hands[id] || [],
      legalMoves: this.over ? [] : this.legalMovesByPlayer[id] || [],
      passTargets: this.canPassNow(id) ? this.passTargets(id) : [],
      tilePromptId: this.over ? undefined : this.tilePromptIdByPlayer[id],
      team: {
        requests: this.requests[id] || [],
        open: this.canTrade(),
        mates: Object.fromEntries(this.teammates(id).map((m) => [m, this.wants(m)])),
        owe: this.swaps[id] || null,
        waitingOn: Object.keys(this.swaps).find((p) => this.swaps[p].toId === id) || null,
      },
      dock: this.dockFor(id),
      pickMode: this.over ? null : this.pickModeByPlayer[id] || null,
      idle: this.over ? false : !!this.idleByPlayer[id],
    };
  }

  /**
   * Request a state push. Many engine steps change state several times in one synchronous run
   * (play a card, draw up, set the dock message...), so pushes are coalesced into a single
   * `stateChanged()` per tick. State is read when it flushes, so nothing is ever stale.
   */
  private emit() {
    // Anyone choosing a tile must see the board as it is now: others keep moving in Live pace.
    this.refreshTilePrompts();
    if (!this.active || this.emitQueued) return;
    this.emitQueued = true;
    queueMicrotask(() => {
      this.emitQueued = false;
      if (this.active) this.host.stateChanged();
    });
  }

  /** Player input (game:* messages). Callers must already have validated the payload shape. */
  handle(playerId: string, msg: ClientMessage) {
    const acts = msg.type === 'game:dockPick' || msg.type === 'game:tilePick' || msg.type === 'game:playRunCard';
    if (acts && this.swapping(playerId)) {
      this.host.toast(playerId, 'Finish the card swap first');
      return;
    }
    switch (msg.type) {
      case 'game:pass': {
        const p = this.pendingDock[playerId];
        if (!p || !this.canPassNow(playerId) || !this.passTargets(playerId).some((t) => t.id === msg.toId)) return;
        this.pendingDock[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve(`pass:${msg.toId}`);
        return;
      }
      case 'game:dockPick': {
        const p = this.pendingDock[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        this.pendingDock[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve(msg.value);
        return;
      }

      case 'game:tilePick': {
        const p = this.pendingTile[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        if (!p.legal.includes(msg.tileKey)) return;
        this.pendingTile[playerId] = null;
        this.legalMovesByPlayer[playerId] = [];
        this.tilePromptIdByPlayer[playerId] = undefined;
        this.clearPromptFallback(playerId);
        p.resolve(msg.tileKey);
        return;
      }

      case 'game:cardPick': {
        const p = this.pendingCard[playerId];
        if (!p || p.promptId !== msg.promptId) return;
        const hand = this.hands[playerId] || [];
        const picked: Card[] = [];
        for (const id of msg.cardIds) {
          const found = hand.find((c) => c.id === id && !picked.includes(c));
          if (!found) return;
          picked.push(found);
        }

        if (p.kind === 'discard') {
          if (picked.length !== 1) return;
        } else if (p.kind === 'challengePick') {
          if (picked.length < 1 || picked.length > 2) return;
          const role = p.role!;
          const primary = picked.find((c) => canPlayRole(c, role));
          if (!primary) return;
          const rest = picked.filter((c) => c !== primary);
          if (rest.length > 0 && (rest.length > 1 || rest[0].t !== 'en' || this.noEnergy(playerId))) return;
        }

        this.pendingCard[playerId] = null;
        this.pickModeByPlayer[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve(picked);
        return;
      }

      case 'game:playRunCard': {
        if (!this.active || this.over) return;
        if (!this.idleByPlayer[playerId] || this.busy[playerId]) {
          this.host.toast(playerId, 'Play Run cards between moves');
          return;
        }
        const pd = this.pendingDock[playerId];
        if (!pd) return;
        const hand = this.hands[playerId] || [];
        const card =
          msg.cardId !== undefined
            ? hand.find((c) => c.id === msg.cardId && c.t === 'run')
            : firstOfType(hand, 'run');
        if (!card) return;
        const twoMoves = getLegalMoves(
          playerId,
          2,
          this.boardPlayers(),
          this.order,
          this.pos,
          this.marks(),
          this.busy,
          this.mods.portals, this.mods.bigboard
        );
        if (!twoMoves.length) {
          this.host.toast(playerId, 'No legal moves');
          return;
        }
        this.runCardPickByPlayer[playerId] = card;
        this.pendingDock[playerId] = null;
        this.clearPromptFallback(playerId);
        pd.resolve('r');
        return;
      }

      case 'game:request': {
        if (!this.active || this.over || !this.canTrade() || !this.teammates(playerId).length) return;
        this.requests[playerId] = [...new Set(msg.cardTypes)].slice(0, MAX_REQUESTS);
        this.emit();
        this.cpuHelp();
        return;
      }

      case 'game:send': {
        if (!this.active || this.over || !this.canTrade()) return;
        const card = (this.hands[playerId] || []).find((c) => c.id === msg.cardId);
        if (!card || !this.teammates(playerId).includes(msg.toId)) return;
        if (!this.wants(msg.toId).includes(card.t)) return;
        if (!this.giveCard(playerId, msg.toId, card)) this.host.toast(playerId, 'Not right now. Try again in a moment');
        return;
      }

      case 'game:sendBack': {
        const swap = this.swaps[playerId];
        const card = (this.hands[playerId] || []).find((c) => c.id === msg.cardId);
        if (!this.active || this.over || !swap || !card || card.id === swap.gotCardId) return;
        if (this.busy[playerId] || this.pickModeByPlayer[playerId]) return;
        this.payBack(playerId, card);
        return;
      }


    }
  }

  private nextPromptId(): string {
    this.promptSeq += 1;
    return `pr_${this.gid}_${this.promptSeq}`;
  }

  private pendingsOf(playerId: string): PendingBase[] {
    return [
      this.pendingDock[playerId],
      this.pendingTile[playerId],
      this.pendingCard[playerId],
    ].filter((p): p is NonNullable<typeof p> => Boolean(p));
  }

  private clearPromptFallback(playerId: string) {
    for (const p of this.pendingsOf(playerId)) {
      if (p.fallbackTimer) clearTimeout(p.fallbackTimer);
      p.fallbackTimer = undefined;
    }
  }

  private schedulePromptFallback(playerId: string) {
    this.clearPromptFallback(playerId);
    for (const p of this.pendingsOf(playerId)) {
      p.fallbackTimer = setTimeout(() => {
        if (this.pendingsOf(playerId).includes(p)) this.resolveDisconnectedAsBot(playerId);
      }, OFFLINE_PROMPT_FALLBACK_MS);
    }
  }

  private resolveDisconnectedAsBot(playerId: string) {
    const d = this.pendingDock[playerId];
    if (d) {
      this.pendingDock[playerId] = null;
      if (this.idleByPlayer[playerId]) {
        this.idleByPlayer[playerId] = false;
        d.resolve('offline');
      } else {
        d.resolve('n');
      }
    }
    const t = this.pendingTile[playerId];
    if (t) {
      this.pendingTile[playerId] = null;
      this.legalMovesByPlayer[playerId] = [];
      this.tilePromptIdByPlayer[playerId] = undefined;
      const pick = t.legal.length
        ? botChooseMove(
            playerId,
            t.legal,
            this.boardPlayers(),
            this.order,
            this.pos,
            this.marks(),
            this.busy,
            this.dif,
            this.hands[playerId],
            this.mods.portals,
            (p, tile) => this.noEnergy(p, tile),
            this.mods.bigboard
          )
        : null;
      t.resolve(pick);
    }
    const c = this.pendingCard[playerId];
    if (c) {
      this.pendingCard[playerId] = null;
      this.pickModeByPlayer[playerId] = null;
      if (c.kind === 'discard') {
        const hand = this.hands[playerId] || [];
        c.resolve(hand.length ? [hand[0]] : null);
      } else if (c.kind === 'challengePick' && c.role) {
        const picked = aiPickCombo(this.challengeHand(playerId), c.role, this.levels[playerId]);
        c.resolve(picked ? (picked.e ? [picked.p, picked.e] : [picked.p]) : null);
      } else {
        c.resolve(null);
      }
    }
  }

  private cancelPlayerPrompts(playerId: string) {
    this.clearPromptFallback(playerId);
    this.pendingDock[playerId]?.cancel();
    this.pendingDock[playerId] = null;
    this.pendingTile[playerId]?.cancel();
    this.pendingTile[playerId] = null;
    this.pendingCard[playerId]?.cancel();
    this.pendingCard[playerId] = null;
    this.legalMovesByPlayer[playerId] = [];
    this.tilePromptIdByPlayer[playerId] = undefined;
    this.pickModeByPlayer[playerId] = null;
    this.idleByPlayer[playerId] = false;
  }

  private cancelAllPrompts() {
    for (const id of Object.keys(this.pendingDock)) this.cancelPlayerPrompts(id);
  }

  private sleep(ms: number, g: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const wait = () => {
        if (g !== this.gid) reject(new Error('stale'));
        else if (this.paused) setTimeout(wait, 100);
        else resolve();
      };
      setTimeout(wait, ms * this.timeScale);
    });
  }

  private startChallengeTimer(
    ms: number,
    g: number,
    onExpire: () => void
  ): { cancel: () => void; remainingMs: () => number } {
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
      remainingMs: () => (this.timeScale > 0 ? Math.ceil(remaining / this.timeScale) : 0),
    };
  }

  /** Dread: would player `p` be barred from Energy in a Challenge on `tile`? */
  private noEnergy(p: string, tile: string = this.pos[p]): boolean {
    return this.mods.dread && dreadBlocks(this.teamOf(p), tile, this.mods.dreadZoneIdx, this.mods.bigboard);
  }

  /** The cards `p` can actually put into a Challenge on `tile`. */
  private challengeHand(p: string, tile?: string): Card[] {
    const hand = this.hands[p] || [];
    return this.noEnergy(p, tile) ? hand.filter((c) => c.t !== 'en') : hand;
  }

  private teamOf(p: string): Team {
    return this.matchPlayers[p].team;
  }

  private drawCard(p: string): Card | undefined {
    return this.piles.draw(this.teamOf(p));
  }

  private discard(p: string, c: Card) {
    this.piles.discard(this.teamOf(p), c);
  }

  /** Does any opponent of `w` hold all 3 trophies (and so threaten to score)? */
  private foeHasThreat(w: string): boolean {
    const team = this.teamOf(w);
    return this.order.some((e) => this.teamOf(e) !== team && this.trophies[e] >= 3);
  }

  private drawUp(p: string) {
    let drew = false;
    // A card still owed, or still to come back, doesn't count against the five-card hand.
    const size = 5 + (this.swaps[p] ? 1 : 0) - (Object.values(this.swaps).some((s) => s.toId === p) ? 1 : 0);
    while ((this.hands[p] || []).length < size) {
      const c = this.drawCard(p);
      if (!c) break;
      this.hands[p].push(c);
      drew = true;
    }
    if (drew) this.emit();
  }

  private useCard(p: string, c: Card, emit = true) {
    this.hands[p] = this.hands[p].filter((x) => x !== c);
    this.discard(p, c);
    if (emit) this.emit();
  }

  private setPlayerMsg(
    playerId: string,
    big: string,
    sub?: string,
    tone: DockTone = '',
    opts?: { timerMs?: number; timerKey?: string; subDelayMs?: number; subKey?: string }
  ) {
    this.dockByPlayer[playerId] = {
      kind: 'message',
      big,
      sub,
      tone,
      ...(opts?.subDelayMs !== undefined ? { subDelayMs: opts.subDelayMs, subKey: opts.subKey } : undefined),
      ...(opts?.timerMs !== undefined ? { timerMs: opts.timerMs, timerKey: opts.timerKey } : undefined),
    };
    this.emit();
  }

  private askDockPrompt(
    playerId: string,
    big: string,
    sub: string | undefined,
    tone: DockTone,
    opts: [string, string][],
    timer?: { timerMs?: number; timerKey?: string }
  ): Promise<string> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big,
        sub,
        tone,
        promptId,
        ...(timer?.timerMs !== undefined ? { timerMs: timer.timerMs, timerKey: timer.timerKey || promptId } : undefined),
        buttons: opts.map(([label, value], i) => ({ label, value, alt: i > 0 })),
      };
      this.pendingDock[playerId] = {
        promptId,
        resolve,
        cancel: () => resolve('lock'),
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }

  private pickTilePrompt(playerId: string, legal: string[], range: number): Promise<string | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.legalMovesByPlayer[playerId] = legal;
      this.tilePromptIdByPlayer[playerId] = promptId;
      this.pendingTile[playerId] = {
        promptId,
        range,
        legal,
        resolve,
        cancel: () => resolve(null),
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }

  private pickDiscardPrompt(playerId: string, sub = 'You drew a card · tap one to discard'): Promise<Card | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big: 'Card',
        sub,
        ...(this.pace === 'Live' ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: promptId } : undefined),
        tone: 'card',
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: 'discard' };
      this.pendingCard[playerId] = {
        promptId,
        kind: 'discard',
        resolve: (cards) => resolve(cards?.[0] || null),
        cancel: () => resolve(null),
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }

  private pickChallengeCardsPrompt(
    playerId: string,
    role: Role,
    timer?: { timerMs?: number; timerKey?: string }
  ): Promise<{ p: Card; e: Card | null } | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      const noEnergy = this.noEnergy(playerId);
      const need = role === 'atk' ? 'an Attack' : 'a Defense';
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big: role === 'atk' ? 'Attack' : 'Defend',
        sub: noEnergy
          ? `Dread: no Energy. Pick ${need} or Midfielder card`
          : `Pick ${need} or Midfielder card, plus an optional Energy`,
        // The Dread notice shows at once: it explains why Energy cards can't be picked.
        ...(this.pace === 'Live' && !noEnergy ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: promptId } : undefined),
        tone: role,
        ...(timer?.timerMs !== undefined ? { timerMs: timer.timerMs, timerKey: timer.timerKey || promptId } : undefined),
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: 'challengePick', role, noEnergy };
      this.pendingCard[playerId] = {
        promptId,
        kind: 'challengePick',
        role,
        resolve: (cards) => {
          if (!cards || !cards.length) return resolve(null);
          const p = cards.find((c) => canPlayRole(c, role));
          if (!p) return resolve(null);
          const e = noEnergy ? null : cards.find((c) => c !== p && c.t === 'en') || null;
          resolve({ p, e });
        },
        cancel: () => resolve(null),
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }

  /** Spaces a coin RUN moves: 1, or up to 2 with Burst. */
  private coinRunRange(): number {
    return this.mods.burst ? 2 : 1;
  }

  /** Equalizer: each player's own flips go Run, Card, Run, Card. The roll still plays out; only the result is fixed. */
  private equalizerFlip(w: string): CoinOutcome {
    const out = this.eqNext[w] ?? 'RUN';
    this.eqNext[w] = out === 'RUN' ? 'CARD' : 'RUN';
    return out;
  }

  /** What the Equalizer will give this player next, for the flip prompt. Empty when the modifier is off. */
  private equalizerHint(w: string): string {
    if (!this.mods.equalizer) return '';
    return `Next: ${(this.eqNext[w] ?? 'RUN') === 'RUN' ? 'Run' : 'Card'}`;
  }

  /** The turn prompt's buttons: one coin, or with Freedom a choice of the two sides. */
  private flipButtons(): [string, string][] {
    return this.mods.freedom ? [['Run', 'run'], ['Card', 'card']] : [['Flip coin', 'f']];
  }

  /** Freedom: a CPU draws when it can't attack (and sometimes when it can't defend), otherwise it runs. */
  private cpuPick(w: string): CoinOutcome {
    if ((this.marks()[w] || 0) >= 3) return 'RUN';
    const has = (t: CardType) => (this.hands[w] || []).some((c) => c.t === t || c.t === 'mid');
    return !has('atk') || (!has('def') && Math.random() < 0.5) ? 'CARD' : 'RUN';
  }

  /** `pressed` is the button a person used; it only decides the outcome under Freedom. */
  private async spinCoin(w: string, g: number, pressed?: string): Promise<CoinOutcome> {
    await this.waitSwap(w, g);
    const out: CoinOutcome = this.mods.freedom
      ? this.matchPlayers[w].human
        ? pressed === 'card' ? 'CARD' : 'RUN'
        : this.cpuPick(w)
      : this.mods.equalizer ? this.equalizerFlip(w) : coinFlip(pRun(this.mods));
    this.countFlip(g);
    const rollMs = Math.max(1, Math.round(this.rollMs * rollFactor(this.mods)));
    const isHuman = this.matchPlayers[w].human;
    const cols = ['#7ed957', '#ff3131', '#fddc5c', '#38b6ff'];

    if (isHuman) {
      this.spinSeq += 1;
      this.dockByPlayer[w] = { kind: 'coin', outcome: out, spinKey: this.spinSeq };
      this.emit();
    } else if (this.pace === 'Turns') {
      for (const id of this.humanIds()) {
        this.dockByPlayer[id] = { kind: 'message', big: `${this.matchPlayers[w].f} flips…`, sub: 'Watch its name' };
      }
      this.emit();
    }

    // Broadcast silent chip flash to other players (and never audio to other players)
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

    const endColor = out === 'RUN' ? '#5ec164' : '#ff3131';
    for (const id of this.humanIds()) {
      if (id !== w) this.host.chipFlash(id, { playerId: w, color: endColor, label: out, durationMs: 1200 });
    }
    this.recordFlop(w, out, g);
    return out;
  }

  private sendCorner(p: string) {
    const others = this.order.filter((q) => q !== p).map((q) => this.pos[q]);
    // Nobody is sent back on top of a loose ball.
    if (this.mods.soccer && !this.holder) others.push(this.ballAt, this.ballAt);
    this.pos[p] = pickRandom(returnTiles(this.matchPlayers[p].team, others, this.mods.bigboard));
  }

  private winGame(w: string) {
    if (this.over) return; // a second goal at the same moment must not replace the first winner
    this.over = true;
    this.winnerId = w;
    this.winnerTeam = this.matchPlayers[w].team;

    for (const id of this.humanIds()) {
      const onWinningTeam = this.matchPlayers[id].team === this.winnerTeam;
      this.host.sound(id, onWinningTeam ? 'win' : 'lose');
      if (onWinningTeam) this.host.confetti(id);

      const big = w === id ? 'You score!' : onWinningTeam ? 'Your team scores!' : `${this.matchPlayers[w].f} scores`;
      const sub = onWinningTeam ? 'Your team wins the game' : 'Better luck next time';
      this.dockByPlayer[id] = {
        kind: 'message',
        big,
        sub,
        tone: onWinningTeam ? 'run' : 'card',
      };
      this.finalDock[id] = this.dockByPlayer[id];
    }
    this.cancelAllPrompts();
    this.emit();
  }

  /** Show each side of a Challenge its own message (and a neutral one to everyone else in Turns pace). */
  private challengeSay(ctx: ChallengeCtx, fn: SayFn) {
    if (this.over) return;
    const { att, def, both, humans } = ctx;
    for (const id of humans) {
      const other = id === att ? def : att;
      this.dockByPlayer[id] = { kind: 'message', ...fn(id, other) };
    }
    if (this.pace === 'Turns') {
      for (const id of this.humanIds()) {
        if (!both.includes(id)) {
          this.dockByPlayer[id] = {
            kind: 'message',
            big: `${this.matchPlayers[att].f} vs ${this.matchPlayers[def].f}`,
            sub: 'Challenge in progress',
            tone: 'ch',
          };
        }
      }
    }
    this.emit();
  }

  /** A Challenge: reactions (Yellow/Red) -> card picks -> reveal -> optional tie-break -> trophy. */
  private async runChallenge(att: string, def: string, g: number) {
    // A Challenge calls off either player's swap: the sent card goes home before the Challenge starts.
    this.cancelSwapsFor(att);
    this.cancelSwapsFor(def);
    this.busy[att] = true;
    this.busy[def] = true;
    this.cancelPlayerPrompts(att);
    this.cancelPlayerPrompts(def);

    const both = [att, def];
    const ctx: ChallengeCtx = {
      att,
      def,
      both,
      humans: both.filter((id) => this.matchPlayers[id]?.human),
      g,
      role: { [att]: 'atk', [def]: 'def' },
    };

    try {
      await this.sleep(320, g);
      this.challengeSay(ctx, (id) => ({
        big: 'Challenge!',
        sub: `${att === id ? 'You attack ' : `${this.matchPlayers[att].f} attacks `}${
          def === id ? 'you' : this.matchPlayers[def].f
        }`,
        tone: 'ch',
      }));
      for (const id of ctx.humans) this.host.sound(id, 'beepLow');
      await this.sleep(ctx.humans.length ? 850 : 550, g);

      if ((await this.challengeReactions(ctx)) === 'kamikaze') return;
      // If someone scored while this challenge was unfolding, the game is over: stop here, award nothing.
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
  private async challengeReactions(ctx: ChallengeCtx): Promise<'proceed' | 'kamikaze'> {
    const { att, def, both, humans: humanParticipants, g, role } = ctx;
    const sayParticipants = (fn: SayFn) => this.challengeSay(ctx, fn);
    let cur = att;
    let passes = 0;
    while (passes < 2) {
      const o = cur === att ? def : att;
      const y = firstOfType(this.hands[cur], 'yel');
      const r = firstOfType(this.hands[cur], 'red');
      let act: 'y' | 'r' | 'n' = 'n';

      if (this.matchPlayers[cur].human && this.host.isConnected(cur)) {
        if (y || r) {
          const yrKey = `yr_${g}_${++this.promptSeq}`;
          if (this.matchPlayers[o].human && this.host.isConnected(o)) {
            this.setPlayerMsg(o, 'Before the countdown', `Waiting for ${this.matchPlayers[cur].f}…`, 'ch', {
              timerMs: CHALLENGE_TIMER_MS,
              timerKey: yrKey,
            });
          }
          const op: [string, string][] = [];
          if (y) op.push([this.pace === 'Live' ? 'Yellow' : 'Yellow · reverse', 'y']);
          if (r) op.push([this.pace === 'Live' ? 'Red' : 'Red · kamikaze', 'r']);
          op.push(['Play cards', 'n']);
          const yrTimer = this.startChallengeTimer(CHALLENGE_TIMER_MS, g, () => {
            const pd = this.pendingDock[cur];
            if (!pd) return;
            this.pendingDock[cur] = null;
            this.clearPromptFallback(cur);
            pd.resolve('n');
          });
          try {
            act = (await this.askDockPrompt(
              cur,
              'Before the countdown',
              `You are ${role[cur] === 'atk' ? 'attacking' : 'defending'}`,
              role[cur],
              op,
              { timerMs: CHALLENGE_TIMER_MS, timerKey: yrKey }
            )) as 'y' | 'r' | 'n';
          } finally {
            yrTimer.cancel();
          }
        }
      } else if (!this.matchPlayers[cur].human) {
        act = botReact(cur, o, role, { ...this.hands, [cur]: this.challengeHand(cur) }, this.marks(), this.matchPlayers, this.levels[cur]);
      } else {
        act = 'n';
      }

      if (act === 'y' && !y) act = 'n';
      if (act === 'r' && !r) act = 'n';

      if (act === 'y' && y) {
        this.useCard(cur, y);
        const tmp = role[att];
        role[att] = role[def];
        role[def] = tmp;
        for (const id of humanParticipants) {
          this.host.sound(id, 'beepHigh');
        }
        sayParticipants((id) => ({
          big: 'Yellow card',
          sub: `${cur === id ? 'You' : this.matchPlayers[cur].f} reversed the roles · you now ${
            role[id] === 'atk' ? 'attack' : 'defend'
          }`,
          tone: 'yel',
        }));
        await this.sleep(humanParticipants.length ? 1000 : 650, g);
        passes = 0;
      } else if (act === 'r' && r) {
        this.useCard(cur, r);
        for (const id of humanParticipants) {
          this.host.sound(id, 'boom');
        }
        sayParticipants(() => ({
          big: 'Red card',
          sub: 'Kamikaze! Both hands are discarded. No trophy.',
          tone: 'card',
        }));
        await this.sleep(humanParticipants.length ? 1450 : 760, g);
        both.forEach((p) => {
          this.hands[p].forEach((c) => this.discard(p, c));
          this.hands[p] = [];
          // A red-carded carrier drops the ball where they stood.
          if (this.holder === p) {
            this.ballAt = this.pos[p];
            this.holder = null;
          }
          this.sendCorner(p);
        });
        both.forEach((p) => this.drawUp(p));
        return 'kamikaze';
      } else {
        passes += 1;
      }
      cur = o;
    }
    return 'proceed';
  }

  /** Both sides choose cards at once (humans against a shared timer; CPUs instantly). */
  private async challengePicks(ctx: ChallengeCtx): Promise<Record<string, Selection>> {
    const { att, def, both, humans: humanParticipants, g, role } = ctx;
    const sel: Record<string, { p: Card; e: Card | null } | null> = {};
    const pickKey = `chp_${g}_${++this.promptSeq}`;
    const pickTimer = humanParticipants.length
      ? this.startChallengeTimer(CHALLENGE_TIMER_MS, g, () => {
          for (const p of both) {
            const pending = this.pendingCard[p];
            if (!this.matchPlayers[p].human || !pending || pending.kind !== 'challengePick') continue;
            this.pendingCard[p] = null;
            this.pickModeByPlayer[p] = null;
            this.clearPromptFallback(p);
            const playable = (this.hands[p] || []).filter((c) => canPlayRole(c, role[p]));
            const randCard = playable.length ? pickRandom(playable) : null;
            if (randCard) this.host.toast(p, 'Time up · random card played');
            pending.resolve(randCard ? [randCard] : null);
          }
        })
      : null;

    try {
      await Promise.all(
        both.map(async (p) => {
          if (this.matchPlayers[p].human && this.host.isConnected(p)) {
            const canPlay = this.hands[p].some((c) => canPlayRole(c, role[p]));
            if (!canPlay) {
              sel[p] = null;
              const other = p === att ? def : att;
              if (this.matchPlayers[other].human && this.host.isConnected(other)) {
                this.setPlayerMsg(p, 'No playable card', `Waiting for ${this.matchPlayers[other].f}…`, 'ch', {
                  timerMs: pickTimer ? pickTimer.remainingMs() : CHALLENGE_TIMER_MS,
                  timerKey: pickKey,
                });
              }
              return;
            }
            const picked = await this.pickChallengeCardsPrompt(p, role[p], {
              timerMs: CHALLENGE_TIMER_MS,
              timerKey: pickKey,
            });
            sel[p] = picked;
            const other = p === att ? def : att;
            if (this.matchPlayers[other].human && this.host.isConnected(other) && sel[other] === undefined) {
              this.setPlayerMsg(p, 'Locked in', `Waiting for ${this.matchPlayers[other].f}…`, 'ch', {
                timerMs: pickTimer ? pickTimer.remainingMs() : 0,
                timerKey: pickKey,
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
  private async challengeCompare(ctx: ChallengeCtx, sel: Record<string, Selection>): Promise<string | null> {
    const { att, def, both, humans: humanParticipants, g, role } = ctx;
    const sayParticipants = (fn: SayFn) => this.challengeSay(ctx, fn);
    let winner: string | null = null;
    if (!sel[att] && !sel[def]) {
      sayParticipants(() => ({ big: 'Both forfeit', sub: 'Settled by a tie-break', tone: 'ch' }));
      await this.sleep(humanParticipants.length ? 1100 : 500, g);
    } else if (!sel[att] || !sel[def]) {
      const lp = !sel[att] ? att : def;
      winner = lp === att ? def : att;
      sayParticipants((id) => ({
        big: 'Forfeit',
        sub: `${lp === id ? 'You have no ' : `${this.matchPlayers[lp].f} has no `}${
          role[lp] === 'atk' ? 'Attack' : 'Defense'
        } or Midfielder card`,
        tone: winner === id ? 'run' : 'card',
      }));
      await this.sleep(humanParticipants.length ? 1450 : 640, g);
    } else {
      if (humanParticipants.length) {
        for (let n = 3; n > 0; n--) {
          for (const id of humanParticipants) {
            this.dockByPlayer[id] = { kind: 'countdown', count: n };
            this.host.sound(id, 'cdTick');
          }
          this.emit();
          await this.sleep(550, g);
        }
        for (const id of humanParticipants) {
          this.dockByPlayer[id] = { kind: 'message', big: 'Go!', tone: 'ch' };
          this.host.sound(id, 'cdGo');
        }
        this.emit();
        await this.sleep(320, g);
      } else {
        await this.sleep(550, g);
      }

      const playedCards: Record<string, Card[]> = {};
      const totals: Record<string, number> = {};
      both.forEach((p) => {
        const chosen = sel[p]!;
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
            kind: 'reveal',
            title: 'Reveal',
            oppName: this.matchPlayers[other].f,
            oppCards: playedCards[other],
            oppTotal: totals[other],
            myCards: playedCards[id],
            myTotal: totals[id],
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
  private async challengeTieBreak(ctx: ChallengeCtx): Promise<string> {
    const { att, def, humans: humanParticipants, g } = ctx;
    let winner: string | null = null;
    let tieRounds = 0;
    while (!winner) {
      const a = this.piles.tieDraw(this.teamOf(att));
      const b = this.piles.tieDraw(this.teamOf(def));
      if (humanParticipants.length) {
        for (const id of humanParticipants) {
          const other = id === att ? def : att;
          const myCard = id === att ? a : b;
          const oppCard = id === att ? b : a;
          this.host.sound(id, 'cdGo');
          this.dockByPlayer[id] = {
            kind: 'reveal',
            title: 'Tie-break · highest card wins',
            oppName: this.matchPlayers[other].f,
            oppCards: [oppCard],
            oppTotal: oppCard.r,
            myCards: [myCard],
            myTotal: myCard.r,
          };
        }
        this.emit();
        await this.sleep(1800, g);
      } else {
        await this.sleep(640, g);
      }
      winner = a.r > b.r ? att : b.r > a.r ? def : null;
      // Safety valve: never loop forever if piles run dry and every draw ties
      if (!winner && ++tieRounds >= 8) winner = Math.random() < 0.5 ? att : def;
    }
    return winner;
  }

  private async challengeAward(ctx: ChallengeCtx, winner: string) {
    const { att, def, both, humans: humanParticipants, g } = ctx;
    const sayParticipants = (fn: SayFn) => this.challengeSay(ctx, fn);
    const loser = winner === att ? def : att;
    if (!this.mods.soccer) this.trophies[winner] = Math.min(3, this.trophies[winner] + 1);
    else if (this.holder === loser) this.holder = winner;
    this.sendCorner(loser);

    if (this.matchPlayers[winner].human) {
      this.host.sound(winner, 'trophy');
    }

    if (humanParticipants.length) {
      sayParticipants((id) => ({
        big: winner === id ? 'You win!' : `${this.matchPlayers[winner].f} wins`,
        sub: `Trophy flipped · ${winner === id ? this.matchPlayers[loser].f : 'you'} ${
          winner === id ? 'goes' : 'go'
        } back to a corner`,
        tone: winner === id ? 'run' : 'card',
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

  private async moveFlow(w: string, range: number, isRun: boolean, g: number) {
    await this.waitSwap(w, g);
    const human = this.matchPlayers[w].human;
    if (!human) {
      await this.sleep(420, g);
      if (this.busy[w] || this.over) return;
    }

    let legal = getLegalMoves(w, range, this.boardPlayers(), this.order, this.pos, this.marks(), this.busy, this.mods.portals, this.mods.bigboard);
    if (!legal.length) {
      if (human) {
        this.setPlayerMsg(w, 'No moves', 'Nowhere to go');
        await this.sleep(760, g);
      }
      return;
    }

    let to: string | null = null;
    if (human) {
      const moveKey = `mv_${g}_${++this.promptSeq}`;
      this.setPlayerMsg(
        w,
        'Run',
        `Tap a glowing tile${range > 1 ? ' (1 or 2 spaces)' : ''} · the outlined tile starts a Challenge`,
        'run',
        this.pace === 'Live' ? { subDelayMs: LIVE_HINT_DELAY_MS, subKey: moveKey } : undefined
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
        this.marks(),
        this.busy,
        this.dif,
        this.hands[w],
        this.mods.portals,
        (p, tile) => this.noEnergy(p, tile),
        this.mods.bigboard
      );
      // A loose ball beats every other aim.
      if (this.mods.soccer && !this.holder) to = argmin(legal, (k) => hexDist(k, this.ballAt));
      else if (this.mods.soccer) to = this.blockTile(w, legal) ?? to;
      const tg = this.order.find((q) => q !== w && this.pos[q] === to);
      if (tg) {
        while (this.drawing[tg] && !this.busy[w] && !this.busy[tg]) await this.sleep(100, g);
      }
      if (this.busy[w] || this.over) return;
    }

    // A CPU may have been sent a card while it was deciding.
    await this.waitSwap(w, g);
    legal = getLegalMoves(w, range, this.boardPlayers(), this.order, this.pos, this.marks(), this.busy, this.mods.portals, this.mods.bigboard);
    if (!to || !legal.includes(to)) return;

    this.pos[w] = to;
    if (this.mods.soccer && !this.holder && to === this.ballAt) this.holder = w;
    if (human) this.host.sound(w, 'move');
    this.emit();

    const goal = boardTiles(this.mods.bigboard)[to]?.goal;
    if (goal && goal === (this.matchPlayers[w].team === 'B' ? 1 : 2)) {
      await this.sleep(340, g);
      if (this.mods.soccer) this.goalScored(w, g);
      else this.winGame(w);
      return;
    }
    if (isRun) this.drawUp(w);

    const defender = this.order.find(
      (q) =>
        q !== w &&
        this.pos[q] === to &&
        this.matchPlayers[q].team !== this.matchPlayers[w].team &&
        this.host.isConnected(q)
    );
    if (defender) {
      await this.runChallenge(w, defender, g);
      return;
    }
    if (!human) await this.sleep(340, g);
  }

  private async cardFlow(w: string, g: number) {
    // Greed: draw 2, then discard 2. Normally: draw 1, discard 1. Either way the hand ends back at 5.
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
        const sub =
          drawn === 1
            ? 'You drew a card · tap one to discard'
            : `Greed: you drew ${drawn} · tap a card to discard (${i + 1} of ${drawn})`;
        const picked = await this.pickDiscardPrompt(w, sub);
        if (!picked || this.busy[w] || this.over) break;
        this.useCard(w, picked, false);
      }
      this.drawing[w] = false;
    } else {
      for (let i = 0; i < drawn; i++) {
        const thr = this.foeHasThreat(w);
        const worst = this.hands[w].reduce((a, b) => (cardScore(thr, b) < cardScore(thr, a) ? b : a));
        this.useCard(w, worst);
      }
      await this.sleep(420, g);
    }
  }

  private async botAct(w: string, g: number) {
    // Pass when a teammate is clearly closer to the goal.
    if (this.holder === w) {
      const goal = targetGoal(this.matchPlayers[w].team, this.mods.bigboard);
      const mate = this.passTargets(w).find((t) => hexDist(this.pos[t.id], goal) <= hexDist(this.pos[w], goal) - 2)?.id;
      if (mate) return this.pass(w, mate);
    }
    const thr = this.foeHasThreat(w);
    const rc = firstOfType(this.hands[w], 'run');
    const pr = Math.min(1, (thr ? 0.8 : this.trophies[w] >= 3 ? 0.7 : 0.3) * DIFFICULTY_CFG[this.levels[w]].run);
    const twoMoves = getLegalMoves(w, 2, this.boardPlayers(), this.order, this.pos, this.marks(), this.busy, this.mods.portals, this.mods.bigboard);

    if (rc && Math.random() < pr && twoMoves.length) {
      this.useCard(w, rc);
      for (const id of this.humanIds()) {
        this.host.chipFlash(id, { playerId: w, color: '', label: 'RUN CARD', durationMs: 1200 });
      }
      await this.moveFlow(w, 2, true, g);
      return;
    }

    const out = await this.spinCoin(w, g);
    if (this.busy[w] || this.over) return;
    await this.sleep(210, g);
    if (this.busy[w] || this.over) return;
    if (out === 'RUN') await this.moveFlow(w, this.coinRunRange(), false, g);
    else await this.cardFlow(w, g);
  }

  /** What `p` is asking for. A CPU asks for whichever Challenge role it can't currently play. */
  private wants(p: string): CardType[] {
    if (this.swaps[p] || !this.canTrade()) return [];
    if (this.matchPlayers[p].human) return this.requests[p] || [];
    const has = (t: CardType) => (this.hands[p] || []).some((c) => c.t === t || c.t === 'mid');
    return (['atk', 'def'] as CardType[]).filter((t) => !has(t)).slice(0, MAX_REQUESTS);
  }

  /** May cards move between `a` and `b` this instant? */
  private canSwap(a: string, b: string): boolean {
    return [a, b].every(
      (p) =>
        !this.busy[p] &&
        !this.drawing[p] &&
        (!this.matchPlayers[p].human || this.host.isConnected(p)) &&
        // No second swap for anyone who is already part way through one.
        !this.swaps[p] &&
        !Object.values(this.swaps).some((s) => s.toId === p)
    );
  }

  private moveCard(from: string, to: string, card: Card) {
    this.hands[from] = this.hands[from].filter((c) => c !== card);
    this.hands[to] = [...this.hands[to], card];
    this.emit();
  }

  private giveCard(from: string, to: string, card: Card): boolean {
    if (!this.canSwap(from, to) || (this.matchPlayers[from].human && this.pickModeByPlayer[from])) return false;
    const swap = { toId: from, gotCardId: card.id };
    this.swaps[to] = swap;
    delete this.requests[to];
    this.moveCard(from, to, card);
    this.host.toast(to, `${this.matchPlayers[from].n} sent you a card`);
    const g = this.gid;
    // CPUs pay straight back; a person has a while to choose before the game does it for them.
    this.sleep(this.matchPlayers[to].human ? SEND_BACK_MS : CPU_HELP_MS, g)
      .then(() => {
        if (this.swaps[to] === swap) this.settleSwap(to);
      })
      .catch(() => {});
    return true;
  }

  private payBack(p: string, card: Card) {
    const swap = this.swaps[p];
    delete this.swaps[p];
    this.moveCard(p, swap.toId, card);
  }

  /** Pay a pending swap back with the owing player's lowest card. */
  private settleSwap(p: string) {
    const swap = this.swaps[p];
    if (!swap) return;
    const hand = this.hands[p] || [];
    const spare = hand.filter((c) => c.id !== swap.gotCardId);
    if (!spare.length) {
      delete this.swaps[p];
      return;
    }
    const threat = hand.some((c) => c.t === 'atk' || c.t === 'def' || c.t === 'mid');
    this.payBack(p, argmin(spare, (c) => cardScore(threat, c)));
  }

  /** Settle every swap that `p` is either side of. */
  private settleSwapsFor(p: string) {
    for (const [id, swap] of Object.entries(this.swaps)) if (id === p || swap.toId === p) this.settleSwap(id);
  }

  /** Undo every swap that `p` is either side of. */
  private cancelSwapsFor(p: string) {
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
        if (this.matchPlayers[id].human) this.host.toast(id, 'Challenge! The card swap is cancelled');
      }
    }
  }

  /** CPU teammates answer requests, without giving up their only Attack or only Defense. */
  private cpuHelp() {
    const g = this.gid;
    this.sleep(CPU_HELP_MS, g)
      .then(() => {
        if (this.over) return;
        for (const to of this.order) {
          const need = this.wants(to);
          if (!need.length || !this.matchPlayers[to].human) continue;
          for (const from of this.teammates(to)) {
            if (this.matchPlayers[from].human) continue;
            const hand = this.hands[from] || [];
            const spare = hand
              .filter((c) => need.includes(c.t))
              .filter((c) => (c.t !== 'atk' && c.t !== 'def') || hand.filter((x) => x.t === c.t || x.t === 'mid').length > 1);
            if (spare.length && this.giveCard(from, to, argmin(spare, (c) => c.r))) break;
          }
        }
      })
      .catch(() => {});
  }

  /** Part way through a swap: holding six cards, or four. No flipping or moving until it's done, and a Challenge cancels it. */
  private canTrade(): boolean {
    return this.mods.tradingIdx === 0 || (this.mods.tradingIdx === 1 && this.breakLeft > 0);
  }

  /** Count a flip; every BREAK_EVERY of them a break opens once nobody is mid-action. */
  private countFlip(g: number) {
    if (this.mods.tradingIdx !== 1 || this.breakDue || ++this.flips % BREAK_EVERY) return;
    if (!this.order.some((p) => this.teammates(p).length)) return;
    this.breakDue = true;
    void this.runBreak(g).catch(() => {});
  }

  private async runBreak(g: number) {
    while (this.order.some((p) => this.inAction[p] || this.busy[p] || this.drawing[p])) await this.sleep(50, g);
    if (this.over) return;
    this.breakDue = false;
    this.breakLeft = BREAK_SECS;
    this.cpuHelp();
    while (this.breakLeft > 0 && !this.over) {
      this.emit();
      await this.sleep(1000, g);
      this.breakLeft--;
    }
    for (const p of Object.keys(this.swaps)) this.settleSwap(p);
    this.requests = {};
    this.emit();
  }

  /** Hold a turn that would start while a break is due or running. */
  private async waitBreak(g: number) {
    while ((this.breakDue || this.breakLeft || this.kickLeft) && !this.over) await this.sleep(100, g);
  }

  private swapping(p: string): boolean {
    return Boolean(this.swaps[p]) || Object.values(this.swaps).some((s) => s.toId === p);
  }

  private async waitSwap(p: string, g: number) {
    while (this.swapping(p) && !this.over) await this.sleep(100, g);
  }

  private teammates(p: string): string[] {
    const team = this.matchPlayers[p]?.team;
    return this.order.filter((q) => q !== p && this.matchPlayers[q].team === team);
  }

  /** The Run card a player chose to play (or their first one), removed from their hand. */
  private takeRunCard(w: string): Card | undefined {
    const picked = this.runCardPickByPlayer[w];
    this.runCardPickByPlayer[w] = undefined;
    const card = (picked && this.hands[w]?.includes(picked) ? picked : undefined) ?? firstOfType(this.hands[w], 'run');
    if (card) this.useCard(w, card);
    return card;
  }

  private waitFree(w: string, g: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (g !== this.gid) reject(new Error('stale'));
        else if (!this.busy[w] || this.over) resolve();
        else setTimeout(check, 30);
      };
      check();
    });
  }

  private waitConnected(w: string, g: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (g !== this.gid) reject(new Error('stale'));
        else if (this.over || !this.matchPlayers[w]?.human || this.host.isConnected(w)) resolve();
        else setTimeout(check, 100);
      };
      check();
    });
  }

  private async runTurn(w: string, g: number) {
    this.turnPlayerId = w;
    if (this.matchPlayers[w].human) {
      if (!this.host.isConnected(w)) {
        for (const id of this.humanIds()) {
          if (id !== w) this.host.toast(id, `${this.matchPlayers[w].f} is offline · turn skipped`);
        }
        return;
      }
      let action = '';
      for (;;) {
        const hr = firstOfType(this.hands[w], 'run');
        const opts = this.flipButtons();
        for (const id of this.humanIds()) {
          if (id !== w) this.dockByPlayer[id] = { kind: 'message', big: `${this.matchPlayers[w].f}’s turn`, sub: '' };
        }
        this.idleByPlayer[w] = true;
        action = await this.askDockPrompt(
          w,
          'Your move',
          (this.mods.freedom
            ? hr ? 'Choose, or tap a green Run card in hand for 1–2 spaces' : 'Choose Run or Card'
            : hr ? 'Flip coin, or tap a green Run card in hand for 1–2 spaces' : 'Flip the coin') +
            (this.mods.equalizer ? ` · ${this.equalizerHint(w)}` : ''),
          '',
          opts
        );
        this.idleByPlayer[w] = false;
        if (action === 'offline') {
          for (const id of this.humanIds()) {
            if (id !== w) this.host.toast(id, `${this.matchPlayers[w].f} is offline · turn skipped`);
          }
          return;
        }
        if (action !== 'lock') break;
      }

      await this.waitBreak(g);
      if (action.startsWith('pass:')) return this.pass(w, action.slice(5));
      if (action === 'r' && this.takeRunCard(w)) {
        await this.moveFlow(w, 2, true, g);
        return;
      }
      const out = await this.spinCoin(w, g, action);
      await this.sleep(260, g);
      if (out === 'RUN') await this.moveFlow(w, this.coinRunRange(), false, g);
      else await this.cardFlow(w, g);
      return;
    }

    for (const id of this.humanIds()) {
      this.dockByPlayer[id] = { kind: 'message', big: `${this.matchPlayers[w].f}’s turn`, sub: '' };
    }
    this.emit();
    await this.sleep(600, g);
    await this.botAct(w, g);
  }

  private async runTurnLoop(g: number) {
    let i = 0;
    try {
      while (!this.over && g === this.gid) {
        // After a goal, skip ahead to the next player on the team that was scored on.
        while (this.kickTeam && this.matchPlayers[this.order[i % this.order.length]].team !== this.kickTeam) i += 1;
        this.kickTeam = null;
        const w = this.order[i % this.order.length];
        await this.runTurn(w, g);
        if (!this.over && g === this.gid) this.drawUp(w);
        i += 1;
      }
    } catch {
      // stale loop exited
    }
  }

  /** Live pace: one independent loop per player. Re-checks human/CPU each step, so a player who leaves becomes a bot cleanly. */
  private async runLiveLoop(g: number, w: string) {
    try {
      while (!this.over && g === this.gid) {
        if (this.matchPlayers[w].human) await this.humanLiveStep(g, w);
        else await this.botLiveStep(g, w);
      }
    } catch {
      // stale loop exited
    }
  }

  /** Pull a player off the "Flip coin" prompt so their loop can notice a block. */
  private interruptIdle(id: string) {
    const pd = this.pendingDock[id];
    if (pd && this.idleByPlayer[id]) {
      this.clearPromptFallback(id);
      this.pendingDock[id] = null;
      this.idleByPlayer[id] = false;
      pd.cancel();
    }
  }

  /** Flop: track a player's streak of identical coin results; a long enough one blocks the other team. */
  private recordFlop(w: string, out: CoinOutcome, g: number) {
    if (!this.mods.flop || this.pace !== 'Live') return;
    const prev = this.flopStreak[w];
    const count = prev && prev.type === out ? prev.count + 1 : 1;
    this.flopStreak[w] = { type: out, count };
    if (!flopCounts(this.mods, out)) return;
    const word = out === 'RUN' ? 'Runs' : 'Cards';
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
          this.host.toast(id, `Flop! ${FLOP_STREAK} ${word} in a row · opponents blocked ${secs}s`);
          this.host.sound(id, 'beepHigh');
        }
        continue;
      }
      this.blockPlayer(id, secs * 1000, g);
      if (human) {
        this.host.toast(id, `Blocked for ${secs}s`);
        this.host.sound(id, 'beepLow');
      }
    }
  }

  /** Block a player from flipping. A longer block already running wins. Whatever they're doing finishes first. */
  private blockPlayer(id: string, ms: number, g: number) {
    this.blockMs[id] = Math.max(this.blockMs[id] || 0, ms);
    // A player parked at the flip prompt is moved on to the blocked screen right away.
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
          // match restarted
        } finally {
          loops.delete(id);
        }
      })();
    }
    this.emit();
  }

  /** Sit out any remaining block, showing a countdown to humans. */
  private async waitUnblocked(w: string, g: number) {
    let shown = -1;
    while ((this.blockMs[w] || 0) > 0 && !this.over) {
      const secs = Math.ceil((this.blockMs[w] || 0) / 1000);
      if (secs !== shown && this.matchPlayers[w].human) {
        shown = secs;
        this.dockByPlayer[w] = { kind: 'message', big: 'Blocked', sub: `Flip again in ${secs}s`, tone: 'ch' };
        this.emit();
      }
      await this.sleep(100, g);
    }
  }

  private async humanLiveStep(g: number, w: string) {
    await this.waitFree(w, g);
    if (this.over || g !== this.gid) return;
    if (!this.host.isConnected(w)) {
      await this.waitConnected(w, g);
      return;
    }
    if ((this.blockMs[w] || 0) > 0) {
      await this.waitUnblocked(w, g);
      return;
    }
    const opts = this.flipButtons();
    this.idleByPlayer[w] = true;
    const a = await this.askDockPrompt(w, this.equalizerHint(w), undefined, '', opts);
    this.idleByPlayer[w] = false;
    if (a === 'offline') return;
    await this.waitBreak(g);
    this.inAction[w] = true;
    try {
      await this.humanAct(w, g, a);
    } finally {
      this.inAction[w] = false;
    }
  }

  /** What a human does after pressing a button on the idle prompt. True if they completed a normal turn. */
  private async humanAct(w: string, g: number, a: string): Promise<boolean> {
    if (a === 'lock' || this.busy[w] || !this.matchPlayers[w].human) return false;
    if (a.startsWith('pass:')) {
      this.pass(w, a.slice(5));
      return true;
    }
    if (a === 'r') {
      if (this.takeRunCard(w)) await this.moveFlow(w, 2, true, g);
    } else {
      const out = await this.spinCoin(w, g, a);
      if (this.busy[w] || this.over) return false;
      await this.sleep(200, g);
      if (this.busy[w] || this.over) return false;
      if (out === 'RUN') await this.moveFlow(w, this.coinRunRange(), false, g);
      else await this.cardFlow(w, g);
    }
    if (!this.busy[w] && !this.over) this.drawUp(w);
    return true;
  }

  private async botLiveStep(g: number, w: string) {
    const thr = this.foeHasThreat(w);
    await this.sleep(
      (1350 + Math.random() * 1550) *
        (this.order.length > 2 ? 1.2 : 1) *
        (thr ? 0.6 : 1) *
        DIFFICULTY_CFG[this.dif].spd,
      g
    );
    if (this.over || g !== this.gid) return;
    if (this.busy[w]) {
      await this.waitFree(w, g);
      await this.sleep(600, g);
      return;
    }
    if ((this.blockMs[w] || 0) > 0) {
      await this.waitUnblocked(w, g);
      return;
    }
    await this.waitBreak(g);
    this.inAction[w] = true;
    try {
      await this.botAct(w, g);
      if (!this.busy[w] && !this.over) this.drawUp(w);
    } finally {
      this.inAction[w] = false;
    }
  }

  start(cfg: MatchConfig) {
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
    this.runCardPickByPlayer = {};
    this.requests = {};
    this.flips = 0;
    this.holder = null;
    this.ballAt = BALL_START;
    this.kickTeam = null;
    this.score = { B: 0, T: 0 };
    this.kickLeft = 0;
    this.breakDue = false;
    this.breakLeft = 0;
    this.swaps = {};
    this.flopStreak = {};
    this.blockMs = {};
    this.blockLoops = new Set();
    this.eqNext = {};
    this.finalDock = {};
    this.inAction = {};

    const teamB = cfg.players.filter((s) => s.team === 'B');
    const teamT = cfg.players.filter((s) => s.team === 'T');

    // Interleave turn order cleanly across teams
    const orderedSlots: MatchPlayerInit[] = [];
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

    const startPositions: Record<Team, string[]> = {
      B: startTiles('B', teamB.length, this.mods.bigboard),
      T: startTiles('T', teamT.length, this.mods.bigboard),
    };
    const posIdx: Record<Team, number> = { B: 0, T: 0 };

    for (const s of orderedSlots) {
      let label = s.name;
      if (!s.human) {
        cpuIdx += 1;
        label = totalCpus > 1 ? `CPU ${cpuIdx}` : 'CPU';
      }
      this.matchPlayers[s.id] = {
        id: s.id,
        team: s.team,
        human: s.human,
        n: label,
        f: label,
        color: s.color,
      };
      this.levels[s.id] = s.dif || cfg.dif;
      this.order.push(s.id);
      this.pos[s.id] = startPositions[s.team][posIdx[s.team]++];
      this.hands[s.id] = [];
      this.trophies[s.id] = 0;
    }

    const split = teamB.length > 1 || teamT.length > 1;
    this.piles = new Piles(split, shuffle(mkDeck()), () => {
      for (const id of this.humanIds()) this.host.toast(id, 'Halftime · discards reshuffled');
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
      for (const id of this.humanIds()) this.host.toast(id, `Modifiers: ${modNames.join(' · ')}`);
    }

    if (this.pace === 'Live') {
      for (const id of this.order) this.runLiveLoop(g, id);
    } else {
      this.runTurnLoop(g);
    }
  }
}
