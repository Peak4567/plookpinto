import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';
import { Badge } from './Badge';

export interface ListRowProps {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  description?: string;
  /** Plain text shown on the right, before the chevron/badge. */
  value?: string;
  badgeCount?: number;
  chevron?: boolean;
  onPress?: () => void;
}

export function ListRow({ icon, title, description, value, badgeCount, chevron = true, onPress }: ListRowProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      disabled={!onPress}
      activeOpacity={0.7}
      accessibilityRole={onPress ? 'button' : undefined}
      accessibilityLabel={title}
      className="flex-row items-center px-4 py-3 bg-card"
      style={{ minHeight: 48 }}
    >
      {icon && (
        <View className="w-9 h-9 rounded-full bg-brand-soft items-center justify-center mr-3">
          <Ionicons name={icon} size={17} color={colors.brand} />
        </View>
      )}
      <View className="flex-1">
        <Text className="text-body text-ink" numberOfLines={1}>
          {title}
        </Text>
        {!!description && (
          <Text className="text-small text-ink-3 mt-0.5" numberOfLines={1}>
            {description}
          </Text>
        )}
      </View>
      {!!value && <Text className="text-small text-ink-3 mr-2">{value}</Text>}
      {typeof badgeCount === 'number' && badgeCount > 0 && (
        <View className="mr-2">
          <Badge variant="count" value={badgeCount} />
        </View>
      )}
      {chevron && onPress && <Ionicons name="chevron-forward" size={16} color={colors.ink4} />}
    </TouchableOpacity>
  );
}

export default ListRow;
