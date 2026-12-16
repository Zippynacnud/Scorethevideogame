import React from 'react';
import { CARD_ART } from '../game/assets';
import { rankLabel } from '../game/cards';
import type { Card } from '../game/types';

interface PlayingCardProps {
  card: Card;
  size?: 'md' | 'sm' | 'xs';
  pickable?: boolean;
  selected?: boolean;
  dimmed?: boolean;
  pop?: boolean;
  enterDelayMs?: number;
  onClick?: () => void;
}

const SPECIAL_TITLES: Record<'run' | 'yel' | 'red', string> = {
  run: 'Run',
  yel: 'Yellow',
  red: 'Red',
};

export const PlayingCard: React.FC<PlayingCardProps> = ({
  card,
  size = 'md',
  pickable = false,
  selected = false,
  dimmed = false,
  pop = false,
  enterDelayMs,
  onClick,
}) => {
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
    selected ? 'sel' : '',
    dimmed ? 'dim' : '',
    pop ? 'pop' : '',
    enterDelayMs !== undefined ? 'in' : '',
  ]
    .filter(Boolean)
    .join(' ');

  const artSrc = isNumbered ? CARD_ART[card.t as 'atk' | 'def' | 'mid' | 'en'] : null;

  return (
    <div
      data-card-id={card.id}
      className={classes}
      title={!isNumbered ? SPECIAL_TITLES[card.t as 'run' | 'yel' | 'red'] : undefined}
      style={enterDelayMs !== undefined ? { animationDelay: `${enterDelayMs}ms` } : undefined}
      onClick={pickable ? onClick : undefined}
      role={pickable ? 'button' : undefined}
      tabIndex={pickable ? 0 : undefined}
      onKeyDown={
        pickable && onClick
          ? (e) => {
              if (e.key === 'Enter' || e.key === ' ') {
                e.preventDefault();
                onClick();
              }
            }
          : undefined
      }
    >
      {artSrc && (
        <>
          <i className="ic">
            <img src={artSrc} alt="" referrerPolicy="no-referrer" />
          </i>
          <b className={`n ${card.t}`}>{label}</b>
          <i className="ic b">
            <img src={artSrc} alt="" referrerPolicy="no-referrer" />
          </i>
        </>
      )}
    </div>
  );
};
