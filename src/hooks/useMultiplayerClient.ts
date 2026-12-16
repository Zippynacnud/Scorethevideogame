import { useCallback, useEffect, useRef, useState, type Dispatch, type SetStateAction } from 'react';
import type {
  ChipFlash,
  ClientMessage,
  MatchPublicState,
  PlayerPrivateState,
  RoomLobbyState,
  ServerMessage,
} from '../game/mpTypes';
import { playMatchSound } from '../lib/matchSound';
import { spawnConfetti, type Screen } from '../lib/ui';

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

  // Session tokens are kept in memory only
  const wsRef = useRef<WebSocket | null>(null);
  const sessionRef = useRef<{ code: string; name: string; token: string } | null>(null);
  const intentionalClose = useRef(false);
  const reconnectTimer = useRef<number | null>(null);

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

  const closeSocket = useCallback(() => {
    intentionalClose.current = true;
    cleanupSocketOnly();
    sessionRef.current = null;
  }, [cleanupSocketOnly]);

  useEffect(() => () => closeSocket(), [closeSocket]);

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
    (initialMsg: ClientMessage, nameForSession: string) => {
      cleanupSocketOnly();
      intentionalClose.current = false;
      setConnecting(true);
      setError(null);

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
          case 'room:joined':
            setConnecting(false);
            setError(null);
            setMyId(msg.playerId);
            setLobby(msg.lobby);
            sessionRef.current = { code: msg.code, name: nameForSession, token: msg.token };
            if (!msg.lobby.started) {
              setMatch(null);
              setSelf(null);
              setScreen('mpLobby');
            }
            return;

          case 'room:error':
            setConnecting(false);
            setError(msg.message);
            showToast(msg.message);
            return;

          case 'room:left':
            closeSocket();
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
            setMatch(msg.match);
            setSelf(msg.self);
            setScreen('mpPlaying');
            return;

          case 'game:sound':
            playMatchSound(msg.sound);
            return;

          case 'game:chipFlash':
            setChipFlash((prev) => ({ ...prev, [msg.playerId]: { color: msg.color, label: msg.label } }));
            window.setTimeout(() => {
              setChipFlash((prev) => ({ ...prev, [msg.playerId]: null }));
            }, msg.durationMs || 1400);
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
              connectAndSend({ type: 'room:join', code: sess.code, name: sess.name, token: sess.token }, sess.name);
            }
          }, 1500);
        } else {
          setError('Could not connect to room server');
        }
      };
    },
    [cleanupSocketOnly, closeSocket, resetRoomState, setScreen, showToast]
  );

  const createRoom = useCallback(
    (name: string) => connectAndSend({ type: 'room:create', name }, name),
    [connectAndSend]
  );

  const joinRoom = useCallback(
    (code: string, name: string) => connectAndSend({ type: 'room:join', code, name }, name),
    [connectAndSend]
  );

  const leaveRoom = useCallback(() => {
    send({ type: 'room:leave' });
    closeSocket();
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

  return { connecting, error, lobby, match, self, myId, chipFlash, copied, send, createRoom, joinRoom, leaveRoom, copyInvite };
}
