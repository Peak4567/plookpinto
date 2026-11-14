import React from 'react';
import { Text, View } from 'react-native';

export interface SectionHeaderProps {
  title: string;
  /** Right-side slot, e.g. a `Countdown` or a "ดูทั้งหมด >" link. */
  right?: React.ReactNode;
}

export function SectionHeader({ title, right }: SectionHeaderProps) {
  return (
    <View className="flex-row items-center justify-between px-4 mb-2.5">
      <View className="flex-row items-center">
        <View className="w-1 h-4 bg-brand rounded-sm mr-2" />
        <Text className="text-title text-ink" style={{ fontFamily: 'Kanit-Bold' }}>
          {title}
        </Text>
      </View>
      {right}
    </View>
  );
}

export default SectionHeader;
