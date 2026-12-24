import React from 'react';
import { PlayingCard } from './PlayingCard';
import { TrophyIcon } from './TrophyRow';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

const CHALLENGE_CARDS = [
  { card: { id: -2, t: 'atk' as const, r: 10 }, label: 'Attack', colorClass: 'guide-c-atk' },
  { card: { id: -3, t: 'def' as const, r: 9 }, label: 'Defense', colorClass: 'guide-c-def' },
  { card: { id: -4, t: 'mid' as const, r: 11 }, label: 'Midfielder', splitMid: true },
  { card: { id: -5, t: 'en' as const, r: 1 }, label: 'Energy', colorClass: 'guide-c-en' },
];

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
        </div>

        <div className="guide-grid flex flex-col gap-3.5 text-sm font-semibold">
          <section>
            <div className="sheet-label" style={{ marginTop: 4 }}>
              1. Collect 3 Trophies &amp; Score
            </div>
            <p className="guide-copy m-0 leading-snug">
              Win <strong>3 Challenges</strong> to collect 3 trophies, then move onto the opponent&apos;s{' '}
              <strong className="guide-c-yel">yellow goal tile</strong> at the far end of the board to win.
            </p>
            <div className="guide-trophies" aria-hidden="true">
              <TrophyIcon earned size={24} />
              <TrophyIcon earned size={24} />
              <TrophyIcon earned size={24} />
            </div>
          </section>

          <section>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              2. Flip or Play a Run Card
            </div>
            <div className="flex items-start gap-3 mt-1">
              <div className="shrink-0">
                <PlayingCard card={{ id: -1, t: 'run', r: 0 }} size="sm" />
              </div>
              <p className="guide-copy m-0 leading-snug">
                <strong>Flip coin: RUN</strong> moves 1 tile · <strong>CARD</strong> draws 1 card and you discard 1.
                Play a green <strong>Run</strong> card from your hand between moves to move 1–2 tiles and refill your
                hand to 5.
              </p>
            </div>
          </section>

          <section>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              3. Challenges
            </div>
            <div className="guide-cards-row">
              {CHALLENGE_CARDS.map(({ card, label, colorClass, splitMid }) => (
                <div key={card.id} className="guide-card-slot">
                  <PlayingCard card={card} size="sm" />
                  {splitMid ? (
                    <span className="guide-card-label">
                      <span className="guide-c-atk">Mid</span>
                      <span className="guide-c-def">fielder</span>
                    </span>
                  ) : (
                    <span className={`guide-card-label ${colorClass}`}>{label}</span>
                  )}
                </div>
              ))}
            </div>
            <p className="guide-copy m-0 leading-snug">
              Move onto an opponent to start a Challenge. The mover plays{' '}
              <strong className="guide-c-atk">Attack</strong> and the target plays{' '}
              <strong className="guide-c-def">Defense</strong> (or a{' '}
              <strong className="guide-c-atk">Mid</strong>
              <strong className="guide-c-def">fielder</strong> for either role), plus an optional{' '}
              <strong>Energy</strong> card.{' '}
              <strong>Aces (of any card type) double whatever number card they are played with!</strong> Highest total
              wins a trophy and sends the loser back to one of their own corners.
            </p>
          </section>

          <section>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              4. Special Cards &amp; Teammates
            </div>
            <div className="guide-special-stack">
              <div className="flex items-start gap-3">
                <div className="shrink-0">
                  <PlayingCard card={{ id: -6, t: 'yel', r: 0 }} size="sm" />
                </div>
                <p className="guide-copy m-0 leading-snug">
                  <strong className="guide-c-yel">Yellow</strong> swaps Attacker &amp; Defender roles before lock-in.
                </p>
              </div>
              <div className="flex items-start gap-3">
                <div className="shrink-0">
                  <PlayingCard card={{ id: -7, t: 'red', r: 0 }} size="sm" />
                </div>
                <p className="guide-copy m-0 leading-snug">
                  <strong className="guide-c-atk">Red (Kamikaze)</strong> discards both hands and resets both players to
                  their own corners with no trophy.
                </p>
              </div>
            </div>
            <div className="guide-subhead">Optional · Team Modes</div>
            <p className="guide-copy m-0 leading-snug">
              Teammates share cards by request. Flag up to two card types you need; a teammate can send you one,
              and you send any other card back.
            </p>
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
