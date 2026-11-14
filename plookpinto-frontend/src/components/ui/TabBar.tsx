import React from 'react';
import { ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';

export interface TabBarItem {
  key: string;
  label: string;
}

export interface TabBarProps {
  items: TabBarItem[];
  selectedKey: string;
  onSelect: (key: string) => void;
}

/** Horizontally scrollable text tabs with a bold green underline on the selected tab. Intended to be
 * used as a sticky header (e.g. via ScrollView `stickyHeaderIndices`). */
export function TabBar({ items, selectedKey, onSelect }: TabBarProps) {
  return (
    <View className="bg-card border-b border-line" accessibilityRole="tablist">
      <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 12 }}>
        {items.map((item) => {
          const selected = item.key === selectedKey;
          return (
            <TouchableOpacity
              key={item.key}
              onPress={() => onSelect(item.key)}
              accessibilityRole="tab"
              accessibilityState={{ selected }}
              className="px-3 py-3 items-center"
              style={{ borderBottomWidth: 2, borderBottomColor: selected ? colors.brand : 'transparent' }}
            >
              <Text
                className={`text-body ${selected ? 'text-brand' : 'text-ink-2'}`}
                style={{ fontFamily: selected ? 'Kanit-Bold' : 'Kanit-Regular' }}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          );
        })}
      </ScrollView>
    </View>
  );
}

export default TabBar;
