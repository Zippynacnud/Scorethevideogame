import React from 'react';
import { PlayingCard } from './PlayingCard';
import { TrophyIcon } from './TrophyRow';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ open, onClose }) => {
  if (!open) return null;

  return (
    <div
      className="sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="box sheet-wide guide-box">
        <div className="flex items-center justify-between mb-2">
          <h2>How to Play</h2>
          <span className="flex items-center gap-1" aria-hidden="true">
            <TrophyIcon earned size={18} />
            <TrophyIcon earned size={18} />
            <TrophyIcon earned size={18} />
          </span>
        </div>

        <div className="guide-grid flex flex-col gap-3.5 text-sm font-bold" style={{ color: 'var(--ink)' }}>
          <section>
            <div className="sheet-label" style={{ marginTop: 4 }}>
              1. Collect 3 Trophies &amp; Score
            </div>
            <p className="m-0 leading-snug" style={{ color: 'var(--ink2)' }}>
              Win <strong>3 Challenges</strong> to collect 3 trophies, then move onto the opponent&apos;s{' '}
              <span style={{ color: '#d8a500' }}>yellow goal tile</span> at the far end of the board to win.
            </p>
          </section>

          <section>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              2. Flip or Play a Run Card
            </div>
            <div className="flex items-center gap-3 mt-1">
              <PlayingCard card={{ id: -1, t: 'run', r: 0 }} size="sm" />
              <p className="m-0 leading-snug" style={{ color: 'var(--ink2)' }}>
                <strong>Flip coin:</strong> <strong>RUN</strong> moves 1 hex · <strong>CARD</strong> draws 1 card and
                you discard 1. Tap a green <strong>Run card</strong> in your hand between moves to move 1–2 hexes and
                refill your hand to 5.
              </p>
            </div>
          </section>

          <section>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              3. Challenges
            </div>
            <div className="flex items-center gap-1.5 my-1.5">
              <PlayingCard card={{ id: -2, t: 'atk', r: 10 }} size="sm" />
              <PlayingCard card={{ id: -3, t: 'def', r: 9 }} size="sm" />
              <PlayingCard card={{ id: -4, t: 'mid', r: 12 }} size="sm" />
              <PlayingCard card={{ id: -5, t: 'en', r: 1 }} size="sm" />
            </div>
            <p className="m-0 leading-snug" style={{ color: 'var(--ink2)' }}>
              Move onto an opponent to start a Challenge. The mover plays <strong>Attack</strong> and the target plays{' '}
              <strong>Defense</strong> (or a <strong>Midfielder</strong> for either role), plus an optional{' '}
              <strong>Energy</strong> card. <strong>Ace Energy (A)</strong> doubles your card&apos;s value! Highest
              total wins a trophy and sends the loser back to a corner.
            </p>
          </section>

          <section>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              4. Special Cards &amp; Teammates
            </div>
            <div className="flex items-center gap-3 mt-1">
              <div className="flex gap-1.5 shrink-0">
                <PlayingCard card={{ id: -6, t: 'yel', r: 0 }} size="sm" />
                <PlayingCard card={{ id: -7, t: 'red', r: 0 }} size="sm" />
              </div>
              <p className="m-0 leading-snug" style={{ color: 'var(--ink2)' }}>
                <strong>Yellow</strong> swaps Attacker &amp; Defender roles before lock-in.{' '}
                <strong>Red (Kamikaze)</strong> discards both hands and resets both players to corners with no trophy. In
                team modes, tap <strong>⇄</strong> between moves to swap cards with your teammate.
              </p>
            </div>
          </section>
        </div>

        <div className="row-btns guide-actions" style={{ marginTop: 18 }}>
          <button type="button" className="flip" onClick={onClose}>
            Got it
          </button>
        </div>
      </div>
    </div>
  );
};
