import React, { useEffect, useState } from 'react';

interface TrophyRowProps {
  count: number;
  ariaLabel?: string;
}

export const TrophyIcon: React.FC<{ earned: boolean; size?: number }> = ({ earned, size = 16 }) => (
  <svg
    width={size}
    height={size}
    viewBox="0 0 24 24"
    fill="none"
    aria-hidden="true"
  >
    {/* Cup body */}
    <path
      d="M7 4h10v5.5a5 5 0 0 1-10 0V4Z"
      fill={earned ? '#fddc5c' : 'transparent'}
      stroke={earned ? '#e5b822' : 'var(--line)'}
      strokeWidth="2"
      strokeLinejoin="round"
    />
    {/* Left & right handles */}
    <path
      d="M7 5.5H4.8a1.3 1.3 0 0 0-1.3 1.3v1A3.2 3.2 0 0 0 6.7 11H7.3M17 5.5h2.2a1.3 1.3 0 0 1 1.3 1.3v1A3.2 3.2 0 0 1 17.3 11h-.6"
      stroke={earned ? '#e5b822' : 'var(--line)'}
      strokeWidth="2"
      strokeLinecap="round"
    />
    {/* Stem & base */}
    <path
      d="M12 14.5v3.5M8.5 20h7"
      stroke={earned ? '#e5b822' : 'var(--line)'}
      strokeWidth="2.2"
      strokeLinecap="round"
    />
  </svg>
);

const FLIP_MS = 850;

export const TrophyRow: React.FC<TrophyRowProps> = ({ count, ariaLabel }) => {
  // Derive the "just earned" slot during render (not in an effect) so the very first painted
  // frame already carries the animation instead of flashing the finished state first.
  const [prevCount, setPrevCount] = useState(count);
  const [flippingIdx, setFlippingIdx] = useState<number | null>(null);
  if (count !== prevCount) {
    setPrevCount(count);
    setFlippingIdx(count > prevCount ? count - 1 : null);
  }

  useEffect(() => {
    if (flippingIdx === null) return;
    const t = window.setTimeout(() => setFlippingIdx(null), FLIP_MS);
    return () => window.clearTimeout(t);
  }, [flippingIdx]);

  return (
    <span className="tr" aria-label={ariaLabel || `${count} of 3 trophies`}>
      {[0, 1, 2].map((i) => {
        const earned = i < count;
        const flip = flippingIdx === i;
        return (
          <span key={i} className={`trophy-badge${earned ? ' on' : ''}${flip ? ' flip' : ''}`}>
            <span className="tb-inner">
              <span className="tb-face">
                <TrophyIcon earned={false} size={17} />
              </span>
              <span className="tb-face tb-back">
                <TrophyIcon earned size={17} />
              </span>
            </span>
            {flip && <span className="tb-burst" aria-hidden="true" />}
          </span>
        );
      })}
    </span>
  );
};
