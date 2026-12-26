import { useBackLayer } from '../hooks/useBackLayer';
import React, { useState } from 'react';
import {
  ChevronLeft,
  ChevronRight,
  ChevronsRight,
  Copy,
  Eye,
  Gauge,
  Ghost, Expand, Hand,
  Orbit,
  Repeat,
  Timer,
  Zap,
  type LucideIcon,
} from 'lucide-react';
import {
  DEFAULT_MODIFIERS,
  DREAD_ZONES,
  FLOP_SECS,
  FLOP_TYPES,
  IMPLEMENTED,
  LIVE_ONLY,
  MOD_DEFS,
  SPEED_LABELS,
  isModOn,
  sanitizeModifiers,
  toggleModifier,
  type ModKey,
  type Modifiers,
} from '../game/modifiers';
import { fx } from '../game/sound';

const ICONS: Record<ModKey, LucideIcon> = {
  blitz: Zap,
  scout: Eye,
  burst: ChevronsRight,
  greed: Copy,
  flop: Timer,
  rspeed: Gauge,
  portals: Orbit,
  equalizer: Repeat,
  dread: Ghost,
  bigboard: Expand,
  freedom: Hand,
};

const PER_PAGE = 4;

interface ModifiersModalProps {
  mods: Modifiers;
  /** Omit (or set readOnly) to just show what's on, e.g. for guests in an online lobby. */
  onChange?: (next: Modifiers) => void;
  readOnly?: boolean;
  /** The room's pace. In Turns, modifiers that need real-time flipping are switched off. */
  live?: boolean;
  onClose: () => void;
}

type BlankKey = 'flopType' | 'flopSecsIdx' | 'dreadZoneIdx';

const BLANK_LENS: Record<BlankKey, number> = {
  flopType: FLOP_TYPES.length,
  flopSecsIdx: FLOP_SECS.length,
  dreadZoneIdx: DREAD_ZONES.length,
};

/** Description text split into plain text and tappable blanks. */
function describe(
  key: ModKey,
  desc: string,
  m: Modifiers,
  onBlank: ((k: BlankKey) => void) | null
): React.ReactNode[] {
  const fill: Record<string, [BlankKey, string]> = {
    '{zone}': ['dreadZoneIdx', DREAD_ZONES[m.dreadZoneIdx]],
    '{type}': ['flopType', FLOP_TYPES[m.flopType]],
    '{secs}': ['flopSecsIdx', String(FLOP_SECS[m.flopSecsIdx])],
  };
  return desc.split(/(\{type\}|\{secs\}|\{zone\})/).map((part, i) => {
    const f = fill[part];
    if (!f) return part;
    const [bk, label] = f;
    return onBlank ? (
      <button
        key={i}
        type="button"
        className="mblank"
        onClick={(e) => {
          e.stopPropagation();
          onBlank(bk);
        }}
      >
        {label}
      </button>
    ) : (
      <strong key={i}>{label}</strong>
    );
  });
}

function badge(key: ModKey, m: Modifiers, soon: boolean, turnsOnly: boolean): string {
  if (soon) return 'Coming soon';
  if (turnsOnly) return 'Live only';
  if (key === 'rspeed') return SPEED_LABELS[m.rspeedIdx];
  return isModOn(m, key) ? 'On' : 'Off';
}

export const ModifiersModal: React.FC<ModifiersModalProps> = ({ mods, onChange, readOnly = false, live = true, onClose }) => {
  useBackLayer(true, onClose);
  const [page, setPage] = useState(0);
  const [dir, setDir] = useState<'next' | 'prev'>('next');
  const pages = Math.ceil(MOD_DEFS.length / PER_PAGE);
  const editable = !readOnly && !!onChange;
  const visible = MOD_DEFS.slice(page * PER_PAGE, (page + 1) * PER_PAGE);
  const anyOn = MOD_DEFS.some((d) => isModOn(mods, d.key));

  return (
    <div
      className="sheet sheet-center"
      onClick={(e) => {
        if (e.target === e.currentTarget) onClose();
      }}
    >
      <div className="box sheet-wide" role="dialog" aria-label="Modifiers">
        <h2>Modifiers</h2>
        <p className="note">
          {editable ? 'Tap a card to turn a rule twist on or off.' : 'Set by the host. These apply to the whole room.'}
        </p>

        <div key={page} className={`mods-grid page-slide-${dir}`}>
          {visible.map((d) => {
            const Icon = ICONS[d.key];
            const soon = !IMPLEMENTED.has(d.key);
            const turnsOnly = !live && LIVE_ONLY.has(d.key);
            const on = isModOn(mods, d.key) && !turnsOnly;
            const inactive = soon || turnsOnly || !editable;
            const toggle = () => {
              if (!inactive) onChange?.(toggleModifier(mods, d.key));
            };
            const cycleBlank = (bk: BlankKey) =>
              onChange?.(sanitizeModifiers({ ...mods, [bk]: (mods[bk] + 1) % BLANK_LENS[bk] }));
            return (
              <div
                key={d.key}
                role="button"
                tabIndex={inactive ? -1 : 0}
                className={`mcard${on ? ' on' : ''}${inactive ? ' dis' : ''}`}
                aria-pressed={on}
                aria-disabled={inactive}
                onClick={toggle}
                onKeyDown={(e) => {
                  if (e.key === 'Enter' || e.key === ' ') {
                    e.preventDefault();
                    toggle();
                  }
                }}
              >
                <Icon size={28} aria-hidden />
                <span className="mn">{d.name}</span>
                <span className="md">{describe(d.key, d.desc, mods, inactive ? null : cycleBlank)}</span>
                <span className="mt">{badge(d.key, mods, soon, turnsOnly)}</span>
              </div>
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
            <button
              type="button"
              aria-label="Previous page"
              data-no-tap-haptic="1"
              disabled={page === 0}
              onClick={() => {
                fx.tap();
                setDir('prev');
                setPage(page - 1);
              }}
            >
              <ChevronLeft size={20} />
            </button>
            <span>
              {page + 1} / {pages}
            </span>
            <button
              type="button"
              aria-label="Next page"
              data-no-tap-haptic="1"
              disabled={page >= pages - 1}
              onClick={() => {
                fx.tap();
                setDir('next');
                setPage(page + 1);
              }}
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
