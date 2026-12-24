import { CardIcon, TeamBar } from './TeamBar';
import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import { canPlayRole } from '../game/cards';
import { rollFactor } from '../game/modifiers';
import { SubsPanel } from './SubsPanel';
import type { ClientMessage, MatchPublicState, PlayerPrivateState } from '../game/mpTypes';
import { fx } from '../game/sound';
import type { Card, DockView, Team, ThemeMode } from '../game/types';
import { DockPanel } from './DockPanel';
import { GameHeader, type TurnInfo } from './GameHeader';
import { HexBoard } from './HexBoard';
import { PlayingCard } from './PlayingCard';
import { RoomMenuSheet } from './RoomMenuSheet';
import { TrophyRow } from './TrophyRow';

interface ChipFlash {
  color: string;
  label?: string;
}

interface GameScreenProps {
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

/** The in-match screen, shared by single-player (local engine) and online rooms (server engine). */
export const GameScreen: React.FC<GameScreenProps> = ({
  match,
  self,
  rollMs: baseRollMs,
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
  const rollMs = Math.max(1, Math.round(baseRollMs * rollFactor(match.mods)));
  const [menuOpen, setMenuOpen] = useState(false);
  const [selIds, setSelIds] = useState<number[]>([]);
  const handContainerRef = useRef<HTMLDivElement | null>(null);
  const prevCardRects = useRef<Map<number, { rect: DOMRect; clone: HTMLElement }>>(new Map());
  /** Card ids already on screen. Updated after each commit, so "not in here" means "just arrived". */
  const knownHandIds = useRef<Set<number>>(new Set());
  const lastSpinKey = useRef<number>(0);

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
    knownHandIds.current = currentIds;
  }, [self.hand]);

  const myTeam = self.myTeam;
  const oppTeam: Team = myTeam === 'B' ? 'T' : 'B';
  const teammateIds = match.order.filter((id) => id !== self.myId && match.players[id]?.team === myTeam);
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
  }, [match.over, self.dock, self.pickMode, self.hand, selIds, isHost, solo, onSend]);

  const canTapRunCard = useCallback(
    (c: Card): boolean => !self.pickMode && self.idle && !self.tilePromptId && !match.over && c.t === 'run',
    [self.pickMode, self.idle, self.tilePromptId, match.over]
  );

  const canPickCard = (c: Card): boolean => {
    const pm = self.pickMode;
    if (!pm) return false;
    if (pm.kind === 'discard' || pm.kind === 'tradeOffer' || pm.kind === 'tradeRespond') return true;
    if (pm.kind === 'challengePick' && pm.role) {
      return canPlayRole(c, pm.role) || (c.t === 'en' && !pm.noEnergy);
    }
    return false;
  };

  const handleCardClick = useCallback((c: Card) => {
    const subs = self.subs;
    if (subs) {
      const next = subs.myOffer.includes(c.id) ? subs.myOffer.filter((id) => id !== c.id) : [...subs.myOffer, c.id];
      onSend({ type: 'game:subsOffer', cardIds: next });
      return;
    }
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
  }, [self.pickMode, self.subs, self.hand, canTapRunCard, onSend]);

  const [sendId, setSendId] = useState<number | null>(null);
  // Lower the picked card once it can't be sent: the request went away, the card left the hand,
  // a card prompt took over, or this player now owes or is owed a card.
  const canStillSend =
    !self.pickMode &&
    !self.team.owe &&
    !self.team.waitingOn &&
    self.hand.some((c) => c.id === sendId && Object.values(self.team.mates).some((types) => types.includes(c.t)));
  if (sendId !== null && !canStillSend) setSendId(null);

  const renderPlayerStrip = (team: Team, slotClass: string) => {
    const ids = match.order.filter((id) => match.players[id]?.team === team);
    return (
      <div className={`side-strip ${slotClass}${ids.length > 2 ? ' three' : ''}`}>
        {ids.map((id) => {
          const p = match.players[id];
          const fl = chipFlash[id];
          const isMe = id === self.myId;
          const displayName = isMe && (p.n === 'Player' || !p.n) ? 'You' : p.n;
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
              <TrophyRow count={trophyCount} />
              {teammateIds.includes(id) && (self.team.mates[id]?.length ?? 0) > 0 && (
                <em className="need">! {self.team.mates[id].map((t) => <CardIcon key={t} type={t} />)}</em>
              )}
            </span>
          );
        })}
      </div>
    );
  };

  const currentTurnMeta = match.players[match.turnPlayerId];
  const turn: TurnInfo | null =
    !match.live && currentTurnMeta
      ? {
          label: currentTurnMeta.id === self.myId ? 'Your turn' : `${currentTurnMeta.n}’s turn`,
          mine: currentTurnMeta.team === myTeam,
        }
      : null;

  // Staggered entrance for freshly drawn cards: a pure function of the hand and what was already shown.
  const enterDelays = useMemo(() => {
    const delays = new Map<number, number>();
    let i = 0;
    for (const c of self.hand) if (!knownHandIds.current.has(c.id)) delays.set(c.id, i++ * 60);
    return delays;
  }, [self.hand]);

  const openMenu = useCallback(() => (solo ? onOpenSettings?.() : setMenuOpen(true)), [solo, onOpenSettings]);
  const handleTileClick = useCallback(
    (tileKey: string) => {
      if (self.tilePromptId) onSend({ type: 'game:tilePick', promptId: self.tilePromptId, tileKey });
    },
    [self.tilePromptId, onSend]
  );

  return (
    <>
      <div className="app-shell game-shell">
        <GameHeader solo={solo} code={match.code} turn={turn} onOpenGuide={onOpenGuide} onOpenMenu={openMenu} />

        {renderPlayerStrip(oppTeam, 'strip-opp')}

        <HexBoard
          order={match.order}
          players={match.players}
          pos={match.pos}
          trophies={match.trophies}
          legalMoves={self.legalMoves}
          myTeam={myTeam}
          portals={match.mods.portals}
          onTileClick={handleTileClick}
        />

        {self.subs && <SubsPanel subs={self.subs} paused={paused} onSend={onSend} />}

        {renderPlayerStrip(myTeam, 'strip-me')}

        {teammateIds.length > 0 && (
          <TeamBar
            team={self.team}
            names={Object.fromEntries(teammateIds.map((id, i) => [id, `${match.players[id].n}`]))}
            card={self.hand.find((c) => c.id === sendId) || null}
            onSend={onSend}
            onDone={() => setSendId(null)}
          />
        )}

        <DockPanel view={dockView} rollMs={rollMs} paused={paused} />

        <div
          className="hand-row"
          ref={handContainerRef}
          style={{ ['--hand-n' as string]: Math.max(5, self.hand.length) } as React.CSSProperties}
        >
          {self.hand.map((c) => {
            const runReady = canTapRunCard(c);
            const asked = Object.values(self.team.mates).some((types) => types.includes(c.t));
            const owing = Boolean(self.team.owe && !self.pickMode && self.team.owe.gotCardId !== c.id);
            const pickable = canPickCard(c) || runReady || Boolean(self.subs) || owing || (asked && !self.pickMode);
            return (
              <PlayingCard
                key={c.id}
                card={c}
                pickable={pickable}
                runReady={runReady}
                selected={c.id === sendId || selIds.includes(c.id) || Boolean(self.subs?.myOffer.includes(c.id))}
                wanted={asked || Boolean(self.subs?.mateWant.includes(c.id))}
                dimmed={Boolean(self.pickMode && !canPickCard(c))}
                enterDelayMs={enterDelays.get(c.id)}
                onClick={
                  !pickable
                    ? undefined
                    : owing
                      ? () => onSend({ type: 'game:sendBack', cardId: c.id })
                      : asked && !self.pickMode
                        ? // First tap picks it to send; a second tap on a Run card still plays it.
                          (...a: Parameters<typeof handleCardClick>) => {
                            if (sendId === c.id && runReady) {
                              setSendId(null);
                              handleCardClick(...a);
                            } else setSendId(sendId === c.id ? null : c.id);
                          }
                        : handleCardClick
                }
              />
            );
          })}
        </div>
      </div>

      {menuOpen && (
        <RoomMenuSheet
          code={match.code}
          theme={theme}
          soundOn={soundOn}
          hapticOn={hapticOn}
          isHost={isHost}
          onToggleTheme={onToggleTheme}
          onToggleSound={onToggleSound}
          onToggleHaptic={onToggleHaptic}
          onResume={() => setMenuOpen(false)}
          onLeave={() => {
            setMenuOpen(false);
            onLeaveRoom();
          }}
          onReturnToLobby={() => {
            setMenuOpen(false);
            onSend({ type: 'lobby:backToLobby' });
          }}
        />
      )}
    </>
  );
};
