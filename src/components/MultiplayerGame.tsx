import React, { useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { HelpCircle, LogOut, Moon, Settings, Sun, Vibrate, VibrateOff, Volume2, VolumeX } from 'lucide-react';
import { LOGO_SRC } from '../game/assets';
import { canPlayRole } from '../game/cards';
import type { ClientMessage, MatchPublicState, PlayerPrivateState } from '../game/mpTypes';
import { fx } from '../game/sound';
import type { Card, DockView, Team, ThemeMode } from '../game/types';
import { DockPanel } from './DockPanel';
import { HexBoard } from './HexBoard';
import { PlayingCard } from './PlayingCard';
import { TrophyRow } from './TrophyRow';

interface ChipFlash {
  color: string;
  label?: string;
}

interface MultiplayerGameProps {
  match: MatchPublicState;
  self: PlayerPrivateState;
  rollMs: number;
  theme: ThemeMode;
  soundOn: boolean;
  hapticOn: boolean;
  chipFlash: Record<string, ChipFlash | null>;
  onSend: (msg: ClientMessage) => void;
  onOpenGuide: () => void;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onToggleHaptic: () => void;
  onLeaveRoom: () => void;
  /** Single-player mode: no room code, Settings button instead of the room menu. */
  solo?: boolean;
  paused?: boolean;
  onOpenSettings?: () => void;
}

export const MultiplayerGame: React.FC<MultiplayerGameProps> = ({
  match,
  self,
  rollMs,
  theme,
  soundOn,
  hapticOn,
  chipFlash,
  onSend,
  onOpenGuide,
  onToggleTheme,
  onToggleSound,
  onToggleHaptic,
  onLeaveRoom,
  solo = false,
  paused = false,
  onOpenSettings,
}) => {
  const [menuOpen, setMenuOpen] = useState(false);
  const [confirmLeave, setConfirmLeave] = useState(false);
  const [selIds, setSelIds] = useState<number[]>([]);
  const handContainerRef = useRef<HTMLDivElement | null>(null);
  const prevCardRects = useRef<Map<number, { rect: DOMRect; clone: HTMLElement }>>(new Map());
  const prevHandIds = useRef<Set<number>>(new Set());
  const enterTimestamps = useRef<Map<number, number>>(new Map());
  const lastSpinKey = useRef<number>(0);

  useEffect(() => {
    if (!menuOpen) setConfirmLeave(false);
  }, [menuOpen]);

  // Reset card selection whenever server pick prompt changes
  useEffect(() => {
    setSelIds([]);
  }, [self.pickMode?.promptId]);

  // Play personal coin flip audio strictly when YOUR own coin spin starts.
  // Keyed on the spin itself: in online play every game update arrives as a fresh `dock` object,
  // and depending on that identity restarted this effect and cut the roll sound off mid-flip.
  const coinSpinKey = self.dock.kind === 'coin' ? self.dock.spinKey : 0;
  const coinOutcome = self.dock.kind === 'coin' ? self.dock.outcome : null;
  useEffect(() => {
    if (!coinSpinKey || !coinOutcome) return;
    if (coinSpinKey === lastSpinKey.current) return;
    lastSpinKey.current = coinSpinKey;

    const out = coinOutcome;
    const steps = [0, 0.05, 0.11, 0.18, 0.27, 0.38, 0.51, 0.67, 0.84];
    const t0 = performance.now();
    let last = -1;
    let raf = 0;

    const frame = (now: number) => {
      const p = Math.min(1, (now - t0) / rollMs);
      let cur = 0;
      for (let i = 0; i < steps.length; i++) if (p >= steps[i]) cur = i;
      if (cur !== last && p < 1) {
        last = cur;
        fx.tick(p);
      }
      if (p < 1) {
        raf = requestAnimationFrame(frame);
      } else {
        fx.outcome(out);
        fx.vib(out === 'RUN' ? [18, 25, 20] : [22, 25, 22]);
      }
    };
    raf = requestAnimationFrame(frame);
    return () => cancelAnimationFrame(raf);
  }, [coinSpinKey, coinOutcome, rollMs]);

  // Ghost fly-out animation for discarded/played cards from local player hand
  useLayoutEffect(() => {
    const container = handContainerRef.current;
    if (!container) return;

    const currentIds = new Set(self.hand.map((c) => c.id));
    for (const [id, info] of prevCardRects.current.entries()) {
      if (!currentIds.has(id) && info.rect.width > 0) {
        const ghost = info.clone;
        ghost.className = `${ghost.className.replace(/\b(in|pick|sel|dim)\b/g, '').trim()} ghost`;
        ghost.style.cssText = `left:${info.rect.left}px;top:${info.rect.top}px;width:${info.rect.width}px;height:${info.rect.height}px;`;
        document.body.appendChild(ghost);
        window.setTimeout(() => ghost.remove(), 320);
      }
    }

    for (const id of enterTimestamps.current.keys()) {
      if (!currentIds.has(id)) enterTimestamps.current.delete(id);
    }

    const nextMap = new Map<number, { rect: DOMRect; clone: HTMLElement }>();
    const cardEls = container.querySelectorAll<HTMLElement>('[data-card-id]');
    cardEls.forEach((el) => {
      const cid = Number(el.dataset.cardId);
      if (!Number.isNaN(cid)) {
        nextMap.set(cid, {
          rect: el.getBoundingClientRect(),
          clone: el.cloneNode(true) as HTMLElement,
        });
      }
    });
    prevCardRects.current = nextMap;
    prevHandIds.current = currentIds;
  }, [self.hand]);

  const myTeam = self.myTeam;
  const oppTeam: Team = myTeam === 'B' ? 'T' : 'B';
  const teammateId = match.order.find((id) => id !== self.myId && match.players[id]?.team === myTeam);
  const isHost = self.myId === match.hostId;

  // Build DockView combining server state + local interactive pick buttons
  const dockView: DockView = useMemo(() => {
    if (match.over && self.dock.kind === 'message') {
      return {
        ...self.dock,
        buttons: isHost
          ? [
              { label: solo ? 'Menu' : 'Lobby', value: 'lobby', alt: true },
              { label: 'Play again', value: 'rematch' },
            ]
          : undefined,
        sub: isHost ? self.dock.sub : `${self.dock.sub || ''} · waiting for host`,
        onPick: (val) => {
          if (val === 'rematch') onSend({ type: 'lobby:rematch' });
          else if (val === 'lobby') onSend({ type: 'lobby:backToLobby' });
        },
      };
    }

    if (self.pickMode && self.dock.kind === 'message') {
      const pm = self.pickMode;
      if (pm.kind === 'challengePick') {
        const hasPrimary = selIds.some((id) => {
          const c = self.hand.find((h) => h.id === id);
          return c && pm.role ? canPlayRole(c, pm.role) : false;
        });
        return {
          ...self.dock,
          buttons: [{ label: 'Lock in', value: 'lock', disabled: !hasPrimary }],
          onPick: () => {
            if (!hasPrimary) return;
            onSend({ type: 'game:cardPick', promptId: pm.promptId, cardIds: selIds });
          },
        };
      }
      if (pm.kind === 'tradeOffer') {
        return {
          ...self.dock,
          buttons: [
            { label: 'Cancel', value: 'cancel', alt: true },
            { label: 'Offer card', value: 'swap', disabled: selIds.length !== 1 },
          ],
          onPick: (val) => {
            onSend({
              type: 'game:cardPick',
              promptId: pm.promptId,
              cardIds: val === 'swap' ? selIds : [],
            });
          },
        };
      }
      if (pm.kind === 'tradeRespond') {
        const req = pm.requiredCount || 1;
        return {
          ...self.dock,
          buttons: [
            { label: 'Decline', value: 'decline', alt: true },
            { label: 'Accept', value: 'accept', disabled: selIds.length !== req },
          ],
          onPick: (val) => {
            onSend({
              type: 'game:tradeRespond',
              promptId: pm.promptId,
              accept: val === 'accept',
              cardIds: val === 'accept' ? selIds : [],
            });
          },
        };
      }
    }

    if (self.dock.kind === 'message' && self.dock.buttons?.length && self.dock.promptId) {
      const promptId = self.dock.promptId;
      return {
        ...self.dock,
        onPick: (value) => onSend({ type: 'game:dockPick', promptId, value }),
      };
    }

    return self.dock;
  }, [match.over, self.dock, self.pickMode, self.hand, selIds, isHost, onSend]);

  const canTapRunCard = (c: Card): boolean => {
    return !self.pickMode && self.idle && !self.tilePromptId && !match.over && c.t === 'run';
  };

  const canPickCard = (c: Card): boolean => {
    const pm = self.pickMode;
    if (!pm) return false;
    if (pm.kind === 'discard' || pm.kind === 'tradeOffer' || pm.kind === 'tradeRespond') return true;
    if (pm.kind === 'challengePick' && pm.role) {
      return canPlayRole(c, pm.role) || c.t === 'en';
    }
    return false;
  };

  const handleCardClick = (c: Card) => {
    const pm = self.pickMode;
    if (!pm) {
      if (canTapRunCard(c)) {
        onSend({ type: 'game:playRunCard', cardId: c.id });
      }
      return;
    }
    if (pm.kind === 'discard') {
      onSend({ type: 'game:cardPick', promptId: pm.promptId, cardIds: [c.id] });
      return;
    }
    if (pm.kind === 'challengePick' && pm.role) {
      setSelIds((prev) => {
        if (prev.includes(c.id)) return prev.filter((id) => id !== c.id);
        const kept = prev.filter((id) => {
          const existing = self.hand.find((h) => h.id === id);
          if (!existing) return false;
          if (c.t === 'en') return existing.t !== 'en';
          return existing.t === 'en';
        });
        return [...kept, c.id];
      });
      return;
    }
    if (pm.kind === 'tradeOffer') {
      setSelIds((prev) => (prev.includes(c.id) ? [] : [c.id]));
      return;
    }
    if (pm.kind === 'tradeRespond') {
      const req = pm.requiredCount || 1;
      setSelIds((prev) => {
        if (prev.includes(c.id)) return prev.filter((id) => id !== c.id);
        if (prev.length >= req) return [...prev.slice(1), c.id];
        return [...prev, c.id];
      });
    }
  };

  const renderPlayerStrip = (team: Team, slotClass: string) => {
    const ids = match.order.filter((id) => match.players[id]?.team === team);
    return (
      <div className={`side-strip ${slotClass}`}>
        {ids.map((id) => {
          const p = match.players[id];
          const fl = chipFlash[id];
          const isMe = id === self.myId;
          const displayName = isMe ? 'You' : p.n;
          const isOffline = Boolean(p.human && !p.connected);
          const trophyCount = match.trophies[id] || 0;
          const hasThree = !isOffline && trophyCount >= 3;
          return (
            <span key={id} className="chip">
              <span
                className={`nm${fl ? ' go' : ''}${isOffline ? ' offline' : ''}${hasThree ? ' rainbow' : ''}`}
                style={fl && fl.color ? { background: fl.color, borderColor: fl.color } : undefined}
              >
                <i className="dot" style={{ background: isOffline ? '#848c9c' : p.color }} />
                <span>{fl?.label || displayName}</span>
                {isOffline && !fl?.label && <em className="nm-off">Off</em>}
              </span>
              {!isMe && <small>{p.handCount}</small>}
              <TrophyRow count={trophyCount} />
              {id === teammateId && !isOffline && (
                <button
                  type="button"
                  className="tb"
                  data-no-tap-haptic={!self.idle ? '1' : undefined}
                  aria-label="Trade cards"
                  onClick={() => onSend({ type: 'game:tradeRequest' })}
                >
                  ⇄
                </button>
              )}
            </span>
          );
        })}
      </div>
    );
  };

  const currentTurnMeta = match.players[match.turnPlayerId];
  const now = performance.now();
  let newCardIdx = 0;

  return (
    <>
      <div className="app-shell game-shell">
        <header className="game-header flex items-center justify-between">
          <div className="flex items-center gap-2">
            <img src={LOGO_SRC} alt="Score" className="brand-logo" referrerPolicy="no-referrer" />
            <span className="font-extrabold text-lg tracking-tight" style={{ color: 'var(--ink)' }}>
              Score
            </span>
            {!solo && (
              <span
                className="text-[11px] font-extrabold uppercase px-2 py-0.5 rounded-full"
                style={{ background: 'var(--panel)', border: '2px solid var(--line)', color: 'var(--ink2)' }}
              >
                {match.code}
              </span>
            )}
          </div>
          {!match.live && currentTurnMeta && (
            <span className={`pill ${currentTurnMeta.team === myTeam ? 'me' : 'ai'}`} style={{ maxWidth: 112 }}>
              <span className="truncate">
                {currentTurnMeta.id === self.myId ? 'Your turn' : `${currentTurnMeta.n}’s turn`}
              </span>
            </span>
          )}
          <div className="flex items-center gap-1.5">
            <button
              type="button"
              className="pill"
              aria-label="How to Play"
              onClick={onOpenGuide}
              style={{ padding: '4px 9px' }}
            >
              <HelpCircle size={16} />
            </button>
            <button
              type="button"
              className="pill"
              aria-label={solo ? 'Settings' : 'Room Menu'}
              onClick={() => (solo ? onOpenSettings?.() : setMenuOpen(true))}
              style={{ padding: '4px 10px' }}
            >
              {solo ? <Settings size={16} /> : <LogOut size={15} />}
            </button>
          </div>
        </header>

        <div className="landscape-bar">
          <div className="flex items-center gap-1.5 min-w-0">
            {!solo && (
              <span
                className="text-[11px] font-extrabold uppercase px-2 py-0.5 rounded-full shrink-0"
                style={{ background: 'var(--panel)', border: '2px solid var(--line)', color: 'var(--ink2)' }}
              >
                {match.code}
              </span>
            )}
            {!match.live && currentTurnMeta && (
              <span className={`pill ${currentTurnMeta.team === myTeam ? 'me' : 'ai'}`} style={{ maxWidth: 120 }}>
                <span className="truncate">
                  {currentTurnMeta.id === self.myId ? 'Your turn' : `${currentTurnMeta.n}’s turn`}
                </span>
              </span>
            )}
          </div>
          <div className="flex items-center gap-1.5 shrink-0">
            <button
              type="button"
              className="pill"
              aria-label="How to Play"
              onClick={onOpenGuide}
              style={{ padding: '3px 8px' }}
            >
              <HelpCircle size={15} />
            </button>
            <button
              type="button"
              className="pill"
              aria-label={solo ? 'Settings' : 'Room Menu'}
              onClick={() => (solo ? onOpenSettings?.() : setMenuOpen(true))}
              style={{ padding: '3px 9px' }}
            >
              {solo ? <Settings size={15} /> : <LogOut size={14} />}
            </button>
          </div>
        </div>

        {renderPlayerStrip(oppTeam, 'strip-opp')}

        <HexBoard
          order={match.order}
          players={match.players}
          pos={match.pos}
          trophies={match.trophies}
          legalMoves={self.legalMoves}
          myTeam={myTeam}
          onTileClick={(tileKey) => {
            if (self.tilePromptId) {
              onSend({ type: 'game:tilePick', promptId: self.tilePromptId, tileKey });
            }
          }}
        />

        {renderPlayerStrip(myTeam, 'strip-me')}

        <DockPanel view={dockView} rollMs={rollMs} paused={paused} />

        <div className="hand-row" ref={handContainerRef}>
          {self.hand.map((c) => {
            const isNew = !prevHandIds.current.has(c.id);
            if (isNew && !enterTimestamps.current.has(c.id)) {
              enterTimestamps.current.set(c.id, now + newCardIdx++ * 60);
            }
            const tEnter = enterTimestamps.current.get(c.id);
            const elapsed = tEnter !== undefined ? now - tEnter : 999;
            const enterDelayMs = tEnter !== undefined && elapsed < 340 ? -elapsed : undefined;

            const runReady = canTapRunCard(c);
            const pickable = canPickCard(c) || runReady;
            const selected = selIds.includes(c.id);
            const dimmed = Boolean(self.pickMode && !canPickCard(c));

            return (
              <PlayingCard
                key={c.id}
                card={c}
                pickable={pickable}
                runReady={runReady}
                selected={selected}
                dimmed={dimmed}
                enterDelayMs={enterDelayMs}
                onClick={pickable ? () => handleCardClick(c) : undefined}
              />
            );
          })}
        </div>
      </div>

      {menuOpen && (
        <div
          className="sheet"
          onClick={(e) => {
            if (e.target === e.currentTarget) setMenuOpen(false);
          }}
        >
          <div className="box">
            <h2>Room {match.code}</h2>

            <span className="sheet-label">Appearance, Sound &amp; Haptics</span>
            <div className="flex flex-wrap gap-2">
              <button
                type="button"
                className="pill flex-1 justify-center py-2.5 gap-1.5"
                onClick={onToggleTheme}
              >
                {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
                <span>{theme === 'dark' ? 'Light' : 'Dark'}</span>
              </button>
              <button
                type="button"
                className="pill flex-1 justify-center py-2.5 gap-1.5"
                onClick={onToggleSound}
              >
                {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
                <span>{soundOn ? 'Sound On' : 'Muted'}</span>
              </button>
              <button
                type="button"
                className="pill flex-1 justify-center py-2.5 gap-1.5"
                data-no-tap-haptic="1"
                onClick={onToggleHaptic}
              >
                {hapticOn ? <Vibrate size={15} /> : <VibrateOff size={15} />}
                <span>{hapticOn ? 'Haptics On' : 'Haptics Off'}</span>
              </button>
            </div>

            <div className="row-btns" style={{ marginTop: 16 }}>
              <button type="button" className="flip alt" onClick={() => setMenuOpen(false)}>
                Resume
              </button>
              <button
                type="button"
                className="flip"
                style={{
                  background: confirmLeave ? '#b91c1c' : 'var(--red)',
                  boxShadow: '0 4px 0 #8a1414',
                }}
                onClick={() => {
                  if (!confirmLeave) {
                    setConfirmLeave(true);
                    return;
                  }
                  setMenuOpen(false);
                  onLeaveRoom();
                }}
              >
                {confirmLeave ? 'Confirm Leave' : 'Leave Room'}
              </button>
            </div>

            {isHost && (
              <button
                type="button"
                className="w-full mt-2.5 py-2 text-sm font-extrabold uppercase tracking-wider"
                style={{ color: 'var(--ink2)' }}
                onClick={() => {
                  setMenuOpen(false);
                  onSend({ type: 'lobby:backToLobby' });
                }}
              >
                Return Room to Lobby
              </button>
            )}
          </div>
        </div>
      )}
    </>
  );
};
