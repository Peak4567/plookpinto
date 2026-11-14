import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';

export interface ScreenHeaderProps {
  title: string;
  /** Extra content in the right-hand slot (e.g. an action button). */
  right?: React.ReactNode;
  /** 'default' = white background with a bottom line; 'transparent' = no background/line, for use
   * over a custom (e.g. gradient) backdrop. Default 'default'. */
  variant?: 'default' | 'transparent';
  onBackPress?: () => void;
}

/** Back + title + optional right-side slot for sub-screens. */
export function ScreenHeader({ title, right, variant = 'default', onBackPress }: ScreenHeaderProps) {
  const router = useRouter();
  const navigation = useNavigation();

  const handleBack = () => {
    if (onBackPress) return onBackPress();
    if (navigation.canGoBack()) router.back();
    else router.replace('/home');
  };

  const containerClass =
    variant === 'transparent' ? 'bg-transparent' : 'bg-card border-b border-line';

  return (
    <View className={`flex-row items-center px-4 py-3 ${containerClass}`}>
      <TouchableOpacity
        onPress={handleBack}
        accessibilityRole="button"
        accessibilityLabel="ย้อนกลับ"
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={{ minWidth: 40, minHeight: 40, alignItems: 'flex-start', justifyContent: 'center' }}
      >
        <Ionicons name="chevron-back" size={22} color={colors.ink} />
      </TouchableOpacity>
      <Text className="flex-1 font-kanit-medium text-title text-ink" numberOfLines={1}>
        {title}
      </Text>
      <View style={{ minWidth: 40, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export default ScreenHeader;
