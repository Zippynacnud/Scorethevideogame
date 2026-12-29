import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type { Modifiers } from '../game/modifiers';
import type {
  ChipFlash,
  ClientMessage,
  MatchPublicState,
  PlayerPrivateState,
  RoomLobbyState,
  ServerMessage,
} from '../game/mpTypes';
import { playMatchSound } from '../lib/matchSound';
import { reuse } from '../lib/share';
import {
  clearMpSession,
  getInitialRoomCode,
  getSavedMpSession,
  saveMpSession,
  savePlayerName,
  spawnConfetti,
  type SavedMpSession,
  type Screen,
} from '../lib/ui';

interface Options {
  showToast: (text: string) => void;
  setScreen: Dispatch<SetStateAction<Screen>>;
}

/** WebSocket client for online rooms: connection, reconnect, and server-message handling. */
export function useMultiplayerClient({ showToast, setScreen }: Options) {
  const [connecting, setConnecting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [lobby, setLobby] = useState<RoomLobbyState | null>(null);
  const [match, setMatch] = useState<MatchPublicState | null>(null);
  const [self, setSelf] = useState<PlayerPrivateState | null>(null);
  const [myId, setMyId] = useState('');
  const [chipFlash, setChipFlash] = useState<Record<string, ChipFlash | null>>({});
  const [copied, setCopied] = useState(false);
  const [savedSession, setSavedSession] = useState<SavedMpSession | null>(() => getSavedMpSession());

  const wsRef = useRef<WebSocket | null>(null);
  const sessionRef = useRef<SavedMpSession | null>(savedSession);
  const intentionalClose = useRef(false);
  const reconnectTimer = useRef<number | null>(null);
  const autoRejoinAttempted = useRef(false);

  const cleanupSocketOnly = useCallback(() => {
    if (reconnectTimer.current) {
      window.clearTimeout(reconnectTimer.current);
      reconnectTimer.current = null;
    }
    if (wsRef.current) {
      try {
        wsRef.current.close();
      } catch {
        // ignore
      }
      wsRef.current = null;
    }
  }, []);

  const clearStoredSession = useCallback(() => {
    sessionRef.current = null;
    setSavedSession(null);
    clearMpSession();
  }, []);

  const closeSocket = useCallback(
    (clearSession = true) => {
      intentionalClose.current = true;
      cleanupSocketOnly();
      if (clearSession) clearStoredSession();
    },
    [cleanupSocketOnly, clearStoredSession]
  );

  useEffect(() => () => closeSocket(false), [closeSocket]);

  const send = useCallback((msg: ClientMessage) => {
    const ws = wsRef.current;
    if (ws && ws.readyState === WebSocket.OPEN) ws.send(JSON.stringify(msg));
  }, []);

  const resetRoomState = useCallback(() => {
    setLobby(null);
    setMatch(null);
    setSelf(null);
    setMyId('');
  }, []);

  const connectAndSend = useCallback(
    (initialMsg: ClientMessage, nameForSession: string, colorForSession?: string) => {
      cleanupSocketOnly();
      intentionalClose.current = false;
      setConnecting(true);
      setError(null);
      savePlayerName(nameForSession);

      const proto = window.location.protocol === 'https:' ? 'wss:' : 'ws:';
      const ws = new WebSocket(`${proto}//${window.location.host}/ws`);
      wsRef.current = ws;

      ws.onopen = () => ws.send(JSON.stringify(initialMsg));

      ws.onmessage = (ev) => {
        let msg: ServerMessage;
        try {
          msg = JSON.parse(String(ev.data)) as ServerMessage;
        } catch {
          return;
        }
        switch (msg.type) {
          case 'room:joined': {
            setConnecting(false);
            setError(null);
            setMyId(msg.playerId);
            setLobby(msg.lobby);
            const me = msg.lobby.players.find((p) => p.id === msg.playerId);
            const nextSession: SavedMpSession = {
              code: msg.code,
              name: me?.name || nameForSession,
              token: msg.token,
              color: me?.color || colorForSession,
            };
            sessionRef.current = nextSession;
            setSavedSession(nextSession);
            saveMpSession(nextSession);
            if (!msg.lobby.started) {
              setMatch(null);
              setSelf(null);
              setScreen('mpLobby');
            }
            return;
          }

          case 'room:error': {
            setConnecting(false);
            setError(msg.message);
            showToast(msg.message);
            const lower = msg.message.toLowerCase();
            if (lower.includes('not found') || lower.includes('already in progress')) {
              clearStoredSession();
              intentionalClose.current = true;
            }
            return;
          }

          case 'room:left':
            closeSocket(true);
            resetRoomState();
            setScreen('menu');
            return;

          case 'lobby:state':
            setLobby(msg.lobby);
            if (!msg.lobby.started) {
              setMatch(null);
              setSelf(null);
              setScreen((prev) => (prev === 'mpPlaying' ? 'mpLobby' : prev));
            }
            return;

          case 'game:state':
            setMatch((prev) => (prev ? reuse(prev, msg.match) : msg.match));
            setSelf((prev) => (prev ? reuse(prev, msg.self) : msg.self));
            setScreen('mpPlaying');
            return;

          case 'game:sound':
            playMatchSound(msg.sound);
            return;

          case 'game:chipFlash':
            setChipFlash((prev) => ({ ...prev, [msg.playerId]: { color: msg.color, label: msg.label } }));
            window.setTimeout(() => {
              setChipFlash((prev) => ({ ...prev, [msg.playerId]: null }));
            }, msg.durationMs || 1200);
            return;

          case 'game:toast':
            showToast(msg.message);
            return;

          case 'game:confetti':
            spawnConfetti();
            return;
        }
      };

      ws.onclose = () => {
        if (intentionalClose.current) return;
        setConnecting(false);
        const sess = sessionRef.current;
        if (sess) {
          reconnectTimer.current = window.setTimeout(() => {
            if (!intentionalClose.current && sessionRef.current) {
              connectAndSend(
                {
                  type: 'room:join',
                  code: sess.code,
                  name: sess.name,
                  token: sess.token,
                  ...(sess.color ? { color: sess.color } : undefined),
                },
                sess.name,
                sess.color
              );
            }
          }, 1500);
        } else {
          setError('Could not connect to room server');
        }
      };
    },
    [cleanupSocketOnly, clearStoredSession, closeSocket, resetRoomState, setScreen, showToast]
  );

  // Auto-rejoin a saved multiplayer session on page reload / accidental tab close
  useEffect(() => {
    if (autoRejoinAttempted.current) return;
    autoRejoinAttempted.current = true;
    const saved = sessionRef.current;
    if (!saved) return;
    const urlRoom = getInitialRoomCode();
    if (urlRoom && urlRoom !== saved.code) return;
    connectAndSend(
      {
        type: 'room:join',
        code: saved.code,
        name: saved.name,
        token: saved.token,
        ...(saved.color ? { color: saved.color } : undefined),
      },
      saved.name,
      saved.color
    );
  }, [connectAndSend]);

  const createRoom = useCallback(
    (name: string, color?: string, mods?: Modifiers) =>
      connectAndSend({ type: 'room:create', name, ...(color ? { color } : undefined), ...(mods ? { mods } : undefined) }, name, color),
    [connectAndSend]
  );

  const joinRoom = useCallback(
    (code: string, name: string, color?: string) => {
      const normalized = code.trim().toUpperCase();
      const saved = sessionRef.current;
      const token = saved && saved.code === normalized ? saved.token : undefined;
      connectAndSend(
        {
          type: 'room:join',
          code: normalized,
          name,
          ...(token ? { token } : undefined),
          ...(color ? { color } : undefined),
        },
        name,
        color
      );
    },
    [connectAndSend]
  );

  const rejoinSavedSession = useCallback(() => {
    const saved = sessionRef.current;
    if (!saved) return;
    connectAndSend(
      {
        type: 'room:join',
        code: saved.code,
        name: saved.name,
        token: saved.token,
        ...(saved.color ? { color: saved.color } : undefined),
      },
      saved.name,
      saved.color
    );
  }, [connectAndSend]);

  const dismissSavedSession = useCallback(() => {
    clearStoredSession();
    setError(null);
  }, [clearStoredSession]);

  const leaveRoom = useCallback(() => {
    send({ type: 'room:leave' });
    closeSocket(true);
    resetRoomState();
    setScreen('menu');
  }, [send, closeSocket, resetRoomState, setScreen]);

  const copyInvite = useCallback(() => {
    if (!lobby) return;
    const shareUrl = `${window.location.origin}/?room=${lobby.code}`;
    if (navigator.clipboard && navigator.clipboard.writeText) {
      navigator.clipboard
        .writeText(shareUrl)
        .then(() => {
          setCopied(true);
          showToast('Invite link copied');
          window.setTimeout(() => setCopied(false), 1800);
        })
        .catch(() => showToast(`Room code: ${lobby.code}`));
    } else {
      showToast(`Room code: ${lobby.code}`);
    }
  }, [lobby, showToast]);

  return {
    connecting,
    error,
    lobby,
    match,
    self,
    myId,
    chipFlash,
    copied,
    savedSession,
    send,
    createRoom,
    joinRoom,
    rejoinSavedSession,
    dismissSavedSession,
    leaveRoom,
    copyInvite,
  };
}
