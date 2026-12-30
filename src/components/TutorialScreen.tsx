import React, { useCallback, useEffect, useLayoutEffect, useMemo, useRef, useState } from 'react';
import {
  ArrowLeft,
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  Moon,
  Sparkles,
  Sun,
  Volume2,
  VolumeX,
} from 'lucide-react';
import { fx } from '../game/sound';
import type { Card, DockView, ThemeMode } from '../game/types';
import {
  GUIDED_TUTORIAL_STEPS,
  TUTORIAL_OVERVIEWS,
  buildPassTargets,
  tutorialOrder,
  tutorialPlayers,
  type TutorialMode,
  type TutorialTarget,
  type TutorialTransition,
} from '../lib/tutorialData';
import { REDUCED_MOTION, ROLL_MS } from '../lib/ui';
import { DockPanel } from './DockPanel';
import { HexBoard } from './HexBoard';
import { PlayingCard } from './PlayingCard';
import { TrophyIcon, TrophyRow } from './TrophyRow';

interface TutorialScreenProps {
  theme: ThemeMode;
  soundOn: boolean;
  onToggleTheme: () => void;
  onToggleSound: () => void;
  onPlaySolo: () => void;
  onExit: () => void;
}

interface TargetRect {
  x: number;
  y: number;
  w: number;
  h: number;
  tipBelow: boolean;
  isCircle: boolean;
}

const CONFETTI_PIECES = Array.from({ length: 24 }, (_, i) => ({
  id: i,
  left: `${(i * 4.2 + (i % 3) * 1.4).toFixed(1)}%`,
  dx: `${((i % 2 === 0 ? 1 : -1) * (16 + (i * 11) % 38))}px`,
  delay: `${(i % 5) * 0.05}s`,
  dur: `${1.25 + (i % 4) * 0.16}s`,
  color: ['#ff3131', '#fd9150', '#fddc5c', '#5ec164', '#38b6ff', '#8e5cf0'][i % 6],
}));

const SoccerBallBadge: React.FC<{ size?: number }> = ({ size = 30 }) => (
  <svg width={size} height={size} viewBox="-17 -17 34 34" aria-hidden="true">
    <circle r="14" fill="#fff" stroke="#1b1d26" strokeWidth="3" />
    <path d="M0-6 5.7-1.9 3.5 4.9H-3.5L-5.7-1.9Z" fill="#1b1d26" />
    <path
      d="M0-6V-13M5.7-1.9 12.4-4M3.5 4.9 7.6 10.5M-3.5 4.9-7.6 10.5M-5.7-1.9-12.4-4"
      stroke="#1b1d26"
      strokeWidth="2"
    />
  </svg>
);

function findTargetElement(root: HTMLElement, target: TutorialTarget): HTMLElement | Element | null {
  if (target.kind === 'dock-btn') return root.querySelector(`[data-dock-btn="${target.value}"]`);
  if (target.kind === 'continue') return root.querySelector('[data-tut-continue="1"]');
  if (target.kind === 'tile') return root.querySelector(`[data-tile-key="${target.tileKey}"]`);
  if (target.kind === 'pass') return root.querySelector(`[data-pass-id="${target.playerId}"]`);
  if (target.cardId === 'any') return root.querySelector('.tut-hand-grid');
  return root.querySelector(`.tut-hand-grid [data-card-id="${target.cardId}"]`);
}

export const TutorialScreen: React.FC<TutorialScreenProps> = ({
  theme,
  soundOn,
  onToggleTheme,
  onToggleSound,
  onPlaySolo,
  onExit,
}) => {
  const [mode, setMode] = useState<TutorialMode | null>(null);
  const [showOverview, setShowOverview] = useState(false);
  const [stepIdx, setStepIdx] = useState(0);
  const [pendingBeats, setPendingBeats] = useState<TutorialTransition[] | null>(null);
  const [beatIdx, setBeatIdx] = useState(0);
  const [spinSeq, setSpinSeq] = useState(1);
  const [completed, setCompleted] = useState(false);
  const [nudgeSeq, setNudgeSeq] = useState(0);
  const [targetRect, setTargetRect] = useState<TargetRect | null>(null);

  const shellRef = useRef<HTMLDivElement | null>(null);
  const coinTimerRef = useRef<number | null>(null);

  const clearCoinTimer = useCallback(() => {
    if (coinTimerRef.current !== null) {
      window.clearTimeout(coinTimerRef.current);
      coinTimerRef.current = null;
    }
  }, []);

  useEffect(() => clearCoinTimer, [clearCoinTimer]);

  const steps = mode ? GUIDED_TUTORIAL_STEPS[mode] : [];
  const step = mode ? steps[stepIdx] ?? steps[0] : null;
  const activeBeat = pendingBeats ? pendingBeats[beatIdx] ?? null : null;
  const isCoinSpinning = activeBeat?.scene.dock.kind === 'coin';
  const isPausedBeat = activeBeat !== null && !isCoinSpinning;
  const activeScene = activeBeat?.scene ?? step?.scene ?? null;

  const isLastStep = Boolean(mode) && stepIdx >= steps.length - 1;
  const isLastBeat = !pendingBeats || beatIdx >= pendingBeats.length - 1;

  const effectiveTarget: TutorialTarget | null = useMemo(() => {
    if (!step || isCoinSpinning) return null;
    if (isPausedBeat) {
      return { kind: 'continue', label: isLastStep && isLastBeat ? 'Finish' : 'Next' };
    }
    return step.target;
  }, [step, isCoinSpinning, isPausedBeat, isLastStep, isLastBeat]);

  const players = useMemo(() => (mode ? tutorialPlayers(mode) : {}), [mode]);
  const order = useMemo(() => (mode ? tutorialOrder(mode) : []), [mode]);

  const passTargets = useMemo(
    () => (activeScene && !activeBeat ? buildPassTargets(activeScene, players) : []),
    [activeScene, activeBeat, players],
  );

  // Measure the live target rect inside .tut-shell for the floating highlight ring + bouncing pointer tip.
  const measureTarget = useCallback(() => {
    const root = shellRef.current;
    if (!root || !effectiveTarget || showOverview || completed) {
      setTargetRect(null);
      return;
    }
    const el = findTargetElement(root, effectiveTarget);
    if (!el) {
      setTargetRect(null);
      return;
    }
    const rootBox = root.getBoundingClientRect();
    const r = el.getBoundingClientRect();
    if (r.width === 0 && r.height === 0) {
      setTargetRect(null);
      return;
    }
    const pad =
      effectiveTarget.kind === 'tile'
        ? 3
        : effectiveTarget.kind === 'pass' || effectiveTarget.kind === 'continue'
          ? 4
          : 6;
    const x = r.left - rootBox.left - pad;
    const y = r.top - rootBox.top - pad;
    const w = r.width + pad * 2;
    const h = r.height + pad * 2;
    const tipBelow = y < 60;
    setTargetRect({
      x,
      y,
      w,
      h,
      tipBelow,
      isCircle:
        effectiveTarget.kind === 'tile' ||
        effectiveTarget.kind === 'pass' ||
        effectiveTarget.kind === 'dock-btn' ||
        effectiveTarget.kind === 'continue',
    });
  }, [effectiveTarget, showOverview, completed]);

  useLayoutEffect(() => {
    measureTarget();
    const raf = window.requestAnimationFrame(measureTarget);
    const t = window.setTimeout(measureTarget, 120);
    window.addEventListener('resize', measureTarget);
    return () => {
      window.cancelAnimationFrame(raf);
      window.clearTimeout(t);
      window.removeEventListener('resize', measureTarget);
    };
  }, [measureTarget, mode, showOverview, stepIdx, beatIdx, isPausedBeat]);

  const finishCurrentStep = useCallback(() => {
    clearCoinTimer();
    setPendingBeats(null);
    setBeatIdx(0);
    if (!mode) return;
    const total = GUIDED_TUTORIAL_STEPS[mode].length;
    if (stepIdx >= total - 1) {
      setCompleted(true);
    } else {
      setStepIdx((i) => i + 1);
    }
  }, [mode, stepIdx, clearCoinTimer]);

  // Only pure coin-flip animations auto-advance; every text/result beat waits for the player to click Next.
  useEffect(() => {
    clearCoinTimer();
    if (!activeBeat || activeBeat.scene.dock.kind !== 'coin' || !pendingBeats) return;
    const ms = REDUCED_MOTION ? Math.min(activeBeat.durationMs, 450) : activeBeat.durationMs;
    coinTimerRef.current = window.setTimeout(() => {
      coinTimerRef.current = null;
      if (beatIdx + 1 < pendingBeats.length) {
        setBeatIdx((i) => i + 1);
      } else {
        finishCurrentStep();
      }
    }, ms);
    return clearCoinTimer;
  }, [activeBeat, pendingBeats, beatIdx, clearCoinTimer, finishCurrentStep]);

  const openMode = (next: TutorialMode) => {
    clearCoinTimer();
    setMode(next);
    setShowOverview(true);
    setStepIdx(0);
    setPendingBeats(null);
    setBeatIdx(0);
    setCompleted(false);
    setSpinSeq((s) => s + 1);
  };

  const jumpStep = useCallback(
    (nextIdx: number) => {
      if (!mode) return;
      const total = GUIDED_TUTORIAL_STEPS[mode].length;
      const clamped = Math.max(0, Math.min(total - 1, nextIdx));
      clearCoinTimer();
      setCompleted(false);
      setPendingBeats(null);
      setBeatIdx(0);
      setStepIdx(clamped);
      setSpinSeq((s) => s + 1);
    },
    [mode, clearCoinTimer],
  );

  const advanceBeat = useCallback(() => {
    if (!pendingBeats) {
      finishCurrentStep();
      return;
    }
    if (beatIdx + 1 < pendingBeats.length) {
      setSpinSeq((s) => s + 1);
      setBeatIdx((i) => i + 1);
    } else {
      finishCurrentStep();
    }
  }, [pendingBeats, beatIdx, finishCurrentStep]);

  const advance = useCallback(
    (pickedCardId?: number) => {
      if (!mode || !step || showOverview || isCoinSpinning || completed) return;
      if (isPausedBeat) {
        advanceBeat();
        return;
      }
      const beats = step.onTap?.(pickedCardId) ?? [];
      if (beats.length === 0) {
        finishCurrentStep();
        return;
      }
      clearCoinTimer();
      setSpinSeq((s) => s + 1);
      setPendingBeats(beats);
      setBeatIdx(0);
    },
    [mode, step, showOverview, isCoinSpinning, isPausedBeat, completed, advanceBeat, finishCurrentStep, clearCoinTimer],
  );

  const triggerNudge = () => {
    if (isCoinSpinning || completed || showOverview) return;
    setNudgeSeq((n) => n + 1);
  };

  const handleDockPick = useCallback(
    (val: string) => {
      if (!step || isCoinSpinning || isPausedBeat) return;
      if (step.target.kind === 'dock-btn' && step.target.value === val) {
        advance();
      } else {
        triggerNudge();
      }
    },
    [step, isCoinSpinning, isPausedBeat, advance],
  );

  const handleTileClick = useCallback(
    (tileKey: string) => {
      if (!step || isCoinSpinning || isPausedBeat) return;
      if (step.target.kind === 'tile' && step.target.tileKey === tileKey) {
        advance();
      } else {
        triggerNudge();
      }
    },
    [step, isCoinSpinning, isPausedBeat, advance],
  );

  const handlePass = useCallback(
    (toId: string) => {
      if (!step || isCoinSpinning || isPausedBeat) return;
      if (step.target.kind === 'pass' && step.target.playerId === toId) {
        advance();
      } else {
        triggerNudge();
      }
    },
    [step, isCoinSpinning, isPausedBeat, advance],
  );

  const handleCardClick = useCallback(
    (card: Card) => {
      if (!step || isCoinSpinning || isPausedBeat) return;
      if (
        step.target.kind === 'card' &&
        (step.target.cardId === 'any' || step.target.cardId === card.id)
      ) {
        advance(card.id);
      } else {
        triggerNudge();
      }
    },
    [step, isCoinSpinning, isPausedBeat, advance],
  );

  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === 'Escape') {
        e.preventDefault();
        clearCoinTimer();
        if (completed) {
          setCompleted(false);
          setMode(null);
        } else if (showOverview) {
          setShowOverview(false);
          setMode(null);
        } else if (mode) {
          setPendingBeats(null);
          setBeatIdx(0);
          setMode(null);
        } else {
          onExit();
        }
      } else if (mode && showOverview && (e.key === 'Enter' || e.key === ' ')) {
        e.preventDefault();
        fx.tap();
        setShowOverview(false);
      } else if (
        mode &&
        !showOverview &&
        !completed &&
        !isCoinSpinning &&
        effectiveTarget?.kind === 'continue' &&
        (e.key === 'Enter' || e.key === ' ')
      ) {
        e.preventDefault();
        fx.tap();
        advance();
      } else if (mode && !showOverview && !completed && e.key === 'ArrowRight') {
        e.preventDefault();
        fx.tap();
        if (isPausedBeat) {
          advanceBeat();
        } else {
          jumpStep(stepIdx + 1);
        }
      } else if (mode && !showOverview && !completed && e.key === 'ArrowLeft') {
        e.preventDefault();
        fx.tap();
        if (isPausedBeat) {
          setPendingBeats(null);
          setBeatIdx(0);
        } else {
          jumpStep(stepIdx - 1);
        }
      }
    };
    window.addEventListener('keydown', onKeyDown);
    return () => window.removeEventListener('keydown', onKeyDown);
  }, [
    mode,
    showOverview,
    completed,
    isCoinSpinning,
    isPausedBeat,
    effectiveTarget,
    stepIdx,
    jumpStep,
    advance,
    advanceBeat,
    onExit,
    clearCoinTimer,
  ]);

  // Screen 1: Mode picker
  if (!mode) {
    return (
      <div className="app-shell menu-shell justify-center py-4">
        <div
          className="sheet sheet-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) onExit();
          }}
        >
          <div className="box sheet-wide guide-box" role="dialog" aria-label="Choose Tutorial">
            <div className="guide-swap-in">
              <h2>Tutorial</h2>
              <p className="note" style={{ marginTop: 2 }}>
                Start with the big picture, then play step by step.
              </p>

              <div className="tut-picker-grid">
                <button type="button" className="guide-mode-card" onClick={() => openMode('classic')}>
                  <span className="guide-mode-icons" aria-hidden="true">
                    <TrophyIcon earned size={24} />
                    <TrophyIcon earned size={24} />
                    <TrophyIcon earned size={24} />
                  </span>
                  <span className="guide-mode-title">Classic 1v1</span>
                  <span className="guide-mode-sub">Part 1 · Core rules &amp; cards</span>
                </button>

                <button type="button" className="guide-mode-card special" onClick={() => openMode('special')}>
                  <span className="guide-mode-icons" aria-hidden="true">
                    <Sparkles size={26} />
                  </span>
                  <span className="guide-mode-title">Special cards</span>
                  <span className="guide-mode-sub">Part 2 · Ace, Yellow, Mid &amp; Red</span>
                </button>

                <button type="button" className="guide-mode-card soccer" onClick={() => openMode('soccer')}>
                  <span className="guide-mode-icons" aria-hidden="true">
                    <SoccerBallBadge size={28} />
                  </span>
                  <span className="guide-mode-title">Soccer 2v2</span>
                  <span className="guide-mode-sub">Passing, stealing &amp; goals</span>
                </button>
              </div>

              <div className="row-btns guide-actions" style={{ marginTop: 16 }}>
                <button type="button" className="flip alt" onClick={onExit}>
                  Cancel
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  // Screen 2: Big-picture overview before step 1
  if (showOverview) {
    const overview = TUTORIAL_OVERVIEWS[mode];
    return (
      <div className="app-shell menu-shell justify-center py-4">
        <div
          className="sheet sheet-center"
          onClick={(e) => {
            if (e.target === e.currentTarget) {
              setShowOverview(false);
              setMode(null);
            }
          }}
        >
          <div className="box sheet-wide guide-box tut-overview-box" role="dialog" aria-label={overview.title}>
            <div className="guide-swap-in">
              <div className="flex items-center justify-center gap-2 mb-1" aria-hidden="true">
                {mode === 'soccer' ? (
                  <SoccerBallBadge size={30} />
                ) : mode === 'special' ? (
                  <Sparkles size={28} />
                ) : (
                  <>
                    <TrophyIcon earned size={24} />
                    <TrophyIcon earned size={26} />
                    <TrophyIcon earned size={24} />
                  </>
                )}
              </div>
              <h2>{overview.title}</h2>
              <p className="note" style={{ marginTop: 2 }}>
                The whole game at a glance:
              </p>

              <div className="tut-overview-list">
                {overview.items.map((item) => (
                  <div key={item.label} className="tut-overview-row">
                    <strong>{item.label}</strong>
                    <span>{item.text}</span>
                  </div>
                ))}
              </div>

              <div className="flex flex-col gap-2 w-full mt-4">
                <button
                  type="button"
                  className="flip w-full"
                  onClick={() => {
                    fx.tap();
                    setShowOverview(false);
                  }}
                >
                  {overview.startLabel}
                </button>
                <button
                  type="button"
                  className="flip alt w-full"
                  onClick={() => {
                    setShowOverview(false);
                    setMode(null);
                  }}
                >
                  Back
                </button>
              </div>
            </div>
          </div>
        </div>
      </div>
    );
  }

  if (!step || !activeScene) return null;

  const isSoccer = mode === 'soccer';
  const dockView: DockView =
    activeScene.dock.kind === 'coin'
      ? { ...activeScene.dock, spinKey: spinSeq }
      : activeScene.dock.kind === 'message'
        ? { ...activeScene.dock, onPick: handleDockPick }
        : activeScene.dock;

  const topIds = order.filter((id) => players[id]?.team === 'T');
  const bottomIds = order.filter((id) => players[id]?.team === 'B');
  const showFloatingTip =
    effectiveTarget?.kind === 'tile' ||
    effectiveTarget?.kind === 'card' ||
    effectiveTarget?.kind === 'pass';

  const renderPill = (id: string) => {
    const p = players[id];
    if (!p) return null;
    const trophyCount = activeScene.trophies?.[id] ?? 0;
    const isRainbow = !isSoccer && trophyCount >= 3;
    return (
      <div key={id} className={`nm${isRainbow ? ' rainbow' : ''}`}>
        <i style={{ background: p.color }} />
        <span className="nm-text">{p.f}</span>
        {!isSoccer && (
          <TrophyRow count={trophyCount} ariaLabel={`${p.f}: ${trophyCount} of 3 trophies`} />
        )}
      </div>
    );
  };

  return (
    <div ref={shellRef} className="app-shell tut-shell">
      <header className="tut-header">
        <div className="flex items-center gap-1.5 shrink-0 justify-self-start">
          <button
            type="button"
            className="pill"
            aria-label="Back to tutorial menu"
            onClick={() => {
              clearCoinTimer();
              setPendingBeats(null);
              setBeatIdx(0);
              setCompleted(false);
              setShowOverview(false);
              setMode(null);
            }}
          >
            <ArrowLeft size={16} />
          </button>
        </div>

        <div className="tut-nav-wrap">
          <div className="tut-step-nav" aria-label="Tutorial progress">
            <button
              type="button"
              aria-label="Previous step"
              data-no-tap-haptic="1"
              disabled={stepIdx === 0 && !isPausedBeat}
              onClick={() => {
                fx.tap();
                if (isPausedBeat) {
                  setPendingBeats(null);
                  setBeatIdx(0);
                } else {
                  jumpStep(stepIdx - 1);
                }
              }}
            >
              <ChevronLeft size={18} />
            </button>
            <span className="tabular-nums">
              {stepIdx + 1} / {steps.length}
            </span>
            <button
              type="button"
              aria-label="Next step"
              data-no-tap-haptic="1"
              disabled={stepIdx >= steps.length - 1 && (!isPausedBeat || isLastBeat)}
              onClick={() => {
                fx.tap();
                if (isPausedBeat) {
                  advanceBeat();
                } else {
                  jumpStep(stepIdx + 1);
                }
              }}
            >
              <ChevronRight size={18} />
            </button>
          </div>
          {activeScene.section && <span className="tut-section-label">{activeScene.section}</span>}
        </div>

        <div className="flex items-center gap-1.5 shrink-0 justify-self-end">
          <button
            type="button"
            className="pill"
            aria-label={`Switch to ${theme === 'dark' ? 'light' : 'dark'} mode`}
            onClick={onToggleTheme}
          >
            {theme === 'dark' ? <Sun size={15} /> : <Moon size={15} />}
          </button>
          <button
            type="button"
            className="pill"
            aria-label={soundOn ? 'Mute sound' : 'Unmute sound'}
            onClick={onToggleSound}
          >
            {soundOn ? <Volume2 size={15} /> : <VolumeX size={15} />}
          </button>
        </div>
      </header>

      <div className="tut-stage">
        <div className="tut-board-col">
          <div className={`side-strip${topIds.length > 2 ? ' three' : ''}`}>
            {topIds.map(renderPill)}
          </div>

          <div
            className="tut-board-frame"
            onClick={(e) => {
              if (e.target === e.currentTarget) triggerNudge();
            }}
          >
            <HexBoard
              order={order}
              players={players}
              pos={activeScene.pos}
              trophies={activeScene.trophies}
              legalMoves={activeBeat ? [] : activeScene.legalMoves ?? []}
              myTeam="B"
              ball={activeScene.ball}
              passTargets={activeBeat ? [] : passTargets}
              soccerTrophies={activeScene.soccerTrophies}
              onTileClick={handleTileClick}
              onPass={handlePass}
            />

            {activeScene.confetti && !REDUCED_MOTION && (
              <div key={`cf-${stepIdx}-${beatIdx}-${spinSeq}`} className="tutorial-confetti" aria-hidden="true">
                {CONFETTI_PIECES.map((c) => (
                  <i
                    key={c.id}
                    style={
                      {
                        left: c.left,
                        background: c.color,
                        '--dx': c.dx,
                        animationDelay: c.delay,
                        animationDuration: c.dur,
                      } as React.CSSProperties
                    }
                  />
                ))}
              </div>
            )}
          </div>

          <div className={`side-strip${bottomIds.length > 2 ? ' three' : ''}`}>
            {bottomIds.map(renderPill)}
          </div>
        </div>

        <div className="tut-controls-col">
          <div className="tut-tip-bar" aria-live="polite">
            <p className="tut-tip-text">{activeScene.prompt ?? ''}</p>
            {effectiveTarget?.kind === 'continue' && (
              <button
                type="button"
                data-tut-continue="1"
                className="tut-continue-btn"
                onClick={() => {
                  fx.tap();
                  advance();
                }}
              >
                {effectiveTarget.label ?? 'Next'}
              </button>
            )}
          </div>

          <div className="tut-dock-box">
            <DockPanel view={dockView} rollMs={ROLL_MS} />
          </div>

          <div
            className={`tut-hand-tray${activeScene.dimHand ? ' is-dim' : ''}`}
            aria-label="Your hand"
          >
            <div className="tut-hand-grid">
              {activeScene.hand.length > 0 ? (
                activeScene.hand.map((item) => {
                  const isTarget =
                    !activeBeat &&
                    step.target.kind === 'card' &&
                    (step.target.cardId === 'any' || step.target.cardId === item.card.id);
                  return (
                    <div key={item.card.id} className="tut-card-slot">
                      {item.badge && <span className="tutorial-card-tag">{item.badge}</span>}
                      <PlayingCard
                        card={item.card}
                        size="sm"
                        pickable={isTarget}
                        selected={item.selected}
                        runReady={item.runReady}
                        dimmed={item.dimmed}
                        pop={item.pop}
                        onClick={handleCardClick}
                      />
                    </div>
                  );
                })
              ) : (
                <span className="tut-hand-empty">Hand discarded</span>
              )}
            </div>
          </div>
        </div>
      </div>

      {targetRect && effectiveTarget && !completed && (
        <div className="tut-pointer-layer" aria-hidden="true">
          <div
            key={`ring-${stepIdx}-${beatIdx}-${nudgeSeq}`}
            className={`tut-target-ring${targetRect.isCircle ? ' circle' : ''}${nudgeSeq > 0 ? ' nudge' : ''}`}
            style={{
              left: targetRect.x,
              top: targetRect.y,
              width: targetRect.w,
              height: targetRect.h,
            }}
          />
          {showFloatingTip && (
            <div
              key={`tip-${stepIdx}-${beatIdx}`}
              className={`tut-pointer-tip${targetRect.tipBelow ? ' below' : ' above'}`}
              style={{
                left: Math.max(66, Math.min((shellRef.current?.clientWidth ?? 360) - 66, targetRect.x + targetRect.w / 2)),
                top: targetRect.tipBelow ? targetRect.y + targetRect.h + 8 : targetRect.y - 8,
              }}
            >
              {targetRect.tipBelow && <ChevronUp size={14} strokeWidth={3} />}
              <span>{(effectiveTarget as { tip: string }).tip}</span>
              {!targetRect.tipBelow && <ChevronDown size={14} strokeWidth={3} />}
            </div>
          )}
        </div>
      )}

      {completed && (
        <div className="sheet sheet-center" role="dialog" aria-label="Tutorial Complete">
          <div className="box guide-box tut-win-box">
            <div className="guide-swap-in flex flex-col items-center text-center gap-2">
              <div className="flex items-center gap-2" aria-hidden="true">
                {mode === 'soccer' ? (
                  <SoccerBallBadge size={40} />
                ) : mode === 'special' ? (
                  <Sparkles size={34} />
                ) : (
                  <>
                    <TrophyIcon earned size={30} />
                    <TrophyIcon earned size={34} />
                    <TrophyIcon earned size={30} />
                  </>
                )}
              </div>
              <h2 className="m-0">
                {mode === 'soccer'
                  ? 'Soccer Complete!'
                  : mode === 'special'
                    ? 'Special cards Complete!'
                    : 'Part 1 Complete!'}
              </h2>
              <p className="note m-0">
                {mode === 'classic'
                  ? 'Next, try Part 2 to see Aces, Yellow, Midfielder, and Red cards in action.'
                  : 'Customize matches anytime in '}
                {mode !== 'classic' && <strong>Match settings → Modifiers</strong>}
                {mode !== 'classic' && '.'}
              </p>

              <div className="flex flex-col gap-2 w-full mt-2">
                {mode === 'classic' ? (
                  <button type="button" className="flip w-full" onClick={() => openMode('special')}>
                    Part 2: Special cards
                  </button>
                ) : (
                  <button type="button" className="flip w-full" onClick={onPlaySolo}>
                    Play Solo
                  </button>
                )}

                <div className="row-btns">
                  <button
                    type="button"
                    className="flip alt"
                    onClick={() => openMode(mode === 'soccer' ? 'classic' : 'soccer')}
                  >
                    {mode === 'soccer' ? 'Try Classic' : 'Try Soccer'}
                  </button>
                  <button
                    type="button"
                    className="flip alt"
                    onClick={() => openMode(mode)}
                  >
                    Replay
                  </button>
                </div>

                {mode === 'classic' && (
                  <button type="button" className="flip alt w-full" onClick={onPlaySolo}>
                    Play Solo
                  </button>
                )}

                <button
                  type="button"
                  className="w-full py-2 text-sm font-extrabold uppercase tracking-wider"
                  style={{ color: 'var(--ink2)' }}
                  onClick={onExit}
                >
                  Back to Main Menu
                </button>
              </div>
            </div>
          </div>
        </div>
      )}
    </div>
  );
};
