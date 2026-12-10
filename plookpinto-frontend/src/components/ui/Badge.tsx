import React from 'react';
import { Text, View } from 'react-native';

export type BadgeVariant = 'discount' | 'soft' | 'danger' | 'warn' | 'info' | 'neutral' | 'count' | 'dot';

export interface BadgeProps {
  variant: BadgeVariant;
  /** Text for text-bearing variants (discount/soft/danger/warn/info/neutral), e.g. "-20%". */
  text?: string;
  /** Number for 'count' (renders "99+" past 99). */
  value?: number;
}

const VARIANT_CLASSES: Record<Exclude<BadgeVariant, 'count' | 'dot'>, string> = {
  discount: 'bg-sale',
  soft: 'bg-brand-soft',
  danger: 'bg-sale-soft',
  warn: 'bg-warn-soft',
  info: 'bg-info-soft',
  neutral: 'bg-line',
};

const VARIANT_TEXT_CLASSES: Record<Exclude<BadgeVariant, 'count' | 'dot'>, string> = {
  discount: 'text-card',
  soft: 'text-brand',
  danger: 'text-sale',
  warn: 'text-warn',
  info: 'text-info',
  neutral: 'text-ink-2',
};

export function Badge({ variant, text, value }: BadgeProps) {
  if (variant === 'dot') {
    return <View className="w-2 h-2 rounded-full bg-sale" accessibilityLabel="มีรายการใหม่" />;
  }

  if (variant === 'count') {
    const n = value ?? 0;
    if (n <= 0) return null;
    const label = n > 99 ? '99+' : String(n);
    return (
      <View
        className="bg-sale rounded-full items-center justify-center px-1"
        style={{ minWidth: 18, height: 18 }}
        accessibilityLabel={`${n} รายการ`}
      >
        <Text className="text-card text-caption" style={{ fontFamily: 'Kanit-Medium', lineHeight: 13 }}>
          {label}
        </Text>
      </View>
    );
  }

  return (
    <View className={`rounded-full px-2 py-0.5 ${VARIANT_CLASSES[variant]}`}>
      <Text className={`text-caption ${VARIANT_TEXT_CLASSES[variant]}`} style={{ fontFamily: 'Kanit-Medium' }}>
        {text}
      </Text>
    </View>
  );
}

export default Badge;
