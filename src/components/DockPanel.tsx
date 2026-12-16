import React from 'react';
import { CARD_BACK_SRC, CARD_COIN_SVG, RUN_COIN_SVG } from '../game/assets';
import type { DockView } from '../game/types';
import { PlayingCard } from './PlayingCard';

interface DockPanelProps {
  view: DockView;
  rollMs: number;
}

export const DockPanel: React.FC<DockPanelProps> = ({ view, rollMs }) => {

  const toneClass =
    view.kind === 'message'
      ? view.tone || ''
      : view.kind === 'countdown' || view.kind === 'reveal' || view.kind === 'tradeResult'
        ? 'ch'
        : '';

  return (
    <div className={`dock ${toneClass}`}>
      {view.kind === 'message' && (
        <div className={`msg dock-copy${!view.big && !view.sub && view.buttons?.length ? ' dock-fill' : ''}`}>
          {view.big && <p className="big">{view.big}</p>}
          {view.sub && <p className="sub">{view.sub}</p>}
          {view.buttons && view.buttons.length > 0 && (
            <div className="row-btns">
              {view.buttons.map((b) => (
                <button
                  key={b.value}
                  type="button"
                  className={`flip${b.alt ? ' alt' : ''}`}
                  disabled={b.disabled}
                  onClick={() => view.onPick?.(b.value)}
                >
                  {b.label}
                </button>
              ))}
            </div>
          )}
        </div>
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
            <img className="bk" src={CARD_BACK_SRC} alt="" referrerPolicy="no-referrer" />
            <img className="bk" src={CARD_BACK_SRC} alt="" referrerPolicy="no-referrer" />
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
