import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';
import { Badge } from './Badge';

export interface IconShortcutProps {
  icon: React.ComponentProps<typeof Ionicons>['name'];
  label: string;
  onPress?: () => void;
  /** Numeric badge (e.g. unread count). Omit when there is nothing to show. */
  count?: number;
  /** Small red dot instead of a number. */
  dot?: boolean;
  accessibilityLabel?: string;
  style?: { width?: number };
}

/** Icon + label shortcut used in the home quick-actions row, with an optional count/dot badge. */
export function IconShortcut({ icon, label, onPress, count, dot, accessibilityLabel, style }: IconShortcutProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.7}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? label}
      className="items-center"
      style={style}
    >
      <View style={{ position: 'relative' }}>
        <Ionicons name={icon} size={22} color={colors.ink2} />
        {dot ? (
          <View style={{ position: 'absolute', top: -2, right: -4 }}>
            <Badge variant="dot" />
          </View>
        ) : typeof count === 'number' && count > 0 ? (
          <View style={{ position: 'absolute', top: -8, right: -10 }}>
            <Badge variant="count" value={count} />
          </View>
        ) : null}
      </View>
      <Text className="text-caption text-ink-2 mt-1" numberOfLines={1}>
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export default IconShortcut;
