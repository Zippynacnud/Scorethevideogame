import React from 'react';
import { CARD_ART } from '../game/assets';
import { rankLabel } from '../game/cards';
import { fx } from '../game/sound';
import type { Card } from '../game/types';

interface PlayingCardProps {
  card: Card;
  size?: 'md' | 'sm' | 'xs';
  pickable?: boolean;
  runReady?: boolean;
  selected?: boolean;
  /** Subs: someone has marked this card as one they'd like to get. */
  wanted?: boolean;
  dimmed?: boolean;
  pop?: boolean;
  /** Set only on the render where the card first appears; the entrance animation then plays once. */
  enterDelayMs?: number;
  onClick?: (card: Card) => void;
}

const CARD_NAMES: Record<Card['t'], string> = {
  atk: 'Attack',
  def: 'Defense',
  mid: 'Middle',
  en: 'Energy',
  run: 'Run',
  yel: 'Yellow',
  red: 'Red',
};

const SPECIAL_TITLES: Record<'run' | 'yel' | 'red', string> = {
  run: 'Run',
  yel: 'Yellow',
  red: 'Red',
};

const PlayingCardImpl: React.FC<PlayingCardProps> = ({
  card,
  size = 'md',
  pickable = false,
  runReady = false,
  selected = false,
  wanted = false,
  dimmed = false,
  pop = false,
  enterDelayMs,
  onClick,
}) => {
  // Latched at mount so a mid-animation re-render can't cut the entrance short.
  const [enter] = React.useState(() => enterDelayMs);
  const isNumbered = card.t === 'atk' || card.t === 'def' || card.t === 'mid' || card.t === 'en';
  const label = isNumbered ? rankLabel(card) : '';
  const isWide = label.length > 1;

  const classes = [
    'cd',
    card.t,
    size === 'sm' ? 'sm' : '',
    size === 'xs' ? 'xs' : '',
    isWide ? 'wide' : '',
    pickable ? 'pick' : '',
    runReady ? 'run-ready' : '',
    selected ? 'sel' : '',
    wanted ? 'want' : '',
    dimmed ? 'dim' : '',
    pop ? 'pop' : '',
    enter !== undefined ? 'in' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const artSrc = isNumbered ? CARD_ART[card.t as 'atk' | 'def' | 'mid' | 'en'] : null;

  return (
    <div
      data-card-id={card.id}
      className={classes}
      title={!isNumbered ? SPECIAL_TITLES[card.t as 'run' | 'yel' | 'red'] : undefined}
      style={enter ? { animationDelay: `${enter}ms` } : undefined}
      onClick={
        pickable && onClick
          ? () => {
              fx.tap();
              onClick(card);
            }
          : undefined
      }
      role={pickable ? 'button' : undefined}
      aria-label={isNumbered ? `${CARD_NAMES[card.t]} ${label}` : CARD_NAMES[card.t]}
      aria-pressed={pickable ? selected : undefined}
      tabIndex={pickable ? 0 : undefined}
      onKeyDown={
        pickable && onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                fx.tap();
                onClick(card);
              }
            }
          : undefined
      }
    >
      {artSrc && (
        <>
          <i className="ic">
            <img src={artSrc} alt="" />
          </i>
          <b className={`n ${card.t}`}>{label}</b>
          <i className="ic b">
            <img src={artSrc} alt="" />
          </i>
        </>
      )}
    </div>
  );
};

export const PlayingCard = React.memo(PlayingCardImpl);
