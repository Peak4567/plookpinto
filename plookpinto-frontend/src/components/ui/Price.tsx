import React from 'react';
import { Text, View } from 'react-native';

export interface PriceProps {
  price: number;
  /** Shown struck-through in gray, only when greater than `price`. */
  originalPrice?: number | null;
  size?: 'sm' | 'md' | 'lg';
}

const SIZE_CLASSES: Record<NonNullable<PriceProps['size']>, string> = {
  sm: 'text-body',
  md: 'text-title',
  lg: 'text-h2',
};

const ORIGINAL_SIZE_CLASSES: Record<NonNullable<PriceProps['size']>, string> = {
  sm: 'text-caption',
  md: 'text-small',
  lg: 'text-body',
};

function formatBaht(value: number): string {
  return `฿${value.toLocaleString('th-TH')}`;
}

/** Bold sale-red price, with an optional gray strikethrough original price. */
export function Price({ price, originalPrice, size = 'md' }: PriceProps) {
  const showOriginal = typeof originalPrice === 'number' && originalPrice > price;

  return (
    <View className="flex-row items-baseline" style={{ gap: 6 }}>
      <Text className={`text-sale ${SIZE_CLASSES[size]}`} style={{ fontFamily: 'Kanit-Bold' }}>
        {formatBaht(price)}
      </Text>
      {showOriginal && (
        <Text
          className={`text-ink-4 ${ORIGINAL_SIZE_CLASSES[size]}`}
          style={{ textDecorationLine: 'line-through' }}
        >
          {formatBaht(originalPrice as number)}
        </Text>
      )}
    </View>
  );
}

export default Price;
