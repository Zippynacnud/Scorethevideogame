import {
  TILES,
  botChooseMove,
  CORNERS,
  getLegalMoves,
  pickRandom,
} from '../board.ts';
import {
  aiPickCombo,
  botReact,
  calcTotal,
  canPlayRole,
  cardScore,
  DIFFICULTY_CFG,
  firstOfType,
  mkDeck,
  shuffle,
} from '../cards.ts';
import type {
  ClientMessage,
  MatchPublicState,
  MatchSound,
  PlayerPrivateState,
  ServerDockView,
} from '../mpTypes.ts';
import type { Card, CoinOutcome, Difficulty, Pace, Pile, PlayerMeta, Role, Team } from '../types.ts';

function randOutcome(): CoinOutcome {
  const a = new Uint32Array(1);
  globalThis.crypto.getRandomValues(a);
  return a[0] / 4294967296 < 0.5 ? 'RUN' : 'CARD';
}

type Timer = ReturnType<typeof setTimeout>;

interface PendingDock {
  promptId: string;
  resolve: (value: string) => void;
  cancel: () => void;
  fallbackTimer?: Timer;
}

interface PendingTile {
  promptId: string;
  legal: string[];
  resolve: (tileKey: string | null) => void;
  cancel: () => void;
  fallbackTimer?: Timer;
}

interface PendingCard {
  promptId: string;
  kind: 'discard' | 'challengePick' | 'tradeOffer';
  role?: Role;
  resolve: (cards: Card[] | null) => void;
  cancel: () => void;
  fallbackTimer?: Timer;
}

interface PendingTradeResp {
  promptId: string;
  requiredCount: number;
  resolve: (res: { accept: boolean; cards: Card[] }) => void;
  cancel: () => void;
  fallbackTimer?: Timer;
}

/** How the outside world (a websocket room, or the local single-player session) plugs into a match. */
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
}

export interface MatchConfig {
  /** Players in lobby order; turn order interleaves the two teams. */
  players: MatchPlayerInit[];
  pace: Pace;
  dif: Difficulty;
}

export interface MatchOptions {
  /** Coin-roll animation length (ms). */
  rollMs?: number;
  /** Multiplies every pacing delay. Tests use a tiny value. */
  timeScale?: number;
}

/**
 * The one and only Score rules engine. It runs identically inside the multiplayer server
 * and inside the browser for single-player; each plugs in through a `MatchHost`.
 */
export class MatchEngine {
  pace: Pace = 'Live';
  dif: Difficulty = 'med';
  paused = false;
  private active = false;
  private readonly host: MatchHost;
  private readonly rollMs: number;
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
  private piles: Record<string, Pile> = {};
  private split = false;
  private spinSeq = 0;
  private promptSeq = 0;

  private dockByPlayer: Record<string, ServerDockView> = {};
  private legalMovesByPlayer: Record<string, string[]> = {};
  private tilePromptIdByPlayer: Record<string, string | undefined> = {};
  private pickModeByPlayer: Record<string, PlayerPrivateState['pickMode']> = {};
  private idleByPlayer: Record<string, boolean> = {};
  private tradeReqByPlayer: Record<string, boolean> = {};

  private pendingDock: Record<string, PendingDock | null> = {};
  private pendingTile: Record<string, PendingTile | null> = {};
  private pendingCard: Record<string, PendingCard | null> = {};
  private pendingTradeResp: Record<string, PendingTradeResp | null> = {};


  constructor(host: MatchHost, opts: MatchOptions = {}) {
    this.host = host;
    this.rollMs = opts.rollMs ?? 800;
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

  /** A human's connection dropped: if they are being waited on, a bot will answer for them shortly. */
  playerDisconnected(playerId: string) {
    this.schedulePromptFallback(playerId);
  }

  playerReconnected(playerId: string) {
    this.clearPromptFallback(playerId);
  }

  /** A human left for good mid-match: a CPU takes over their seat. */
  convertToCpu(playerId: string) {
    const m = this.matchPlayers[playerId];
    if (!m) return;
    m.human = false;
    m.n = 'CPU';
    m.f = 'CPU';
    this.clearPromptFallback(playerId);
    this.resolveDisconnectedAsBot(playerId);
    this.emit();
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
      over: this.over,
      winnerTeam: this.winnerTeam,
      winnerId: this.winnerId,
      turnPlayerId: this.turnPlayerId,
      order: this.order,
      players,
      pos: { ...this.pos },
      trophies: { ...this.trophies },
    };
  }

  privateState(id: string): PlayerPrivateState {
    return {
      myId: id,
      myTeam: this.matchPlayers[id]?.team ?? 'B',
      hand: this.hands[id] || [],
      legalMoves: this.legalMovesByPlayer[id] || [],
      tilePromptId: this.tilePromptIdByPlayer[id],
      dock: this.dockByPlayer[id] || { kind: 'message', big: 'Score', sub: '' },
      pickMode: this.pickModeByPlayer[id] || null,
      idle: !!this.idleByPlayer[id],
    };
  }

  private emit() {
    if (this.active) this.host.stateChanged();
  }

  /** Player input (game:* messages). Callers must already have validated the payload shape. */
  handle(playerId: string, msg: ClientMessage) {
    switch (msg.type) {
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
          if (rest.length > 0 && (rest.length > 1 || rest[0].t !== 'en')) return;
        } else if (p.kind === 'tradeOffer') {
          // Empty selection cancels the trade offer cleanly
          if (picked.length === 0) {
            this.pendingCard[playerId] = null;
            this.pickModeByPlayer[playerId] = null;
            this.clearPromptFallback(playerId);
            p.resolve(null);
            return;
          }
        }

        this.pendingCard[playerId] = null;
        this.pickModeByPlayer[playerId] = null;
        this.clearPromptFallback(playerId);
        p.resolve(picked);
        return;
      }

      case 'game:tradeRequest': {
        if (!this.active || this.over) return;
        if (!this.idleByPlayer[playerId] || this.busy[playerId]) {
          this.host.toast(playerId, 'Trade between moves');
          return;
        }
        const mate = this.order.find(
          (id) => id !== playerId && this.matchPlayers[id]?.team === this.matchPlayers[playerId]?.team
        );
        if (!mate) return;
        if (this.matchPlayers[mate].human && (!this.idleByPlayer[mate] || this.busy[mate])) {
          this.host.toast(playerId, `${this.matchPlayers[mate].f} is busy`);
          return;
        }
        this.tradeReqByPlayer[playerId] = true;
        // Wake pending turn dock prompt if waiting
        const pd = this.pendingDock[playerId];
        if (pd) {
          this.pendingDock[playerId] = null;
          this.clearPromptFallback(playerId);
          pd.resolve('lock');
        }
        return;
      }

      case 'game:tradeRespond': {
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
        const picked: Card[] = [];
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

  private nextPromptId(): string {
    this.promptSeq += 1;
    return `pr_${this.gid}_${this.promptSeq}`;
  }

  private clearPromptFallback(playerId: string) {
    const d = this.pendingDock[playerId];
    if (d?.fallbackTimer) clearTimeout(d.fallbackTimer);
    const t = this.pendingTile[playerId];
    if (t?.fallbackTimer) clearTimeout(t.fallbackTimer);
    const c = this.pendingCard[playerId];
    if (c?.fallbackTimer) clearTimeout(c.fallbackTimer);
    const tr = this.pendingTradeResp[playerId];
    if (tr?.fallbackTimer) clearTimeout(tr.fallbackTimer);
  }

  private schedulePromptFallback(playerId: string) {
    this.clearPromptFallback(playerId);
    const d = this.pendingDock[playerId];
    if (d) {
      d.fallbackTimer = setTimeout(() => {
        if (this.pendingDock[playerId] === d) {
          this.pendingDock[playerId] = null;
          this.resolveDisconnectedAsBot(playerId);
        }
      }, 10000);
    }
    const t = this.pendingTile[playerId];
    if (t) {
      t.fallbackTimer = setTimeout(() => {
        if (this.pendingTile[playerId] === t) {
          this.pendingTile[playerId] = null;
          this.resolveDisconnectedAsBot(playerId);
        }
      }, 10000);
    }
    const c = this.pendingCard[playerId];
    if (c) {
      c.fallbackTimer = setTimeout(() => {
        if (this.pendingCard[playerId] === c) {
          this.pendingCard[playerId] = null;
          this.resolveDisconnectedAsBot(playerId);
        }
      }, 10000);
    }
    const tr = this.pendingTradeResp[playerId];
    if (tr) {
      tr.fallbackTimer = setTimeout(() => {
        if (this.pendingTradeResp[playerId] === tr) {
          this.pendingTradeResp[playerId] = null;
          this.pickModeByPlayer[playerId] = null;
          tr.resolve({ accept: false, cards: [] });
        }
      }, 10000);
    }
  }

  private resolveDisconnectedAsBot(playerId: string) {
    const d = this.pendingDock[playerId];
    if (d) {
      this.pendingDock[playerId] = null;
      d.resolve('n');
    }
    const t = this.pendingTile[playerId];
    if (t) {
      this.pendingTile[playerId] = null;
      this.legalMovesByPlayer[playerId] = [];
      const pick = t.legal.length
        ? botChooseMove(playerId, t.legal, this.matchPlayers, this.order, this.pos, this.trophies, this.busy, this.dif)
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
        const picked = aiPickCombo(this.hands[playerId] || [], c.role, this.dif);
        c.resolve(picked ? (picked.e ? [picked.p, picked.e] : [picked.p]) : null);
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

  private cancelPlayerPrompts(playerId: string) {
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

  private getPile(p: string): Pile {
    return this.split ? this.piles[this.matchPlayers[p].team] : this.piles.A;
  }

  private halftime() {
    const ks = Object.keys(this.piles);
    let all: Card[] = [];
    ks.forEach((k) => {
      all = all.concat(this.piles[k].disc);
      this.piles[k].disc = [];
    });
    shuffle(all);
    ks.forEach((k, i) => {
      this.piles[k].deck = this.piles[k].deck.concat(all.filter((_, j) => j % ks.length === i));
    });
    for (const id of this.humanIds()) this.host.toast(id, 'Halftime · discards reshuffled');
  }

  private drawCard(p: string): Card | undefined {
    const pl = this.getPile(p);
    if (!pl.deck.length) this.halftime();
    return pl.deck.pop();
  }

  private tieDraw(p: string): Card {
    let ks = Object.keys(this.piles).filter((k) => this.piles[k].deck.length);
    if (!ks.length) {
      this.halftime();
      ks = Object.keys(this.piles).filter((k) => this.piles[k].deck.length);
    }
    const c = ks.length ? this.piles[pickRandom(ks)].deck.pop() : undefined;
    if (c) this.getPile(p).disc.push(c);
    return c || { id: -999, t: 'run', r: 0 };
  }

  private drawUp(p: string) {
    while ((this.hands[p] || []).length < 5) {
      const c = this.drawCard(p);
      if (!c) break;
      this.hands[p].push(c);
    }
    this.emit();
  }

  private useCard(p: string, c: Card) {
    this.hands[p] = this.hands[p].filter((x) => x !== c);
    this.getPile(p).disc.push(c);
    this.emit();
  }

  private setPlayerMsg(playerId: string, big: string, sub?: string, tone: '' | 'run' | 'card' | 'ch' = '') {
    this.dockByPlayer[playerId] = { kind: 'message', big, sub, tone };
    this.emit();
  }

  private askDockPrompt(
    playerId: string,
    big: string,
    sub: string | undefined,
    tone: '' | 'run' | 'card' | 'ch',
    opts: [string, string][]
  ): Promise<string> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big,
        sub,
        tone,
        promptId,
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

  private pickTilePrompt(playerId: string, legal: string[]): Promise<string | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.legalMovesByPlayer[playerId] = legal;
      this.tilePromptIdByPlayer[playerId] = promptId;
      this.pendingTile[playerId] = {
        promptId,
        legal,
        resolve,
        cancel: () => resolve(null),
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }

  private pickDiscardPrompt(playerId: string): Promise<Card | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big: 'Card',
        sub: this.pace === 'Live' ? undefined : 'You drew a card · tap one to discard',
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

  private pickChallengeCardsPrompt(playerId: string, role: Role): Promise<{ p: Card; e: Card | null } | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big: role === 'atk' ? 'Attack' : 'Defend',
        sub:
          this.pace === 'Live'
            ? undefined
            : `Pick ${role === 'atk' ? 'an Attack' : 'a Defense'} or Midfielder card, plus an optional Energy`,
        tone: 'ch',
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: 'challengePick', role };
      this.pendingCard[playerId] = {
        promptId,
        kind: 'challengePick',
        role,
        resolve: (cards) => {
          if (!cards || !cards.length) return resolve(null);
          const p = cards.find((c) => canPlayRole(c, role));
          if (!p) return resolve(null);
          const e = cards.find((c) => c !== p && c.t === 'en') || null;
          resolve({ p, e });
        },
        cancel: () => resolve(null),
      };
      if (!this.host.isConnected(playerId)) this.schedulePromptFallback(playerId);
      this.emit();
    });
  }

  private pickTradeOfferPrompt(playerId: string): Promise<Card[] | null> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[playerId] = {
        kind: 'message',
        big: 'Trade',
        sub: this.pace === 'Live' ? undefined : 'Tap cards to swap with your teammate · same number back',
        tone: 'ch',
      };
      this.pickModeByPlayer[playerId] = { promptId, kind: 'tradeOffer' };
      this.pendingCard[playerId] = {
        promptId,
        kind: 'tradeOffer',
        resolve,
        cancel: () => resolve(null),
      };
      this.emit();
    });
  }

  private askTradeRespondPrompt(
    mateId: string,
    fromName: string,
    requiredCount: number
  ): Promise<{ accept: boolean; cards: Card[] }> {
    return new Promise((resolve) => {
      const promptId = this.nextPromptId();
      this.dockByPlayer[mateId] = {
        kind: 'message',
        big: 'Swap offer',
        sub: `${fromName} wants to swap ${requiredCount} card${requiredCount > 1 ? 's' : ''}`,
        tone: 'ch',
      };
      this.pickModeByPlayer[mateId] = {
        promptId,
        kind: 'tradeRespond',
        requiredCount,
        fromName,
      };
      this.pendingTradeResp[mateId] = {
        promptId,
        requiredCount,
        resolve,
        cancel: () => resolve({ accept: false, cards: [] }),
      };
      if (!this.host.isConnected(mateId)) this.schedulePromptFallback(mateId);
      this.emit();
    });
  }

  private async spinCoin(w: string, g: number): Promise<CoinOutcome> {
    const out = randOutcome();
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
      const waitMs = i === 0 ? 40 : Math.round((steps[i] - steps[i - 1]) * this.rollMs);
      await this.sleep(waitMs, g);
      if (this.busy[w] || this.over) break;
      for (const id of this.humanIds()) {
        if (id !== w) this.host.chipFlash(id, { playerId: w, color: cols[i % 4], durationMs: 220 });
      }
    }

    const remaining = Math.max(80, Math.round((1 - steps[steps.length - 1]) * this.rollMs));
    await this.sleep(remaining, g);

    const endColor = out === 'RUN' ? '#5ec164' : '#ff3131';
    for (const id of this.humanIds()) {
      if (id !== w) this.host.chipFlash(id, { playerId: w, color: endColor, label: out, durationMs: 1400 });
    }
    return out;
  }

  private sendCorner(p: string) {
    const teamCorners = CORNERS[this.matchPlayers[p].team];
    const open = teamCorners.filter((k) => !this.order.some((q) => q !== p && this.pos[q] === k));
    this.pos[p] = pickRandom(open.length ? open : teamCorners);
  }

  private winGame(w: string) {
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
    }
    this.cancelAllPrompts();
    this.emit();
  }

  private async runChallenge(att: string, def: string, g: number) {
    this.busy[att] = true;
    this.busy[def] = true;
    this.cancelPlayerPrompts(att);
    this.cancelPlayerPrompts(def);

    const both = [att, def];
    const humanParticipants = both.filter((id) => this.matchPlayers[id]?.human);

    const sayParticipants = (
      fn: (id: string, other: string) => { big: string; sub?: string; tone: '' | 'run' | 'card' | 'ch' }
    ) => {
      for (const id of humanParticipants) {
        const other = id === att ? def : att;
        const msg = fn(id, other);
        this.dockByPlayer[id] = { kind: 'message', ...msg };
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
    };

    try {
      await this.sleep(450, g);
      const role: Record<string, Role> = { [att]: 'atk', [def]: 'def' };

      sayParticipants((id) => ({
        big: 'Challenge!',
        sub: `${att === id ? 'You attack ' : `${this.matchPlayers[att].f} attacks `}${
          def === id ? 'you' : this.matchPlayers[def].f
        }`,
        tone: 'ch',
      }));
      for (const id of humanParticipants) {
        this.host.sound(id, 'beepLow');
      }
      await this.sleep(humanParticipants.length ? 1000 : 700, g);

      let cur = att;
      let passes = 0;
      while (passes < 2) {
        const o = cur === att ? def : att;
        const y = firstOfType(this.hands[cur], 'yel');
        const r = firstOfType(this.hands[cur], 'red');
        let act: 'y' | 'r' | 'n' = 'n';

        if (this.matchPlayers[cur].human) {
          if (y || r) {
            if (this.matchPlayers[o].human) {
              this.setPlayerMsg(o, 'Before the countdown', `Waiting for ${this.matchPlayers[cur].f}…`, 'ch');
            }
            const op: [string, string][] = [];
            if (y) op.push([this.pace === 'Live' ? 'Yellow' : 'Yellow · reverse', 'y']);
            if (r) op.push([this.pace === 'Live' ? 'Red' : 'Red · kamikaze', 'r']);
            op.push(['Play cards', 'n']);
            act = (await this.askDockPrompt(
              cur,
              'Before the countdown',
              `You are ${role[cur] === 'atk' ? 'attacking' : 'defending'}`,
              'ch',
              op
            )) as 'y' | 'r' | 'n';
          }
        } else {
          act = botReact(cur, o, role, this.hands, this.trophies, this.matchPlayers, this.dif);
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
            tone: 'ch',
          }));
          await this.sleep(humanParticipants.length ? 1500 : 800, g);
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
          await this.sleep(humanParticipants.length ? 1700 : 900, g);
          both.forEach((p) => {
            this.hands[p].forEach((c) => this.getPile(p).disc.push(c));
            this.hands[p] = [];
            this.sendCorner(p);
          });
          both.forEach((p) => this.drawUp(p));
          return;
        } else {
          passes += 1;
        }
        cur = o;
      }

      const sel: Record<string, { p: Card; e: Card | null } | null> = {};
      await Promise.all(
        both.map(async (p) => {
          if (this.matchPlayers[p].human) {
            const canPlay = this.hands[p].some((c) => canPlayRole(c, role[p]));
            if (!canPlay) {
              sel[p] = null;
              const other = p === att ? def : att;
              if (this.matchPlayers[other].human) {
                this.setPlayerMsg(p, 'No playable card', `Waiting for ${this.matchPlayers[other].f}…`, 'ch');
              }
              return;
            }
            const picked = await this.pickChallengeCardsPrompt(p, role[p]);
            sel[p] = picked;
            const other = p === att ? def : att;
            if (this.matchPlayers[other].human && sel[other] === undefined) {
              this.setPlayerMsg(p, 'Locked in', `Waiting for ${this.matchPlayers[other].f}…`, 'ch');
            }
          } else {
            const picked = aiPickCombo(this.hands[p], role[p], this.dif);
            sel[p] = picked ? { p: picked.p, e: picked.e } : null;
          }
        })
      );

      let winner: string | null = null;
      if (!sel[att] && !sel[def]) {
        sayParticipants(() => ({ big: 'Both forfeit', sub: 'Settled by a tie-break', tone: 'ch' }));
        await this.sleep(humanParticipants.length ? 1300 : 600, g);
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
        await this.sleep(humanParticipants.length ? 1700 : 700, g);
      } else {
        if (humanParticipants.length) {
          for (let n = 3; n > 0; n--) {
            for (const id of humanParticipants) {
              this.dockByPlayer[id] = { kind: 'countdown', count: n };
              this.host.sound(id, 'cdTick');
            }
            this.emit();
            await this.sleep(650, g);
          }
          for (const id of humanParticipants) {
            this.dockByPlayer[id] = { kind: 'message', big: 'Go!', tone: 'ch' };
            this.host.sound(id, 'cdGo');
          }
          this.emit();
          await this.sleep(400, g);
        } else {
          await this.sleep(700, g);
        }

        const playedCards: Record<string, Card[]> = {};
        const totals: Record<string, number> = {};
        both.forEach((p) => {
          const chosen = sel[p]!;
          playedCards[p] = chosen.e ? [chosen.p, chosen.e] : [chosen.p];
          totals[p] = calcTotal(chosen.p, chosen.e);
          playedCards[p].forEach((c) => {
            this.hands[p] = this.hands[p].filter((x) => x !== c);
            this.getPile(p).disc.push(c);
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
          await this.sleep(2300, g);
        } else {
          this.emit();
        }

        winner = totals[att] > totals[def] ? att : totals[def] > totals[att] ? def : null;
      }

      let tieRounds = 0;
      while (!winner) {
        const a = this.tieDraw(att);
        const b = this.tieDraw(def);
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
          await this.sleep(2000, g);
        } else {
          await this.sleep(700, g);
        }
        winner = a.r > b.r ? att : b.r > a.r ? def : null;
        // Safety valve: never loop forever if piles run dry and every draw ties
        if (!winner && ++tieRounds >= 8) winner = Math.random() < 0.5 ? att : def;
      }

      const loser = winner === att ? def : att;
      this.trophies[winner] = Math.min(3, this.trophies[winner] + 1);
      this.sendCorner(loser);

      if (this.matchPlayers[winner].human) {
        this.host.sound(winner, 'trophy');
      }

      if (humanParticipants.length) {
        sayParticipants((id) => ({
          big: winner === id ? 'You win!' : `${this.matchPlayers[winner!].f} wins`,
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
      await this.sleep(humanParticipants.length ? 1700 : 900, g);
      this.drawUp(att);
      this.drawUp(def);
    } finally {
      this.busy[att] = false;
      this.busy[def] = false;
    }
  }

  private async moveFlow(w: string, range: number, isRun: boolean, g: number) {
    const human = this.matchPlayers[w].human;
    if (!human) {
      await this.sleep(500, g);
      if (this.busy[w] || this.over) return;
    }

    let legal = getLegalMoves(w, range, this.matchPlayers, this.order, this.pos, this.trophies, this.busy);
    if (!legal.length) {
      if (human) {
        this.setPlayerMsg(w, 'No moves', 'Nowhere to go');
        await this.sleep(900, g);
      }
      return;
    }

    let to: string | null = null;
    if (human) {
      this.setPlayerMsg(
        w,
        'Run',
        this.pace === 'Live'
          ? undefined
          : `Tap a glowing tile${range > 1 ? ' (1 or 2 spaces)' : ''} · the outlined tile starts a Challenge`,
        'run'
      );
      to = await this.pickTilePrompt(w, legal);
      if (!to || this.busy[w] || this.over) return;
    } else {
      to = botChooseMove(w, legal, this.matchPlayers, this.order, this.pos, this.trophies, this.busy, this.dif);
      const tg = this.order.find((q) => q !== w && this.pos[q] === to);
      if (tg) {
        while (this.drawing[tg] && !this.busy[w] && !this.busy[tg]) await this.sleep(100, g);
      }
      if (this.busy[w] || this.over) return;
    }

    legal = getLegalMoves(w, range, this.matchPlayers, this.order, this.pos, this.trophies, this.busy);
    if (!to || !legal.includes(to)) return;

    this.pos[w] = to;
    if (human) this.host.sound(w, 'move');
    this.emit();

    const goal = TILES[to]?.goal;
    if (goal && goal === (this.matchPlayers[w].team === 'B' ? 1 : 2)) {
      await this.sleep(500, g);
      this.winGame(w);
      return;
    }
    if (isRun) this.drawUp(w);

    const defender = this.order.find(
      (q) => q !== w && this.pos[q] === to && this.matchPlayers[q].team !== this.matchPlayers[w].team
    );
    if (defender) {
      await this.runChallenge(w, defender, g);
      return;
    }
    await this.sleep(650, g);
  }

  private async cardFlow(w: string, g: number) {
    const c = this.drawCard(w);
    if (!c) return;
    this.hands[w].push(c);
    this.emit();

    if (this.matchPlayers[w].human) {
      this.drawing[w] = true;
      const picked = await this.pickDiscardPrompt(w);
      this.drawing[w] = false;
      if (picked && !this.busy[w] && !this.over) {
        this.useCard(w, picked);
      }
    } else {
      const thr = this.order.some(
        (e) => this.matchPlayers[e].team !== this.matchPlayers[w].team && this.trophies[e] >= 3
      );
      const worst = this.hands[w].reduce((a, b) => (cardScore(thr, b) < cardScore(thr, a) ? b : a));
      this.useCard(w, worst);
      await this.sleep(600, g);
    }
  }

  private async botAct(w: string, g: number) {
    const thr = this.order.some(
      (e) => this.matchPlayers[e].team !== this.matchPlayers[w].team && this.trophies[e] >= 3
    );
    const rc = firstOfType(this.hands[w], 'run');
    const pr = Math.min(1, (thr ? 0.8 : this.trophies[w] >= 3 ? 0.7 : 0.3) * DIFFICULTY_CFG[this.dif].run);
    const twoMoves = getLegalMoves(w, 2, this.matchPlayers, this.order, this.pos, this.trophies, this.busy);

    if (rc && Math.random() < pr && twoMoves.length) {
      this.useCard(w, rc);
      for (const id of this.humanIds()) {
        this.host.chipFlash(id, { playerId: w, color: '', label: 'RUN CARD', durationMs: 1400 });
      }
      await this.moveFlow(w, 2, true, g);
      return;
    }

    const out = await this.spinCoin(w, g);
    if (this.busy[w] || this.over) return;
    await this.sleep(300, g);
    if (this.busy[w] || this.over) return;
    if (out === 'RUN') await this.moveFlow(w, 1, false, g);
    else await this.cardFlow(w, g);
  }

  private async tradeFlow(w: string, g: number) {
    const mate = this.order.find((p) => p !== w && this.matchPlayers[p].team === this.matchPlayers[w].team);
    if (!mate) return;

    const offer = await this.pickTradeOfferPrompt(w);
    if (!offer || !offer.length || this.busy[w] || this.over) return;

    if (!this.matchPlayers[mate].human) {
      const mateThr = this.order.some(
        (e) => this.matchPlayers[e].team !== this.matchPlayers[mate].team && this.trophies[e] >= 3
      );
      const give = this.hands[mate]
        .slice()
        .sort((a, b) => cardScore(mateThr, a) - cardScore(mateThr, b))
        .slice(0, offer.length);
      const n = give.length;
      const out = offer.slice(0, n);
      let ov = 0;
      let gv = 0;
      out.forEach((c) => (ov += cardScore(mateThr, c)));
      give.forEach((c) => (gv += cardScore(mateThr, c)));

      if (ov + 0.2 * n < gv) {
        this.setPlayerMsg(w, 'No deal', 'Your teammate keeps their cards', 'ch');
        await this.sleep(1400, g);
        return;
      }

      this.hands[w] = this.hands[w].filter((c) => !out.includes(c)).concat(give);
      this.hands[mate] = this.hands[mate].filter((c) => !give.includes(c)).concat(out);
      this.host.sound(w, 'trophy');
      this.dockByPlayer[w] = { kind: 'tradeResult', count: n, received: give };
      this.emit();
      await this.sleep(1800, g);
      return;
    }

    // Human teammate trade
    if (!this.idleByPlayer[mate] || this.busy[mate]) {
      this.setPlayerMsg(w, 'Trade cancelled', `${this.matchPlayers[mate].f} is busy`, 'ch');
      await this.sleep(1200, g);
      return;
    }

    const n = Math.min(offer.length, this.hands[mate].length);
    if (n === 0) return;
    const out = offer.slice(0, n);

    // Pause mate's idle prompt while mate responds to trade
    this.busy[mate] = true;
    this.cancelPlayerPrompts(mate);
    this.setPlayerMsg(w, 'Trade offered', `Waiting for ${this.matchPlayers[mate].f}…`, 'ch');

    try {
      const resp = await this.askTradeRespondPrompt(mate, this.matchPlayers[w].f, n);
      if (this.busy[w] || this.over) return;
      if (!resp.accept || resp.cards.length !== n) {
        this.setPlayerMsg(w, 'No deal', `${this.matchPlayers[mate].f} declined`, 'ch');
        await this.sleep(1200, g);
        return;
      }

      const give = resp.cards;
      this.hands[w] = this.hands[w].filter((c) => !out.includes(c)).concat(give);
      this.hands[mate] = this.hands[mate].filter((c) => !give.includes(c)).concat(out);

      this.host.sound(w, 'trophy');
      this.host.sound(mate, 'trophy');
      this.dockByPlayer[w] = { kind: 'tradeResult', count: n, received: give };
      this.dockByPlayer[mate] = { kind: 'tradeResult', count: n, received: out };
      this.emit();
      await this.sleep(1800, g);
    } finally {
      this.busy[mate] = false;
    }
  }

  private waitFree(w: string, g: number): Promise<void> {
    return new Promise((resolve, reject) => {
      const check = () => {
        if (g !== this.gid) reject(new Error('stale'));
        else if (!this.busy[w] || this.over) resolve();
        else setTimeout(check, 100);
      };
      check();
    });
  }

  private async runTurn(w: string, g: number) {
    this.turnPlayerId = w;
    if (this.matchPlayers[w].human) {
      let action = '';
      for (;;) {
        const hr = firstOfType(this.hands[w], 'run');
        const opts: [string, string][] = [['Flip coin', 'f']];
        if (hr) opts.push(['Run card', 'r']);
        for (const id of this.humanIds()) {
          if (id !== w) this.dockByPlayer[id] = { kind: 'message', big: `${this.matchPlayers[w].f}’s turn`, sub: '' };
        }
        this.idleByPlayer[w] = true;
        action = await this.askDockPrompt(
          w,
          'Your move',
          hr ? 'Flip the coin, or play a Run card for 1–2 spaces' : 'Flip the coin',
          '',
          opts
        );
        this.idleByPlayer[w] = false;
        if (this.tradeReqByPlayer[w]) {
          this.tradeReqByPlayer[w] = false;
          await this.tradeFlow(w, g);
          continue;
        }
        if (action !== 'lock') break;
      }

      if (action === 'r') {
        const hr = firstOfType(this.hands[w], 'run');
        if (hr) {
          this.useCard(w, hr);
          await this.moveFlow(w, 2, true, g);
          return;
        }
      }
      const out = await this.spinCoin(w, g);
      await this.sleep(450, g);
      if (out === 'RUN') await this.moveFlow(w, 1, false, g);
      else await this.cardFlow(w, g);
      return;
    }

    for (const id of this.humanIds()) {
      this.dockByPlayer[id] = { kind: 'message', big: `${this.matchPlayers[w].f}’s turn`, sub: '' };
    }
    this.emit();
    await this.sleep(800, g);
    await this.botAct(w, g);
  }

  private async runTurnLoop(g: number) {
    let i = 0;
    try {
      while (!this.over && g === this.gid) {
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

  private async humanLiveStep(g: number, w: string) {
    await this.waitFree(w, g);
    if (this.over || g !== this.gid) return;
    const hr = firstOfType(this.hands[w], 'run');
    const opts: [string, string][] = [['Flip coin', 'f']];
    if (hr) opts.push(['Run card', 'r']);
    this.idleByPlayer[w] = true;
    const a = await this.askDockPrompt(w, '', undefined, '', opts);
    this.idleByPlayer[w] = false;
    if (this.tradeReqByPlayer[w]) {
      this.tradeReqByPlayer[w] = false;
      await this.tradeFlow(w, g);
      return;
    }
    if (a === 'lock' || this.busy[w] || !this.matchPlayers[w].human) return;
    if (a === 'r' && hr) {
      this.useCard(w, hr);
      await this.moveFlow(w, 2, true, g);
    } else {
      const out = await this.spinCoin(w, g);
      if (this.busy[w] || this.over) return;
      await this.sleep(350, g);
      if (this.busy[w] || this.over) return;
      if (out === 'RUN') await this.moveFlow(w, 1, false, g);
      else await this.cardFlow(w, g);
    }
    if (!this.busy[w] && !this.over) this.drawUp(w);
  }

  private async botLiveStep(g: number, w: string) {
    const thr = this.order.some(
      (e) => this.matchPlayers[e].team !== this.matchPlayers[w].team && this.trophies[e] >= 3
    );
    await this.sleep(
      (1500 + Math.random() * 1800) *
        (this.order.length > 2 ? 1.2 : 1) *
        (thr ? 0.6 : 1) *
        DIFFICULTY_CFG[this.dif].spd,
      g
    );
    if (this.over || g !== this.gid) return;
    if (this.busy[w]) {
      await this.waitFree(w, g);
      await this.sleep(800, g);
      return;
    }
    await this.botAct(w, g);
    if (!this.busy[w] && !this.over) this.drawUp(w);
  }

  start(cfg: MatchConfig) {
    this.gid += 1;
    const g = this.gid;
    this.cancelAllPrompts();
    this.active = true;
    this.pace = cfg.pace;
    this.dif = cfg.dif;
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
    this.order = [];
    this.pos = {};
    this.hands = {};
    this.trophies = {};

    const startPositions: Record<Team, string[]> = {
      B: teamB.length > 1 ? ['0,11', '6,11'] : ['3,10'],
      T: teamT.length > 1 ? ['0,1', '6,1'] : ['3,2'],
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
      this.order.push(s.id);
      this.pos[s.id] = startPositions[s.team][posIdx[s.team]++];
      this.hands[s.id] = [];
      this.trophies[s.id] = 0;
    }

    this.split = teamB.length > 1 || teamT.length > 1;
    const deck = shuffle(mkDeck());
    this.piles = this.split
      ? { B: { deck: deck.slice(0, 50), disc: [] }, T: { deck: deck.slice(50), disc: [] } }
      : { A: { deck, disc: [] } };

    for (const id of this.order) {
      while (this.hands[id].length < 5) {
        const c = this.drawCard(id);
        if (!c) break;
        this.hands[id].push(c);
      }
    }

    this.turnPlayerId = this.order[0];
    this.emit();

    if (this.pace === 'Live') {
      for (const id of this.order) this.runLiveLoop(g, id);
    } else {
      this.runTurnLoop(g);
    }
  }
}
