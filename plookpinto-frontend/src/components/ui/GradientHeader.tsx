import React from 'react';
import { View, type ViewStyle } from 'react-native';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
import { HeaderBackdrop } from './HeaderBackdrop';

export interface GradientHeaderProps {
  children: React.ReactNode;
  style?: ViewStyle;
  /** How far the pink keeps going below the header content (type-A main screens use a tall tail so
   * the first cards sit on the gradient). Default 180. */
  tail?: number;
}

/**
 * Header area of the main (type-A) screens: tall pink gradient that melts into the page, with the top
 * safe-area inset reserved so content never sits under the status bar / notch.
 */
export function GradientHeader({ children, style, tail = 180 }: GradientHeaderProps) {
  const insets = useSafeAreaInsets();

  return (
    <HeaderBackdrop tone="main" tail={tail} style={style}>
      <View style={{ paddingTop: insets.top }}>{children}</View>
    </HeaderBackdrop>
  );
}

export default GradientHeader;
