import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme/tokens';

export interface ScreenHeaderProps {
  title: string;
  /** Optional second line under the title (e.g. a status or usage note). */
  subtitle?: string;
  /** Extra content in the right-hand slot (e.g. an action button). */
  right?: React.ReactNode;
  /** 'default' = white background with a bottom line; 'transparent' = no background/line, for use
   * over a custom (e.g. gradient) backdrop. Default 'default'. */
  variant?: 'default' | 'transparent';
  onBackPress?: () => void;
  /** Pad for the status bar / notch. Default true; pass false when a parent already applies the top
   * safe-area inset (e.g. inside `Screen`). */
  safeTop?: boolean;
}

/** Back + title + optional right-side slot for sub-screens. */
export function ScreenHeader({ title, subtitle, right, variant = 'default', onBackPress, safeTop = true }: ScreenHeaderProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const handleBack = () => {
    if (onBackPress) return onBackPress();
    if (navigation.canGoBack()) router.back();
    else router.replace('/home');
  };

  const containerClass =
    variant === 'transparent' ? 'bg-transparent' : 'bg-card border-b border-line';

  return (
    <View
      className={`flex-row items-center px-4 pb-3 ${containerClass}`}
      style={{ paddingTop: (safeTop ? insets.top : 0) + 12 }}
    >
      <TouchableOpacity
        onPress={handleBack}
        accessibilityRole="button"
        accessibilityLabel="ย้อนกลับ"
        hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
        style={{ minWidth: 40, minHeight: 40, alignItems: 'flex-start', justifyContent: 'center' }}
      >
        <Ionicons name="chevron-back" size={22} color={colors.ink} />
      </TouchableOpacity>
      <View className="flex-1">
        <Text className="font-kanit-medium text-title text-ink" numberOfLines={1}>
          {title}
        </Text>
        {!!subtitle && (
          <Text className="text-caption text-ink-3" numberOfLines={1}>
            {subtitle}
          </Text>
        )}
      </View>
      <View style={{ minWidth: 40, alignItems: 'flex-end' }}>{right}</View>
    </View>
  );
}

export default ScreenHeader;
