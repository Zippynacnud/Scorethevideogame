import React, { useState } from 'react';
import {
  ArrowLeftRight,
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Copy,
  Eye,
  Gauge,
  Hourglass,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  DEFAULT_MODIFIERS,
  FLOP_SECS,
  FLOP_TYPES,
  IMPLEMENTED,
  MOD_DEFS,
  SPEED_LABELS,
  SUBS_EVERY,
  SUBS_SECS,
  isModOn,
  toggleModifier,
  type ModKey,
  type Modifiers,
} from '../game/modifiers';

const ICONS: Record<ModKey, LucideIcon> = {
  blitz: Zap,
  scout: Eye,
  burst: ChevronsRight,
  greed: Copy,
  flop: Timer,
  subs: ArrowLeftRight,
  rspeed: Gauge,
  cool: Hourglass,
};

const PER_PAGE = 4;

interface ModifiersModalProps {
  mods: Modifiers;
  /** Omit (or set readOnly) to just show what's on, e.g. for guests in an online lobby. */
  onChange?: (next: Modifiers) => void;
  readOnly?: boolean;
  onClose: () => void;
}

function describe(key: ModKey, desc: string, m: Modifiers): string {
  if (key === 'flop') {
    return desc.replace('{type}', FLOP_TYPES[m.flopType]).replace('{secs}', String(FLOP_SECS[m.flopSecsIdx]));
  }
  if (key === 'subs') {
    return desc.replace('{every}', String(SUBS_EVERY[m.subsEveryIdx])).replace('{secs}', String(SUBS_SECS[m.subsSecsIdx]));
  }
  return desc;
}

function badge(key: ModKey, m: Modifiers, soon: boolean): string {
  if (soon) return 'Coming soon';
  if (key === 'rspeed') return SPEED_LABELS[m.rspeedIdx];
  if (key === 'cool') return SPEED_LABELS[m.coolIdx];
  return isModOn(m, key) ? 'On' : 'Off';
}

export const ModifiersModal: React.FC<ModifiersModalProps> = ({ mods, onChange, readOnly = false, onClose }) => {
  const [page, setPage] = useState(0);
  const pages = Math.ceil(MOD_DEFS.length / PER_PAGE);
  const editable = !readOnly && !!onChange;
  const visible = MOD_DEFS.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const anyOn = MOD_DEFS.some((d) => isModOn(mods, d.key));

  return (
    <div
      className="sheet"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="box sheet-wide" role="dialog" aria-label="Modifiers">
        <h2>Modifiers</h2>
        <p className="note">
          {editable ? 'Tap a card to turn a rule twist on or off.' : 'Set by the host. These apply to the whole room.'}
        </p>

        <div className="mods-grid">
          {visible.map((d) => {
            const Icon = ICONS[d.key];
            const soon = !IMPLEMENTED.has(d.key);
            const on = isModOn(mods, d.key);
            return (
              <button
                key={d.key}
                type="button"
                className={`mcard${on ? ' on' : ''}`}
                aria-pressed={on}
                disabled={soon || !editable}
                onClick={() => onChange?.(toggleModifier(mods, d.key))}
              >
                <Icon size={28} aria-hidden />
                <span className="mn">{d.name}</span>
                <span className="md">{describe(d.key, d.desc, mods)}</span>
                <span className="mt">{badge(d.key, mods, soon)}</span>
              </button>
            );
          })}
        </div>

        <div className="mods-foot">
          {editable ? (
            <button
              type="button"
              className="mods-reset"
              disabled={!anyOn}
              onClick={() => onChange?.({ ...DEFAULT_MODIFIERS })}
            >
              Reset all
            </button>
          ) : (
            <span />
          )}
          <div className="mods-pager">
            <button type="button" aria-label="Previous page" disabled={page === 0} onClick={() => setPage(page - 1)}>
              <ChevronLeft size={20} />
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button
              type="button"
              aria-label="Next page"
              disabled={page >= pages - 1}
              onClick={() => setPage(page + 1)}
            >
              <ChevronRight size={20} />
            </button>
          </div>
        </div>

        <div className="row-btns" style={{ marginTop: 14 }}>
          <button type="button" className="flip" onClick={onClose}>
            Done
          </button>
        </div>
      </div>
    </div>
  );
};
