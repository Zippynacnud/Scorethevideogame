import React from 'react';
import { Check } from 'lucide-react';
import { PLAYER_COLORS } from '../game/colors';

interface ColorPickerProps {
  value: string;
  onChange: (hex: string) => void;
  takenColors?: string[];
  compact?: boolean;
}

export const ColorPicker: React.FC<ColorPickerProps> = ({
  value,
  onChange,
  takenColors = [],
  compact = false,
}) => {
  const takenSet = new Set(takenColors);

  return (
    <div className={`color-swatches${compact ? ' compact' : ''}`} role="radiogroup" aria-label="Player color">
      {PLAYER_COLORS.map((c) => {
        const selected = value === c.hex;
        const taken = !selected && takenSet.has(c.hex);
        return (
          <button
            key={c.id}
            type="button"
            role="radio"
            aria-checked={selected}
            aria-label={taken ? `${c.name} (taken)` : c.name}
            title={taken ? `${c.name} (taken)` : c.name}
            disabled={taken}
            className={`color-swatch${selected ? ' on' : ''}${taken ? ' taken' : ''}`}
            style={{ background: c.hex }}
            onClick={() => onChange(c.hex)}
          >
            {selected && <Check size={14} strokeWidth={3.2} color="#fff" />}
          </button>
        );
      })}
    </div>
  );
};
