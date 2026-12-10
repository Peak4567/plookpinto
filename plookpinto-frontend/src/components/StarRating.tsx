import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { TouchableOpacity, View } from 'react-native';

import { colors } from '../theme/tokens';
interface StarRatingProps {
  /** Display mode: value (0–5, may be fractional; rounded to nearest 0.5). */
  value: number;
  /** Input mode: when provided, stars become tappable (1–5 integer). */
  onChange?: (rating: number) => void;
  /** Disables input mode taps (e.g. review no longer editable or while saving). */
  disabled?: boolean;
  size?: number;
  color?: string;
  /** Accessibility label for display mode, e.g. "คะแนน 4.5 จาก 5 ดาว". */
  label?: string;
}

const MAX_STARS = 5;

/** Rounds to the nearest half star (0.5 steps) and clamps to 0..5. */
export function roundToHalf(value: number): number {
  if (!Number.isFinite(value)) return 0;
  const clamped = Math.min(MAX_STARS, Math.max(0, value));
  return Math.round(clamped * 2) / 2;
}

function starIconName(index: number, rounded: number): 'star' | 'star-half' | 'star-outline' {
  if (rounded >= index) return 'star';
  if (rounded >= index - 0.5) return 'star-half';
  return 'star-outline';
}

/**
 * Star rating. Display-only by default (supports halves); pass `onChange` for an input control
 * where each star is a 44pt tap target labelled "ให้ N ดาว" for screen readers.
 */
export function StarRating({ value, onChange, disabled = false, size = 14, color = colors.star, label }: StarRatingProps) {
  const rounded = roundToHalf(value);

  if (onChange) {
    return (
      <View className="flex-row items-center" accessibilityRole="adjustable">
        {Array.from({ length: MAX_STARS }, (_, i) => {
          const n = i + 1;
          const selected = Math.round(value) >= n;
          return (
            <TouchableOpacity
              key={n}
              onPress={() => onChange(n)}
              disabled={disabled}
              accessibilityRole="button"
              accessibilityLabel={`ให้ ${n} ดาว`}
              accessibilityState={{ selected, disabled }}
              hitSlop={{ top: 6, bottom: 6, left: 2, right: 2 }}
              style={{ width: 40, height: 40, alignItems: 'center', justifyContent: 'center' }}
            >
              <Ionicons name={selected ? 'star' : 'star-outline'} size={size + 14} color={selected ? color : colors.ink4} />
            </TouchableOpacity>
          );
        })}
      </View>
    );
  }

  return (
    <View
      className="flex-row items-center"
      accessible
      accessibilityRole="image"
      accessibilityLabel={label ?? `คะแนน ${rounded} จาก 5 ดาว`}
    >
      {Array.from({ length: MAX_STARS }, (_, i) => (
        <Ionicons
          key={i}
          name={starIconName(i + 1, rounded)}
          size={size}
          color={color}
          style={i > 0 ? { marginLeft: 2 } : undefined}
        />
      ))}
    </View>
  );
}

export default StarRating;
