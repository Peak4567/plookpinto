import { Ionicons } from '@expo/vector-icons';
import React from 'react';
import { Text, View } from 'react-native';
import { colors } from '../../theme/tokens';
import { Button, type ButtonProps } from './Button';

export interface EmptyStateProps {
  icon?: React.ComponentProps<typeof Ionicons>['name'];
  title: string;
  description?: string;
  actionLabel?: string;
  onAction?: () => void;
  buttonVariant?: ButtonProps['variant'];
}

export function EmptyState({
  icon = 'leaf-outline',
  title,
  description,
  actionLabel,
  onAction,
  buttonVariant = 'secondary',
}: EmptyStateProps) {
  return (
    <View className="items-center justify-center py-12 px-6">
      <View className="w-16 h-16 rounded-full bg-brand-soft items-center justify-center mb-3">
        <Ionicons name={icon} size={28} color={colors.brand} />
      </View>
      <Text className="text-title text-ink text-center" style={{ fontFamily: 'Kanit-Medium' }}>
        {title}
      </Text>
      {!!description && (
        <Text className="text-small text-ink-3 text-center mt-1.5">{description}</Text>
      )}
      {!!actionLabel && !!onAction && (
        <View className="mt-4">
          <Button label={actionLabel} onPress={onAction} variant={buttonVariant} />
        </View>
      )}
    </View>
  );
}

export default EmptyState;
