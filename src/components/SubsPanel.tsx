import React, { useEffect, useRef, useState } from 'react';
import type { ClientMessage, SubsView } from '../game/mpTypes';
import type { Card } from '../game/types';
import { PlayingCard } from './PlayingCard';

interface SubsPanelProps {
  subs: SubsView;
  paused?: boolean;
  onSend: (msg: ClientMessage) => void;
}

/** The Subs swap table, laid over the board while the game is frozen. Your own hand stays in the normal hand row. */
export const SubsPanel: React.FC<SubsPanelProps> = ({ subs, paused = false, onSend }) => {
  const [left, setLeft] = useState(subs.leftMs);
  const [peek, setPeek] = useState(false);
  const windowRef = useRef(subs.windowId);

  useEffect(() => {
    if (windowRef.current !== subs.windowId) {
      windowRef.current = subs.windowId;
      setLeft(subs.leftMs);
    } else {
      setLeft((l) => Math.min(l, subs.leftMs));
    }
  }, [subs.windowId, subs.leftMs]);

  useEffect(() => {
    if (paused) return;
    const id = window.setInterval(() => setLeft((l) => Math.max(0, l - 100)), 100);
    return () => window.clearInterval(id);
  }, [paused]);

  const toggleWant = (c: Card) => {
    const next = subs.myWant.includes(c.id) ? subs.myWant.filter((id) => id !== c.id) : [...subs.myWant, c.id];
    onSend({ type: 'game:subsWant', cardIds: next });
  };

  const secs = Math.ceil(left / 1000);
  const pct = subs.totalMs > 0 ? Math.max(0, Math.min(100, (left / subs.totalMs) * 100)) : 0;
  const mismatch = subs.myOffer.length !== subs.mateOffer.length || subs.myOffer.length === 0;

  return (
    <div className={`subs-panel${peek ? ' peek' : ''}`} role="region" aria-label="Subs: swap cards with your teammate">
      <div className="subs-card">
        <div className="subs-head">
          <span>Subs</span>
          <span aria-live="off">{secs}s</span>
        </div>
        <div className="subs-bar" aria-hidden>
          <i style={{ width: `${pct}%` }} />
        </div>

        <div className="subs-label">{subs.mateName}’s hand · tap a card you’d like ★</div>
        <div className="subs-mate">
          {subs.mateHand.map((c) => (
            <PlayingCard
              key={c.id}
              card={c}
              size="sm"
              pickable
              selected={subs.mateOffer.includes(c.id)}
              wanted={subs.myWant.includes(c.id)}
              onClick={toggleWant}
            />
          ))}
        </div>

        <div className="subs-line">
          You offer {subs.myOffer.length} · {subs.mateName} offers {subs.mateOffer.length}
          {subs.mateReady ? ` · ${subs.mateName} is ready` : ''}
        </div>
        <div className="subs-line subs-hint">
          {subs.note
            ? subs.note
            : mismatch
              ? 'Tap your cards below to offer them. Offer the same number to get ready.'
              : subs.ready
                ? 'Waiting for your teammate…'
                : 'Offers match. Press Ready to swap.'}
        </div>

        <button
          type="button"
          className={`flip subs-ready${subs.ready ? ' alt' : ''}`}
          disabled={!subs.ready && !subs.canReady}
          onClick={() => onSend({ type: 'game:subsReady', ready: !subs.ready })}
        >
          {subs.ready ? 'Ready ✓ (tap to undo)' : 'Ready'}
        </button>
      </div>

      <button
        type="button"
        className="pill subs-peek"
        onPointerDown={(e) => {
          e.currentTarget.setPointerCapture?.(e.pointerId);
          setPeek(true);
        }}
        onPointerUp={() => setPeek(false)}
        onPointerCancel={() => setPeek(false)}
        onContextMenu={(e) => e.preventDefault()}
      >
        Hold to peek
      </button>
    </div>
  );
};
