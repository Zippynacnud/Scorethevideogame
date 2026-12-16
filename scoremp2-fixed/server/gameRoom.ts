import crypto from 'node:crypto';
import type { WebSocket } from 'ws';
import { MatchEngine } from '../src/game/match/MatchEngine.ts';
import type {
  ClientMessage,
  LobbyPlayer,
  RoomLobbyState,
  ServerMessage,
} from '../src/game/mpTypes.ts';
import type { Difficulty, Pace, Team } from '../src/game/types.ts';
import { parseClientMessage } from './validate.ts';

const ROOM_ALPHABET = 'ABCDEFGHJKLMNPQRSTUVWXYZ23456789';
const TEAM_COLORS: Record<Team, [string, string]> = {
  B: ['#38b6ff', '#8e5cf0'],
  T: ['#555555', '#ff6fb1'],
};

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
  disconnectTimer: ReturnType<typeof setTimeout> | null;
}

export class GameRoom {
  readonly code: string;
  hostId: string;
  pace: Pace = 'Live';
  dif: Difficulty = 'med';
  started = false;
  private slots: RoomSlot[] = [];
  private humanSeq = 0;
  private cpuSeq = 0;
  private cleanupCb: (code: string) => void;
  private emptyRoomTimer: ReturnType<typeof setTimeout> | null = null;

  private readonly engine: MatchEngine;

  constructor(code: string, hostName: string, hostWs: WebSocket, cleanupCb: (code: string) => void) {
    this.code = code;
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
    const host = this.createHumanSlot(hostName, 'B', hostWs);
    this.hostId = host.id;
    this.recomputeColors();
  }

  private createHumanSlot(name: string, team: Team, ws: WebSocket): RoomSlot {
    this.humanSeq += 1;
    const slot: RoomSlot = {
      id: `h${this.humanSeq}`,
      name: sanitizeName(name),
      team,
      human: true,
      token: crypto.randomBytes(16).toString('hex'),
      ws,
      connected: true,
      color: TEAM_COLORS[team][0],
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
      color: TEAM_COLORS[team][0],
      disconnectTimer: null,
    };
    this.slots.push(slot);
    return slot;
  }

  private recomputeColors() {
    const counts: Record<Team, number> = { B: 0, T: 0 };
    for (const s of this.slots) {
      const idx = Math.min(1, counts[s.team]);
      s.color = TEAM_COLORS[s.team][idx];
      counts[s.team] += 1;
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
    }));
    return {
      code: this.code,
      hostId: this.hostId,
      pace: this.pace,
      dif: this.dif,
      players,
      started: this.started,
    };
  }

  private broadcastLobby() {
    this.broadcastAll({ type: 'lobby:state', lobby: this.getLobbyState() });
  }

  private broadcastMatchState() {
    if (!this.started) return;
    const match = this.engine.publicState();
    for (const s of this.slots) {
      if (!s.human || !s.connected) continue;
      this.send(s.ws, { type: 'game:state', match, self: this.engine.privateState(s.id) });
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

  joinPlayer(ws: WebSocket, name: string, token?: string): { ok: true; playerId: string } | { ok: false; error: string } {
    if (this.emptyRoomTimer) {
      clearTimeout(this.emptyRoomTimer);
      this.emptyRoomTimer = null;
    }

    // Reconnect existing player by token
    if (token) {
      const existing = this.slots.find((s) => s.human && s.token === token);
      if (existing) {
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
        } else {
          this.broadcastLobby();
        }
        return { ok: true, playerId: existing.id };
      }
    }

    if (this.started) {
      return { ok: false, error: 'Match already in progress' };
    }

    const humans = this.slots.filter((s) => s.human);
    if (humans.length >= 4) {
      return { ok: false, error: 'Room is full (4 players max)' };
    }

    // Choose team with fewer players; if total slots == 4, replace a CPU slot
    let targetTeam: Team = this.teamCount('B') <= this.teamCount('T') ? 'B' : 'T';
    if (this.slots.length >= 4) {
      const cpuIdx = this.slots.findIndex((s) => !s.human && s.team === targetTeam);
      const anyCpuIdx = cpuIdx >= 0 ? cpuIdx : this.slots.findIndex((s) => !s.human);
      if (anyCpuIdx >= 0) {
        targetTeam = this.slots[anyCpuIdx].team;
        this.slots.splice(anyCpuIdx, 1);
      } else {
        return { ok: false, error: 'Room is full' };
      }
    }

    const joined = this.createHumanSlot(name, targetTeam, ws);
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
      // Short grace period in lobby so page hiccups can reconnect; otherwise remove
      slot.disconnectTimer = setTimeout(() => {
        this.removeHuman(playerId);
      }, 6000);
      this.broadcastLobby();
      this.scheduleEmptyCleanupIfNeeded();
      return;
    }

    // In active match: schedule prompt fallback so match never hangs
    this.engine.playerDisconnected(playerId);
    this.broadcastMatchState();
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
    }, 30000);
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
        if (this.teamCount(target) < 2) {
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

      case 'lobby:addCpu': {
        if (this.started || playerId !== this.hostId) return;
        if (this.slots.length >= 4 || this.teamCount(msg.team) >= 2) return;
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

      case 'game:dockPick':
      case 'game:tilePick':
      case 'game:cardPick':
      case 'game:tradeRequest':
      case 'game:tradeRespond':
        if (this.started) this.engine.handle(playerId, msg);
        return;
    }
  }

  private startMatch() {
    this.started = true;
    this.broadcastLobby();
    this.engine.start({
      players: this.slots.map((s) => ({ id: s.id, team: s.team, human: s.human, name: s.name, color: s.color })),
      pace: this.pace,
      dif: this.dif,
    });
  }
}

export class RoomManager {
  private rooms = new Map<string, GameRoom>();
  private socketPlayer = new WeakMap<WebSocket, { room: GameRoom; playerId: string }>();

  handleConnection(ws: WebSocket) {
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
        this.dispatch(ws, msg);
      } catch (err) {
        // A bug or odd input must never take the whole server (and every room) down
        console.error('Error handling message', msg.type, err);
      }
    });

    ws.on('close', () => {
      const binding = this.socketPlayer.get(ws);
      if (binding) {
        this.socketPlayer.delete(ws);
        binding.room.handleDisconnect(binding.playerId, ws);
      }
    });
  }

  private dispatch(ws: WebSocket, msg: ClientMessage) {
    if (msg.type === 'room:create') {
      const existing = this.socketPlayer.get(ws);
      if (existing) {
        existing.room.leavePlayer(existing.playerId);
        this.socketPlayer.delete(ws);
      }
      const code = makeRoomCode(new Set(this.rooms.keys()));
      const room = new GameRoom(code, msg.name, ws, (c) => this.rooms.delete(c));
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
        ws.send(JSON.stringify({ type: 'room:error', message: `Room "${code}" not found` } satisfies ServerMessage));
        return;
      }
      const res = room.joinPlayer(ws, msg.name, msg.token);
      if (!res.ok) {
        ws.send(JSON.stringify({ type: 'room:error', message: res.error } satisfies ServerMessage));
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
