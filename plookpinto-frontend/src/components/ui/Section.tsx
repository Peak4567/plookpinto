import React from 'react';
import { Text, View, type ViewStyle } from 'react-native';
import { colors } from '../../theme/tokens';

export interface SectionProps {
  children: React.ReactNode;
  /** Optional heading with the green accent bar. */
  title?: string;
  /** Right side of the heading row, e.g. a "ดูทั้งหมด >" link or a `Countdown`. */
  right?: React.ReactNode;
  /** Inner padding. Default 12; pass 0 for edge-to-edge lists that pad their own rows. */
  padding?: number;
  style?: ViewStyle;
}

/** White rounded content box that sits on the page background (type A/B/D screens). */
export function Section({ children, title, right, padding = 12, style }: SectionProps) {
  return (
    <View
      style={[
        {
          backgroundColor: colors.card,
          borderRadius: 14,
          padding,
          marginHorizontal: 12,
          shadowColor: colors.ink,
          shadowOpacity: 0.05,
          shadowRadius: 6,
          shadowOffset: { width: 0, height: 1 },
          elevation: 1,
        },
        style,
      ]}
    >
      {!!title && (
        <View
          className="flex-row items-center justify-between"
          style={{ marginBottom: 10, paddingHorizontal: padding === 0 ? 12 : 0, paddingTop: padding === 0 ? 12 : 0 }}
        >
          <View className="flex-row items-center">
            <View className="w-1 h-4 bg-brand rounded-sm mr-2" />
            <Text className="text-title text-ink" style={{ fontFamily: 'Kanit-Bold' }}>
              {title}
            </Text>
          </View>
          {right}
        </View>
      )}
      {children}
    </View>
  );
}

export default Section;
