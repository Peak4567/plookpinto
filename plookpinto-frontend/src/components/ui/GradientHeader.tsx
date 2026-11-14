import React from 'react';
import { View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '../../theme/tokens';

export interface GradientHeaderProps {
  children: React.ReactNode;
  /** Extra height added on top of content height + safe-area inset, for visual breathing room. */
  style?: ViewStyle;
}

/**
 * Pink-to-white gradient background (`header-from` → `header-to`) sized to its children, with the
 * top safe-area inset reserved so content never sits under the status bar / notch.
 */
export function GradientHeader({ children, style }: GradientHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <View style={[{ position: 'relative' }, style]}>
      <Svg style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0 }} width="100%" height="100%">
        <Defs>
          <LinearGradient id="headerGradient" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={colors.headerFrom} stopOpacity={1} />
            <Stop offset="1" stopColor={colors.headerTo} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#headerGradient)" />
      </Svg>
      <View style={{ paddingTop: insets.top }}>{children}</View>
    </View>
  );
}

export default GradientHeader;
