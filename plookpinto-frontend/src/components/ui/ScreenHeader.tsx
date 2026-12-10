import { Ionicons } from '@expo/vector-icons';
import { useNavigation, useRouter } from 'expo-router';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { colors } from '../../theme/tokens';
import type { BackdropTone } from './GradientBackdrop';
import { HeaderBackdrop } from './HeaderBackdrop';

export interface ScreenHeaderProps {
  title: string;
  /** Optional second line under the title (e.g. a status or usage note). */
  subtitle?: string;
  /** Extra content in the right-hand slot (e.g. an action button). */
  right?: React.ReactNode;
  /** 'gradient' (default) = pink gradient that melts into the page
   * background; 'plain' = white background with a bottom line; 'transparent' = no background,
   * for use inside a parent that already paints one (e.g. a `HeaderBackdrop` around header + controls). */
  variant?: 'gradient' | 'plain' | 'transparent';
  /** Gradient strength for the 'gradient' variant: 'sub' (default) or 'work' (paler, seller/staff). */
  tone?: BackdropTone;
  /** Line doodles along the edges of the gradient tail (welcome screens only). Default false. */
  doodles?: boolean;
  /** Include dashed word labels in the doodles (welcome screens only). Default false. */
  doodleWords?: boolean;
  /** How far the gradient continues below the bar (welcome screens use a tall one). Default 86. */
  tail?: number;
  onBackPress?: () => void;
  /** Pad for the status bar / notch. Default true; pass false when a parent already applies the top
   * safe-area inset (e.g. inside `Screen`). */
  safeTop?: boolean;
}

/** Back + title + optional right-side slot for sub-screens. */
export function ScreenHeader({
  title,
  subtitle,
  right,
  variant = 'gradient',
  tone = 'sub',
  doodles = false,
  tail,
  doodleWords,
  onBackPress,
  safeTop = true,
}: ScreenHeaderProps) {
  const router = useRouter();
  const navigation = useNavigation();
  const insets = useSafeAreaInsets();

  const handleBack = () => {
    if (onBackPress) return onBackPress();
    if (navigation.canGoBack()) router.back();
    else router.replace('/home');
  };

  const containerClass = variant === 'plain' ? 'bg-card border-b border-line' : 'bg-transparent';

  const bar = (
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

  if (variant !== 'gradient') return bar;
  return (
    <HeaderBackdrop tone={tone} doodles={doodles} doodleWords={doodleWords} tail={tail}>
      {bar}
    </HeaderBackdrop>
  );
}

export default ScreenHeader;
