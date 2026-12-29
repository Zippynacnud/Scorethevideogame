import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import { isValidPlayerColor, pickTeamColor } from '../src/game/colors.ts';
import { MatchEngine } from '../src/game/match/MatchEngine.ts';
import { DEFAULT_MODIFIERS, sanitizeModifiers, type Modifiers } from '../src/game/modifiers.ts';
import type {
  ClientMessage,
  LobbyPlayer,
  RoomLobbyState,
  ServerMessage,
} from '../src/game/mpTypes.ts';
import { MAX_PLAYERS, MAX_TEAM, type Difficulty, type Pace, type Team } from '../src/game/types.ts';
import { parseClientMessage } from './validate.ts';

/** How long a player who dropped mid-match keeps their seat before a CPU takes over. */
const DEFAULT_RECONNECT_GRACE_MS = Number(process.env.RECONNECT_GRACE_MS) || 90_000;

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';

function sanitizeName(raw: unknown): string {
  if (typeof raw !== 'string') return 'Player';
  const cleaned = raw.replace(/\s+/g, ' ').trim().slice(0, 14);
  return cleaned || 'Player';
}

function makeRoomCode(existing: Set<string>): string {
  for (let attempt = 0; attempt < 100; attempt++) {
    let code = '';
    for (let i = 0; i < 4; i++) {
      code += ROOM_ALPHABET[crypto.randomInt(0, ROOM_ALPHABET.length)];
    }
    if (!existing.has(code)) return code;
  }
  return crypto.randomBytes(2).toString('hex').toUpperCase();
}

interface RoomSlot {
  id: string;
  name: string;
  team: Team;
  human: boolean;
  token: string;
  ws: WebSocket | null;
  connected: boolean;
  color: string;
  dif?: Difficulty;
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

export class GameRoom {
  readonly code: string;
  hostId: string;
  pace: Pace = 'Live';
  dif: Difficulty = 'med';
  mods: Modifiers = DEFAULT_MODIFIERS;
  started = false;
  private slots: RoomSlot[] = [];
  private humanSeq = 0;
  private cpuSeq = 0;
  private cleanupCb: (code: string) => void;
  private emptyRoomTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly engine: MatchEngine;
  private readonly reconnectGraceMs: number;

  constructor(
    code: string,
    hostName: string,
    hostWs: WebSocket,
    cleanupCb: (code: string) => void,
    hostColor?: string,
    reconnectGraceMs = DEFAULT_RECONNECT_GRACE_MS
  ) {
    this.code = code;
    this.reconnectGraceMs = reconnectGraceMs;
    this.cleanupCb = cleanupCb;
    this.engine = new MatchEngine(
      {
        isConnected: (id) => this.slots.find((s) => s.id === id)?.connected ?? true,
        stateChanged: () => this.broadcastMatchState(),
        meta: () => ({ code: this.code, hostId: this.hostId }),
        sound: (id, sound) => this.sendToPlayer(id, { type: 'game:sound', sound }),
        toast: (id, message) => this.sendToPlayer(id, { type: 'game:toast', message }),
        chipFlash: (id, f) => this.sendToPlayer(id, { type: 'game:chipFlash', ...f }),
        confetti: (id) => this.sendToPlayer(id, { type: 'game:confetti' }),
      },
      // SCORE_TIME_SCALE speeds up pacing for automated tests only
      { timeScale: Number(process.env.SCORE_TIME_SCALE) || 1 }
    );
    const host = this.createHumanSlot(hostName, 'B', hostWs, hostColor);
    this.hostId = host.id;
    this.recomputeColors();
  }

  private pickColorForTeam(team: Team, excludeSlotId?: string): string {
    const used = this.slots.filter((s) => s.id !== excludeSlotId).map((s) => s.color);
    return pickTeamColor(team, used);
  }

  private createHumanSlot(name: string, team: Team, ws: WebSocket, preferredColor?: string): RoomSlot {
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
    const slot: RoomSlot = {
      id,
      name: sanitizeName(name),
      team,
      human: true,
      token: crypto.randomBytes(16).toString('hex'),
      ws,
      connected: true,
      color,
      disconnectTimer: null,
    };
    this.slots.push(slot);
    return slot;
  }

  private createCpuSlot(team: Team): RoomSlot {
    this.cpuSeq += 1;
    const slot: RoomSlot = {
      id: `c${this.cpuSeq}`,
      name: 'CPU',
      team,
      human: false,
      token: '',
      ws: null,
      connected: true,
      color: this.pickColorForTeam(team),
      disconnectTimer: null,
    };
    this.slots.push(slot);
    return slot;
  }

  private recomputeColors() {
    const used = new Set<string>();
    // Preserve human choices first, then resolve any duplicates cleanly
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

  private teamCount(team: Team): number {
    return this.slots.filter((s) => s.team === team).length;
  }

  private send(ws: WebSocket | null, msg: ServerMessage) {
    if (!ws || ws.readyState !== 1) return;
    try {
      ws.send(JSON.stringify(msg));
    } catch {
      // ignore closed socket
    }
  }

  private sendToPlayer(playerId: string, msg: ServerMessage) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (slot?.human && slot.connected) {
      this.send(slot.ws, msg);
    }
  }

  private broadcastAll(msg: ServerMessage) {
    for (const s of this.slots) {
      if (s.human && s.connected) this.send(s.ws, msg);
    }
  }

  private getLobbyState(): RoomLobbyState {
    const players: LobbyPlayer[] = this.slots.map((s) => ({
      id: s.id,
      name: s.name,
      team: s.team,
      human: s.human,
      color: s.color,
      connected: s.connected,
      isHost: s.id === this.hostId,
      dif: s.human ? undefined : s.dif || 'med',
    }));
    return {
      code: this.code,
      hostId: this.hostId,
      pace: this.pace,
      dif: this.dif,
      mods: this.mods,
      players,
      started: this.started,
    };
  }

  private broadcastLobby() {
    this.broadcastAll({ type: 'lobby:state', lobby: this.getLobbyState() });
  }

  private broadcastMatchState() {
    if (!this.started) return;
    // The public half is identical for everyone: serialize it once and splice it into each player's message.
    const matchJson = JSON.stringify(this.engine.publicState());
    for (const s of this.slots) {
      if (!s.human || !s.connected || !s.ws || s.ws.readyState !== 1) continue;
      try {
        s.ws.send(`{"type":"game:state","match":${matchJson},"self":${JSON.stringify(this.engine.privateState(s.id))}}`);
      } catch {
        // ignore closed socket
      }
    }
  }

  sendInitialToHost(ws: WebSocket) {
    const host = this.slots.find((s) => s.id === this.hostId);
    if (!host) return;
    this.send(ws, {
      type: 'room:joined',
      code: this.code,
      playerId: host.id,
      token: host.token,
      lobby: this.getLobbyState(),
    });
  }

  joinPlayer(
    ws: WebSocket,
    name: string,
    token?: string,
    preferredColor?: string
  ): { ok: true; playerId: string } | { ok: false; error: string } {
    if (this.emptyRoomTimer) {
      clearTimeout(this.emptyRoomTimer);
      this.emptyRoomTimer = null;
    }

    // Reconnect existing player by token, or by matching a disconnected human seat in an active match
    const reconnectSlot = (existing: RoomSlot) => {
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
          // ignore
        }
      }
      this.engine.playerReconnected(existing.id);
      this.send(ws, {
        type: 'room:joined',
        code: this.code,
        playerId: existing.id,
        token: existing.token,
        lobby: this.getLobbyState(),
      });
      if (this.started) {
        this.broadcastMatchState();
        for (const s of this.slots) {
          if (s.human && s.connected && s.id !== existing.id) {
            this.sendToPlayer(s.id, { type: 'game:toast', message: `${existing.name} rejoined` });
          }
        }
      } else {
        this.broadcastLobby();
      }
      return { ok: true as const, playerId: existing.id };
    };

    if (token) {
      const existing = this.slots.find((s) => s.human && s.token === token);
      if (existing) return reconnectSlot(existing);
    }

    // A match in progress only admits the original player (matched by token above).
    // Matching by display name would let anyone take over an offline player's seat.
    if (this.started) return { ok: false, error: 'Match already in progress' };

    const humans = this.slots.filter((s) => s.human);
    if (humans.length >= MAX_PLAYERS) {
      return { ok: false, error: `Room is full (${MAX_PLAYERS} players max)` };
    }

    // Choose team with fewer players. From four seats up, a joining person takes over a CPU's seat if there is one.
    let targetTeam: Team = this.teamCount('B') <= this.teamCount('T') ? 'B' : 'T';
    if (this.slots.length >= 4) {
      const cpuIdx = this.slots.findIndex((s) => !s.human && s.team === targetTeam);
      const anyCpuIdx = cpuIdx >= 0 ? cpuIdx : this.slots.findIndex((s) => !s.human);
      if (anyCpuIdx >= 0) {
        targetTeam = this.slots[anyCpuIdx].team;
        this.slots.splice(anyCpuIdx, 1);
      } else if (this.slots.length >= MAX_PLAYERS) {
        return { ok: false, error: 'Room is full' };
      }
    }

    const joined = this.createHumanSlot(name, targetTeam, ws, preferredColor);
    this.recomputeColors();
    this.send(ws, {
      type: 'room:joined',
      code: this.code,
      playerId: joined.id,
      token: joined.token,
      lobby: this.getLobbyState(),
    });
    this.broadcastLobby();
    return { ok: true, playerId: joined.id };
  }

  handleDisconnect(playerId: string, ws?: WebSocket) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (!slot) return;
    // Ignore close events from a stale socket that was already replaced by a reconnect
    if (ws && slot.ws && slot.ws !== ws) return;
    slot.connected = false;
    slot.ws = null;

    if (!this.started) {
      // Hold the seat across lobby hiccups (e.g. host switching apps to share the invite link)
      // so a joining guest never takes over as host prematurely.
      if (slot.disconnectTimer) clearTimeout(slot.disconnectTimer);
      slot.disconnectTimer = setTimeout(() => {
        slot.disconnectTimer = null;
        if (slot.connected || !slot.human) return;
        this.removeHuman(playerId);
      }, this.reconnectGraceMs);
      this.broadcastLobby();
      this.scheduleEmptyCleanupIfNeeded();
      return;
    }

    // In active match: mark unavailable, resolve pending prompts quickly, and keep seat open for rejoin
    const graceSecs = Math.max(1, Math.round(this.reconnectGraceMs / 1000));
    for (const s of this.slots) {
      if (s.human && s.connected && s.id !== playerId) {
        this.sendToPlayer(s.id, { type: 'game:toast', message: `${slot.name} disconnected · CPU in ${graceSecs}s` });
      }
    }
    this.engine.playerDisconnected(playerId);
    this.broadcastMatchState();

    // Hold the seat for a while, then hand it to a CPU. Without this, a player who never comes back
    // leaves everyone else waiting on a seat nobody can challenge or move.
    if (slot.disconnectTimer) clearTimeout(slot.disconnectTimer);
    slot.disconnectTimer = setTimeout(() => {
      slot.disconnectTimer = null;
      if (slot.connected || !slot.human) return;
      for (const s of this.slots) {
        if (s.human && s.connected) this.sendToPlayer(s.id, { type: 'game:toast', message: `${slot.name} left · a CPU takes over` });
      }
      this.removeHuman(playerId);
    }, this.reconnectGraceMs);
    this.scheduleEmptyCleanupIfNeeded();
  }

  leavePlayer(playerId: string) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (!slot) return;
    if (slot.disconnectTimer) {
      clearTimeout(slot.disconnectTimer);
      slot.disconnectTimer = null;
    }
    this.sendToPlayer(playerId, { type: 'room:left' });
    this.removeHuman(playerId);
  }

  private removeHuman(playerId: string) {
    const idx = this.slots.findIndex((s) => s.id === playerId);
    if (idx < 0) return;

    if (!this.started) {
      this.slots.splice(idx, 1);
      const nextHost = this.slots.find((s) => s.human && s.connected) || this.slots.find((s) => s.human);
      if (!nextHost) {
        this.destroy();
        return;
      }
      if (this.hostId === playerId) this.hostId = nextHost.id;
      this.recomputeColors();
      this.broadcastLobby();
      return;
    }

    // If match already started, convert departing human into CPU so game continues smoothly
    const slot = this.slots[idx];
    slot.human = false;
    slot.dif = 'med';
    slot.token = '';
    slot.connected = true;
    slot.ws = null;
    slot.name = 'CPU';
    const nextHost = this.slots.find((s) => s.human && s.connected) || this.slots.find((s) => s.human);
    if (!nextHost) {
      this.destroy();
      return;
    }
    if (this.hostId === playerId) this.hostId = nextHost.id;
    this.engine.convertToCpu(playerId);
    this.broadcastLobby();
  }

  private scheduleEmptyCleanupIfNeeded() {
    const anyConnected = this.slots.some((s) => s.human && s.connected);
    if (anyConnected) return;
    if (this.emptyRoomTimer) clearTimeout(this.emptyRoomTimer);
    this.emptyRoomTimer = setTimeout(() => {
      const stillAny = this.slots.some((s) => s.human && s.connected);
      if (!stillAny) this.destroy();
    }, 120000);
  }

  private destroy() {
    this.engine.stop();
    if (this.emptyRoomTimer) clearTimeout(this.emptyRoomTimer);
    for (const s of this.slots) {
      if (s.disconnectTimer) clearTimeout(s.disconnectTimer);
    }
    this.cleanupCb(this.code);
  }

  handleMessage(playerId: string, msg: ClientMessage) {
    const slot = this.slots.find((s) => s.id === playerId);
    if (!slot) return;

    switch (msg.type) {
      case 'room:leave':
        this.leavePlayer(playerId);
        return;

      case 'lobby:switchTeam': {
        if (this.started) return;
        const target = msg.team;
        if (slot.team === target) return;
        if (this.teamCount(target) < MAX_TEAM) {
          slot.team = target;
        } else {
          // Swap with a CPU on target team if available
          const cpu = this.slots.find((s) => !s.human && s.team === target);
          if (!cpu) return;
          cpu.team = slot.team;
          slot.team = target;
        }
        this.recomputeColors();
        this.broadcastLobby();
        return;
      }

      case 'lobby:setColor': {
        if (this.started || !isValidPlayerColor(msg.color)) return;
        if (slot.color === msg.color) return;
        const takenByHuman = this.slots.some((s) => s.id !== playerId && s.human && s.color === msg.color);
        if (takenByHuman) return;
        const prevColor = slot.color;
        const clashCpu = this.slots.find((s) => s.id !== playerId && !s.human && s.color === msg.color);
        slot.color = msg.color;
        if (clashCpu) {
          const used = this.slots.filter((s) => s.id !== clashCpu.id).map((s) => s.color);
          clashCpu.color = !used.includes(prevColor)
            ? prevColor
            : pickTeamColor(clashCpu.team, used);
        }
        this.broadcastLobby();
        return;
      }

      case 'lobby:setCpuLevel': {
        if (this.started || playerId !== this.hostId) return;
        const cpu = this.slots.find((s) => s.id === msg.cpuId && !s.human);
        if (!cpu) return;
        cpu.dif = msg.dif;
        this.broadcastLobby();
        return;
      }

      case 'lobby:setName': {
        if (this.started) return;
        slot.name = sanitizeName(msg.name);
        this.broadcastLobby();
        return;
      }

      case 'lobby:addCpu': {
        if (this.started || playerId !== this.hostId) return;
        if (this.slots.length >= MAX_PLAYERS || this.teamCount(msg.team) >= MAX_TEAM) return;
        this.createCpuSlot(msg.team);
        this.recomputeColors();
        this.broadcastLobby();
        return;
      }

      case 'lobby:removeCpu': {
        if (this.started || playerId !== this.hostId) return;
        const idx = this.slots.findIndex((s) => s.id === msg.cpuId && !s.human);
        if (idx < 0) return;
        this.slots.splice(idx, 1);
        this.recomputeColors();
        this.broadcastLobby();
        return;
      }

      case 'lobby:setConfig': {
        if (this.started || playerId !== this.hostId) return;
        if (msg.pace === 'Live' || msg.pace === 'Turns') this.pace = msg.pace;
        if (msg.dif === 'easy' || msg.dif === 'med' || msg.dif === 'hard') this.dif = msg.dif;
        if (msg.mods) this.mods = sanitizeModifiers(msg.mods);
        this.broadcastLobby();
        return;
      }

      case 'lobby:start': {
        if (this.started || playerId !== this.hostId) return;
        if (this.teamCount('B') < 1 || this.teamCount('T') < 1) {
          this.sendToPlayer(playerId, { type: 'room:error', message: 'Both teams need at least 1 player' });
          return;
        }
        this.startMatch();
        return;
      }

      case 'lobby:rematch': {
        if (!this.started || !this.engine.isOver || playerId !== this.hostId) return;
        this.startMatch();
        return;
      }

      case 'lobby:backToLobby': {
        if (!this.started || playerId !== this.hostId) return;
        this.engine.stop();
        this.started = false;
        this.broadcastLobby();
        return;
      }

      case 'game:pass':
      case 'game:dockPick':
      case 'game:tilePick':
      case 'game:cardPick':
      case 'game:playRunCard':
        if (this.started) this.engine.handle(playerId, msg);
        return;
    }
  }

  private startMatch() {
    this.started = true;
    this.broadcastLobby();
    this.engine.start({
      players: this.slots.map((s) => ({ id: s.id, team: s.team, human: s.human, name: s.name, color: s.color, dif: s.human ? undefined : s.dif || 'med' })),
      pace: this.pace,
      dif: this.dif,
      mods: this.mods,
    });
  }
}

export interface RoomManagerLimits {
  /** Rooms alive at once, server-wide. */
  maxRooms: number;
  /** Open sockets per client address. */
  maxSocketsPerIp: number;
  /** Rooms one client address may create per window. */
  maxCreatesPerWindow: number;
  createWindowMs: number;
  /** Mid-match disconnect grace before a CPU takes the seat. */
  reconnectGraceMs?: number;
}

const DEFAULT_LIMITS: RoomManagerLimits = {
  maxRooms: Number(process.env.MAX_ROOMS) || 500,
  maxSocketsPerIp: Number(process.env.MAX_SOCKETS_PER_IP) || 12,
  maxCreatesPerWindow: 8,
  createWindowMs: 10 * 60_000,
};

export class RoomManager {
  private rooms = new Map<string, GameRoom>();
  private socketPlayer = new WeakMap<WebSocket, { room: GameRoom; playerId: string }>();
  private socketsByIp = new Map<string, number>();
  private createLog = new Map<string, number[]>();

  constructor(private readonly limits: RoomManagerLimits = DEFAULT_LIMITS) {}

  /** Returns true if this address may create another room right now (and records the attempt). */
  private allowCreate(ip: string): boolean {
    const now = Date.now();
    const recent = (this.createLog.get(ip) || []).filter((t) => now - t < this.limits.createWindowMs);
    if (recent.length >= this.limits.maxCreatesPerWindow) {
      this.createLog.set(ip, recent);
      return false;
    }
    recent.push(now);
    this.createLog.set(ip, recent);
    if (this.createLog.size > 5000) {
      for (const [k, v] of this.createLog) if (!v.some((t) => now - t < this.limits.createWindowMs)) this.createLog.delete(k);
    }
    return true;
  }

  handleConnection(ws: WebSocket, ip = 'unknown') {
    const open = this.socketsByIp.get(ip) || 0;
    if (open >= this.limits.maxSocketsPerIp) {
      ws.close(1013, 'Too many connections');
      return;
    }
    this.socketsByIp.set(ip, open + 1);

    // Light per-socket flood guard: max 40 messages per 2s window
    let windowStart = Date.now();
    let windowCount = 0;

    ws.on('message', (raw) => {
      const nowMs = Date.now();
      if (nowMs - windowStart > 2000) {
        windowStart = nowMs;
        windowCount = 0;
      }
      if (++windowCount > 40) {
        ws.close(1008, 'Too many messages');
        return;
      }

      let parsed: unknown;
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
        // A bug or odd input must never take the whole server (and every room) down
        console.error('Error handling message', msg.type, err);
      }
    });

    ws.on('close', () => {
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

  private sendError(ws: WebSocket, message: string) {
    if (ws.readyState === 1) ws.send(JSON.stringify({ type: 'room:error', message } satisfies ServerMessage));
  }

  private dispatch(ws: WebSocket, msg: ClientMessage, ip: string) {
    if (msg.type === 'room:create') {
      const existing = this.socketPlayer.get(ws);
      if (existing) {
        existing.room.leavePlayer(existing.playerId);
        this.socketPlayer.delete(ws);
      }
      if (this.rooms.size >= this.limits.maxRooms) {
        this.sendError(ws, 'Server is busy. Please try again in a few minutes.');
        return;
      }
      if (!this.allowCreate(ip)) {
        this.sendError(ws, 'Too many rooms created. Please wait a few minutes.');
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

    if (msg.type === 'room:join') {
      const existing = this.socketPlayer.get(ws);
      if (existing) {
        existing.room.leavePlayer(existing.playerId);
        this.socketPlayer.delete(ws);
      }
      const code = typeof msg.code === 'string' ? msg.code.trim().toUpperCase() : '';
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
    if (msg.type === 'room:leave') {
      this.socketPlayer.delete(ws);
    }
    binding.room.handleMessage(binding.playerId, msg);
  }
}
