import { useState } from 'react';
import { useBackLayer } from '../hooks/useBackLayer';
import { CARD_TYPE_NAMES, MAX_REQUESTS, type Card, type CardType } from '../game/types';
import { CARD_ART } from '../game/assets';
import type { ClientMessage, PlayerPrivateState } from '../game/mpTypes';

/** A card type as a picture: its corner art, or a small card in its color for Run, Yellow and Red. */
export function CardIcon({ type }: { type: CardType }) {
  return type === 'atk' || type === 'def' || type === 'mid' || type === 'en' ? (
    <img className="card-ico" src={CARD_ART[type]} alt={CARD_TYPE_NAMES[type]} />
  ) : (
    <i className={`card-ico swatch ${type}`} role="img" aria-label={CARD_TYPE_NAMES[type]} />
  );
}

interface Props {
  team: PlayerPrivateState['team'];
  names: Record<string, string>;
  /** The hand card picked to send, if any. */
  card: Card | null;
  onSend: (msg: ClientMessage) => void;
  onDone: () => void;
}

/** Ask teammates for cards, send one that was asked for, and see when one needs paying back. */
export function TeamBar({ team, names, card, onSend, onDone }: Props) {
  const [open, setOpen] = useState(false);
  useBackLayer(open, () => setOpen(false));
  const toggle = (t: CardType) => {
    const next = team.requests.includes(t)
      ? team.requests.filter((x) => x !== t)
      : [...team.requests, t].slice(-MAX_REQUESTS);
    onSend({ type: 'game:request', cardTypes: next });
  };
  const takers = card ? Object.keys(team.mates).filter((id) => team.mates[id].includes(card.t)) : [];

  return (
    <div className="team-bar">
      {team.owe ? (
        <strong>Tap a card to send back to {names[team.owe.toId]}</strong>
      ) : team.waitingOn ? (
        <strong>Waiting for {names[team.waitingOn]} to send a card back</strong>
      ) : (
        <button type="button" className="team-btn" aria-expanded={open} onClick={() => setOpen(!open)}>
          {team.requests.length ? (
            <>
              ! {team.requests.map((t) => <CardIcon key={t} type={t} />)}
            </>
          ) : (
            'Request a card'
          )}
        </button>
      )}
      {takers.map((id) => (
        <button
          key={id}
          type="button"
          className="team-btn send"
          onClick={() => {
            onSend({ type: 'game:send', toId: id, cardId: card!.id });
            onDone();
          }}
        >
          Send to {names[id]}
        </button>
      ))}
      {open && !team.owe && (
        <div className="team-menu">
          {(Object.keys(CARD_TYPE_NAMES) as CardType[]).map((t) => (
            <button
              key={t}
              type="button"
              className="team-btn pick-type"
              title={CARD_TYPE_NAMES[t]}
              aria-pressed={team.requests.includes(t)}
              onClick={() => toggle(t)}
            >
              {team.requests.includes(t) ? '! ' : ''}
              <CardIcon type={t} />
            </button>
          ))}
          <button type="button" className="team-btn send" onClick={() => setOpen(false)}>
            Done
          </button>
        </div>
      )}
    </div>
  );
}
