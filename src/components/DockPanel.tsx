import React from 'react';
import { CARD_BACK_SRC, CARD_COIN_SVG, RUN_COIN_SVG } from '../game/assets';
import type { DockView } from '../game/types';
import { PlayingCard } from './PlayingCard';

interface DockPanelProps {
  view: DockView;
  rollMs: number;
  paused?: boolean;
}

const DockPanelImpl: React.FC<DockPanelProps> = ({ view, rollMs, paused = false }) => {
  const msgTimerKey =
    view.kind === 'message' && view.timerMs !== undefined
      ? view.timerKey ?? `${view.big ?? ''}:${view.timerMs}`
      : null;
  const msgTimerMs = view.kind === 'message' ? view.timerMs : undefined;

  const activeKeyRef = React.useRef<string | null>(null);
  const remainingRef = React.useRef<number>(0);
  const [timerDisplay, setTimerDisplay] = React.useState<{ key: string | null; ms: number }>({
    key: null,
    ms: 0,
  });

  React.useEffect(() => {
    if (msgTimerKey === null || msgTimerMs === undefined) {
      activeKeyRef.current = null;
      remainingRef.current = 0;
      return;
    }

    if (activeKeyRef.current !== msgTimerKey) {
      activeKeyRef.current = msgTimerKey;
      remainingRef.current = msgTimerMs;
      setTimerDisplay({ key: msgTimerKey, ms: msgTimerMs });
    } else if (msgTimerMs < remainingRef.current) {
      remainingRef.current = msgTimerMs;
      setTimerDisplay({ key: msgTimerKey, ms: msgTimerMs });
    }

    if (paused) return;

    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      remainingRef.current = Math.max(0, remainingRef.current - dt);
      setTimerDisplay({ key: msgTimerKey, ms: remainingRef.current });
    }, 100);

    return () => window.clearInterval(id);
  }, [msgTimerKey, msgTimerMs, paused]);

  const effectiveMs =
    msgTimerKey !== null && msgTimerMs !== undefined
      ? timerDisplay.key === msgTimerKey
        ? timerDisplay.ms
        : msgTimerMs
      : null;
  const timerSecs = effectiveMs !== null ? Math.max(0, Math.ceil(effectiveMs / 1000)) : null;

  const subMsgDelay = view.kind === 'message' && view.sub ? view.subDelayMs : undefined;
  const subMsgKey =
    view.kind === 'message' && view.sub && subMsgDelay !== undefined
      ? view.subKey ?? view.timerKey ?? `${view.big}:${view.sub}`
      : null;

  const hintKeyRef = React.useRef<string | null>(null);
  const hintElapsedRef = React.useRef<number>(0);
  const [hintShownKey, setHintShownKey] = React.useState<string | null>(null);

  React.useEffect(() => {
    if (subMsgKey === null || subMsgDelay === undefined) {
      hintKeyRef.current = null;
      hintElapsedRef.current = 0;
      setHintShownKey(null);
      return;
    }

    if (hintKeyRef.current !== subMsgKey) {
      hintKeyRef.current = subMsgKey;
      hintElapsedRef.current = 0;
      setHintShownKey(subMsgDelay <= 0 ? subMsgKey : null);
    }

    if (paused || hintElapsedRef.current >= subMsgDelay) return;

    let last = performance.now();
    const id = window.setInterval(() => {
      const now = performance.now();
      const dt = now - last;
      last = now;
      hintElapsedRef.current += dt;
      if (hintElapsedRef.current >= subMsgDelay) {
        setHintShownKey(subMsgKey);
        window.clearInterval(id);
      }
    }, 100);

    return () => window.clearInterval(id);
  }, [subMsgKey, subMsgDelay, paused]);

  const isDelayedSub = subMsgKey !== null && subMsgDelay !== undefined;
  const subVisible = !isDelayedSub || hintShownKey === subMsgKey;

  const toneClass =
    view.kind === 'message'
      ? view.tone || ''
      : view.kind === 'countdown' || view.kind === 'reveal' || view.kind === 'tradeResult'
        ? 'ch'
        : '';

  const renderDockButton = (b: NonNullable<Extract<DockView, { kind: 'message' }>['buttons']>[number]) => {
    const isFlipCoin = !b.alt && b.value === 'f';
    return (
      <button
        key={b.value}
        type="button"
        className={`flip${b.alt ? ' alt' : ''}${isFlipCoin ? ' flip-coin' : ''}`}
        disabled={b.disabled}
        onClick={() => view.kind === 'message' && view.onPick?.(b.value)}
      >
        <span className="flip-main">{b.label}</span>
      </button>
    );
  };

  return (
    <div className={`dock ${toneClass}`}>
      {timerSecs !== null && (
        <span className={`dock-timer${timerSecs <= 3 ? ' urgent' : ''}`} aria-live="off">
          {timerSecs}s
        </span>
      )}
      {view.kind === 'message' && (
        view.cards && view.cards.length > 0 ? (
          <div className="trade-dock dock-copy">
            <div className="trade-dock-cards">
              {view.cards.map((c) => (
                <PlayingCard key={c.id} card={c} size="sm" />
              ))}
            </div>
            <div className="trade-dock-body">
              {view.big && <p className="big">{view.big}</p>}
              {view.sub && (
                <p className={`sub${isDelayedSub ? ` sub-hint${subVisible ? ' show' : ''}` : ''}`}>{view.sub}</p>
              )}
              {view.buttons && view.buttons.length > 0 && (
                <div className="row-btns">{view.buttons.map(renderDockButton)}</div>
              )}
            </div>
          </div>
        ) : (
          <div className={`msg dock-copy${!view.big && !view.sub && view.buttons?.length ? ' dock-fill' : ''}`}>
            {view.big && <p className="big">{view.big}</p>}
            {view.sub && (
              <p className={`sub${isDelayedSub ? ` sub-hint${subVisible ? ' show' : ''}` : ''}`}>{view.sub}</p>
            )}
            {view.buttons && view.buttons.length > 0 && (
              <div className="row-btns">{view.buttons.map(renderDockButton)}</div>
            )}
          </div>
        )
      )}

      {view.kind === 'coin' && (
        <div key={view.spinKey} className="wrap-coin" style={{ '--ms': `${rollMs}ms` } as React.CSSProperties}>
          <div className={`c3d ${view.outcome === 'RUN' ? 'flip-run' : 'flip-card'}`}>
            <div className="face front">
              <span className="idx a">R</span>
              <span className="idx b">R</span>
              <span
                className="w-full flex justify-center"
                dangerouslySetInnerHTML={{ __html: RUN_COIN_SVG('#7ed957', '#fff') }}
              />
            </div>
            <div className="face back">
              <span className="idx a">C</span>
              <span className="idx b">C</span>
              <span
                className="w-full flex justify-center"
                dangerouslySetInnerHTML={{ __html: CARD_COIN_SVG('#ff3131', '#fff') }}
              />
            </div>
          </div>
        </div>
      )}

      {view.kind === 'countdown' && (
        <div className="msg dock-copy">
          <p className="big">{view.count}</p>
          <p className="sub">Cards locked in</p>
          <div className="row-btns" style={{ marginTop: 6 }}>
            <img className="bk" src={CARD_BACK_SRC} alt="" />
            <img className="bk" src={CARD_BACK_SRC} alt="" />
          </div>
        </div>
      )}

      {view.kind === 'reveal' && (
        <div className="msg">
          <p className="sub" style={{ margin: '0 0 4px', color: 'rgba(255,255,255,0.92)' }}>
            {view.title}
          </p>
          <div className="rv">
            <div className="rv-row">
              <b className="rv-name">{view.oppName}</b>
              <div className="cs">
                {view.oppCards.map((c) => (
                  <PlayingCard key={c.id} card={c} size="sm" />
                ))}
              </div>
              <span className="t">{view.oppTotal}</span>
            </div>
            <div className="rv-row rv-me">
              <b className="rv-name">You</b>
              <div className="cs">
                {view.myCards.map((c) => (
                  <PlayingCard key={c.id} card={c} size="sm" />
                ))}
              </div>
              <span className="t">{view.myTotal}</span>
            </div>
          </div>
        </div>
      )}

      {view.kind === 'tradeResult' && (
        <div className="msg">
          <p className="sub" style={{ margin: '0 0 6px', color: 'rgba(255,255,255,0.92)' }}>
            Swapped {view.count} · you received
          </p>
          <div className="rv-trade">
            <div className="cs">
              {view.received.map((c) => (
                <PlayingCard key={c.id} card={c} size="sm" />
              ))}
            </div>
          </div>
        </div>
      )}
    </div>
  );
};

export const DockPanel = React.memo(DockPanelImpl);
