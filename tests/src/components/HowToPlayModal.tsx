import React, { useState } from 'react';
import { ChevronLeft, ChevronRight, Layers, RotateCcw } from 'lucide-react';
import { fx } from '../game/sound';
import { PlayingCard } from './PlayingCard';
import { TrophyIcon } from './TrophyRow';

interface HowToPlayModalProps {
  open: boolean;
  onClose: () => void;
}

type GuideMode = 'classic' | 'soccer';

const CHALLENGE_CARDS = [
  { card: { id: -2, t: 'atk' as const, r: 10 }, label: 'Attack', colorClass: 'guide-c-atk' },
  { card: { id: -3, t: 'def' as const, r: 9 }, label: 'Defense', colorClass: 'guide-c-def' },
  { card: { id: -4, t: 'mid' as const, r: 11 }, label: 'Midfielder', splitMid: true },
  { card: { id: -5, t: 'en' as const, r: 1 }, label: 'Energy', colorClass: 'guide-c-en' },
];

/** Flat outlined soccer ball matching the in-game board art in HexBoard.tsx. */
const SoccerBallIcon: React.FC<{ size?: number }> = ({ size = 28 }) => (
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

/** Compact diagram showing an open straight pass vs. a blocked lane. */
const PassDiagram: React.FC = () => (
  <svg
    className="guide-diagram"
    viewBox="0 0 260 112"
    role="img"
    aria-label="Straight line pass to teammate is open while an opponent blocks the other lane"
  >
    <rect x="2" y="2" width="256" height="108" rx="14" fill="var(--bg)" stroke="var(--line)" strokeWidth="2.5" />
    {/* Open passing line */}
    <line
      x1="56"
      y1="38"
      x2="204"
      y2="38"
      stroke="#5ec164"
      strokeWidth="5"
      strokeLinecap="round"
      strokeDasharray="2 11"
    />
    {/* Blocked passing line */}
    <line x1="56" y1="38" x2="128" y2="78" stroke="#ff3131" strokeWidth="4" strokeLinecap="round" opacity="0.5" />
    <line x1="140" y1="84" x2="194" y2="84" stroke="var(--line)" strokeWidth="3" strokeDasharray="5 6" opacity="0.55" />

    {/* Carrier token + ball */}
    <g transform="translate(52 38)">
      <circle r="17" fill="#fff" stroke="#1b1d26" strokeWidth="2.5" />
      <circle r="11" fill="#38b6ff" />
      <text textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight="800" fill="#fff">
        1
      </text>
      <g transform="translate(14 -14) scale(0.55)">
        <circle r="14" fill="#fff" stroke="#1b1d26" strokeWidth="3" />
        <path d="M0-6 5.7-1.9 3.5 4.9H-3.5L-5.7-1.9Z" fill="#1b1d26" />
        <path
          d="M0-6V-13M5.7-1.9 12.4-4M3.5 4.9 7.6 10.5M-3.5 4.9-7.6 10.5M-5.7-1.9-12.4-4"
          stroke="#1b1d26"
          strokeWidth="2"
        />
      </g>
    </g>

    {/* Open teammate token */}
    <g transform="translate(206 38)">
      <circle r="20" fill="none" stroke="#5ec164" strokeWidth="3" />
      <circle r="16" fill="#fff" stroke="#1b1d26" strokeWidth="2.5" />
      <circle r="10.5" fill="#38b6ff" />
      <text textAnchor="middle" dominantBaseline="central" fontSize="11" fontWeight="800" fill="#fff">
        2
      </text>
    </g>
    <text x="130" y="24" textAnchor="middle" fontSize="10" fontWeight="800" fill="#169841">
      OPEN PASS
    </text>

    {/* Opponent blocker */}
    <g transform="translate(132 82)">
      <circle r="15" fill="#fff" stroke="#1b1d26" strokeWidth="2.5" />
      <circle r="10" fill="#ff3131" />
      <text textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight="800" fill="#fff">
        X
      </text>
    </g>
    {/* Blocked teammate */}
    <g transform="translate(206 82)" opacity="0.55">
      <circle r="14" fill="#fff" stroke="#1b1d26" strokeWidth="2" />
      <circle r="9" fill="#38b6ff" />
      <text textAnchor="middle" dominantBaseline="central" fontSize="10" fontWeight="800" fill="#fff">
        3
      </text>
    </g>
    <text x="72" y="96" textAnchor="middle" fontSize="10" fontWeight="800" fill="#e62424">
      BLOCKED
    </text>
  </svg>
);

const CLASSIC_PAGES = [
  {
    title: '1. Collect 3 Trophies & Score',
    body: (
      <>
        <p className="guide-copy m-0 leading-snug">
          Win <strong>3 Challenges</strong> to collect 3 trophies, then move onto the opponent&apos;s{' '}
          <strong className="guide-c-yel">yellow goal tile</strong> at the far end of the board to win.
        </p>
        <div className="guide-trophies" aria-hidden="true">
          <TrophyIcon earned size={32} />
          <TrophyIcon earned size={32} />
          <TrophyIcon earned size={32} />
        </div>
        <p className="guide-copy m-0 leading-snug text-xs" style={{ marginTop: 6 }}>
          Each player&apos;s 3 trophies appear inside their name pill. Once you hold all 3, your token lights up with a
          rainbow ring—head straight for the yellow goal!
        </p>
      </>
    ),
  },
  {
    title: '2. Flip or Play a Run Card',
    body: (
      <div className="flex items-start gap-3 mt-1">
        <div className="shrink-0">
          <PlayingCard card={{ id: -1, t: 'run', r: 0 }} size="sm" />
        </div>
        <p className="guide-copy m-0 leading-snug">
          <strong>Flip coin: RUN</strong> moves 1 tile · <strong>CARD</strong> draws 1 card and you discard 1. Play a
          green <strong>Run</strong> card from your hand between moves to move 1–2 tiles and refill your hand to 5.
        </p>
      </div>
    ),
  },
  {
    title: '3. Challenges',
    body: (
      <>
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
          <strong>Aces (of any card type) double whatever number card they are played with!</strong> Highest total wins
          a trophy and sends the loser back to one of their own corners.
        </p>
      </>
    ),
  },
  {
    title: '4. Special Cards',
    body: (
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
    ),
  },
];

const SOCCER_PAGES = [
  {
    title: '1. Grab the Ball & Score 3 Goals',
    body: (
      <>
        <div className="guide-banner">Different rules from Classic mode</div>
        <div className="flex items-center gap-3 mt-1">
          <div className="shrink-0 guide-ball-badge">
            <SoccerBallIcon size={40} />
          </div>
          <p className="guide-copy m-0 leading-snug">
            The ball starts in the <strong>center tile</strong>. Move onto a loose ball to pick it up. Only the{' '}
            <strong>ball carrier</strong> can score by reaching the opponent&apos;s{' '}
            <strong className="guide-c-yel">yellow goal tile</strong>.
          </p>
        </div>
        <div className="guide-trophies" aria-hidden="true">
          <TrophyIcon earned size={26} />
          <TrophyIcon earned size={26} />
          <TrophyIcon earned size={26} />
        </div>
        <p className="guide-copy m-0 leading-snug text-xs" style={{ marginTop: 4 }}>
          Trophies belong to your <strong>whole team</strong> (shown in the board corners). First team to{' '}
          <strong>3 goals</strong> wins!
        </p>
      </>
    ),
  },
  {
    title: '2. Pass to Open Teammates',
    body: (
      <>
        <PassDiagram />
        <p className="guide-copy m-0 leading-snug" style={{ marginTop: 6 }}>
          While carrying the ball, tap any teammate along a <strong>straight line</strong> with no opponent in the way
          to pass immediately. Passing even works through linked edge portals when the Portals modifier is on.
        </p>
      </>
    ),
  },
  {
    title: '3. Stealing & Red Cards',
    body: (
      <div className="guide-special-stack">
        <div className="flex items-start gap-3">
          <div className="shrink-0 flex items-center gap-1">
            <PlayingCard card={{ id: -8, t: 'atk', r: 10 }} size="sm" />
          </div>
          <p className="guide-copy m-0 leading-snug">
            <strong>Challenges steal the ball</strong>—they do not award trophies. The winner knocks the loser back to a
            corner and takes possession if the loser had the ball.
          </p>
        </div>
        <div className="flex items-start gap-3">
          <div className="shrink-0">
            <PlayingCard card={{ id: -9, t: 'red', r: 0 }} size="sm" />
          </div>
          <p className="guide-copy m-0 leading-snug">
            <strong className="guide-c-atk">Red (Kamikaze)</strong> discards both hands and resets both players to
            their corners. If one was carrying the ball, it <strong>drops loose</strong> on that tile.
          </p>
        </div>
      </div>
    ),
  },
  {
    title: '4. Kickoff Reset After Every Goal',
    body: (
      <>
        <div className="guide-kickoff-row" aria-hidden="true">
          <div className="guide-kickoff-item">
            <RotateCcw size={22} />
            <span>Corners</span>
          </div>
          <div className="guide-kickoff-item">
            <Layers size={22} />
            <span>New 5</span>
          </div>
          <div className="guide-kickoff-item">
            <SoccerBallIcon size={26} />
            <span>3 · 2 · 1</span>
          </div>
        </div>
        <p className="guide-copy m-0 leading-snug">
          When a goal is scored, <strong>all active moves, challenges, and card draws stop immediately</strong>.
          Everyone resets to their starting corner with a <strong>fresh 5-card hand</strong> and the ball returns to
          center. Play resumes after a 3-second kickoff countdown (in Turns pace, the team scored on goes first).
        </p>
      </>
    ),
  },
];

export const HowToPlayModal: React.FC<HowToPlayModalProps> = ({ open, onClose }) => {
  const [mode, setMode] = useState<GuideMode | null>(null);
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState<'next' | 'prev'>('next');

  if (!open) return null;

  const openMode = (next: GuideMode) => {
    setDir('next');
    setMode(next);
    setPage(0);
  };

  if (!mode) {
    return (
      <div
        className="sheet sheet-center"
        onClick={(e) => {
          if (e.target === e.currentTarget) onClose();
        }}
      >
        <div className="box sheet-wide guide-box" role="dialog" aria-label="How to Play">
          <div className="guide-swap-in">
            <div className="flex items-center justify-between mb-1">
              <h2>How to Play</h2>
            </div>
            <p className="note" style={{ marginTop: 2 }}>
              Choose a game mode to see its rules.
            </p>

            <div className="guide-mode-grid">
              <button type="button" className="guide-mode-card" onClick={() => openMode('classic')}>
                <span className="guide-mode-icons" aria-hidden="true">
                  <TrophyIcon earned size={26} />
                  <TrophyIcon earned size={26} />
                  <TrophyIcon earned size={26} />
                </span>
                <span className="guide-mode-title">Classic</span>
                <span className="guide-mode-sub">Win 3 Challenges &amp; reach the yellow goal</span>
              </button>

              <button type="button" className="guide-mode-card soccer" onClick={() => openMode('soccer')}>
                <span className="guide-mode-icons" aria-hidden="true">
                  <SoccerBallIcon size={30} />
                </span>
                <span className="guide-mode-title">Soccer</span>
                <span className="guide-mode-sub">Pass, steal &amp; score 3 goals as a team</span>
              </button>
            </div>

            <div className="row-btns guide-actions" style={{ marginTop: 16 }}>
              <button type="button" className="flip alt" onClick={onClose}>
                Cancel
              </button>
            </div>
          </div>
        </div>
      </div>
    );
  }

  const pages = mode === 'classic' ? CLASSIC_PAGES : SOCCER_PAGES;
  const current = pages[page];

  return (
    <div
      className="sheet sheet-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div
        className="box sheet-wide guide-box"
        role="dialog"
        aria-label={mode === 'classic' ? 'How to Play Classic' : 'How to Play Soccer'}
      >
        <div className="guide-swap-in">
          <div className="flex items-center justify-between gap-2 mb-2">
            <h2>{mode === 'classic' ? 'Classic' : 'Soccer'}</h2>
          </div>

          <section key={`${mode}-${page}`} className={`guide-page text-sm font-semibold page-slide-${dir}`}>
            <div className="sheet-label" style={{ marginTop: 0 }}>
              {current.title}
            </div>
            {current.body}
          </section>

          <div className="mods-foot guide-foot">
            <button
              type="button"
              className="mods-reset"
              onClick={() => {
                setMode(null);
                setPage(0);
              }}
            >
              Back
            </button>

            <div className="mods-pager">
              <button
                type="button"
                aria-label="Previous page"
                data-no-tap-haptic="1"
                disabled={page === 0}
                onClick={() => {
                  fx.tap();
                  if (page > 0) {
                    setDir('prev');
                    setPage(page - 1);
                  }
                }}
              >
                <ChevronLeft size={20} />
              </button>
              <span>
                {page + 1} / {pages.length}
              </span>
              <button
                type="button"
                aria-label="Next page"
                data-no-tap-haptic="1"
                disabled={page >= pages.length - 1}
                onClick={() => {
                  fx.tap();
                  if (page < pages.length - 1) {
                    setDir('next');
                    setPage(page + 1);
                  }
                }}
              >
                <ChevronRight size={20} />
              </button>
            </div>
          </div>

          <div className="row-btns guide-actions" style={{ marginTop: 14 }}>
            <button type="button" className="flip" onClick={onClose}>
              Got it
            </button>
          </div>
        </div>
      </div>
    </div>
  );
};
