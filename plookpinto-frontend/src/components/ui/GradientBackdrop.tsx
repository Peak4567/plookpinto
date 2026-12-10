import React from 'react';
import { View } from 'react-native';
import Svg, { Defs, LinearGradient, Rect, Stop } from 'react-native-svg';
import { colors } from '../../theme/tokens';

export type BackdropTone = 'main' | 'sub' | 'work';

export interface GradientBackdropProps {
  /** Height of the gradient in px, measured from the top of its parent. */
  height: number;
  /** 'main' / 'sub' = strong pink top; 'work' = paler pink for seller and staff screens. */
  tone?: BackdropTone;
}

const STOPS: Record<BackdropTone, [string, string]> = {
  main: [colors.headerFrom, colors.headerMid],
  sub: [colors.headerFrom, colors.headerMid],
  work: [colors.headerMid, colors.headerSoft],
};

/**
 * Vertical pink gradient that ends in the page color, so it melts into the page with no seam.
 * Absolutely positioned at the top of its parent and ignores touches; render it before the content.
 */
export function GradientBackdrop({ height, tone = 'sub' }: GradientBackdropProps) {
  const [top, mid] = STOPS[tone];
  return (
    <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, height }}>
      <Svg width="100%" height="100%">
        <Defs>
          <LinearGradient id="backdropGradient" x1="0" y1="0" x2="0" y2="1">
            <Stop offset="0" stopColor={top} stopOpacity={1} />
            <Stop offset="0.55" stopColor={mid} stopOpacity={1} />
            <Stop offset="1" stopColor={colors.page} stopOpacity={1} />
          </LinearGradient>
        </Defs>
        <Rect x={0} y={0} width="100%" height="100%" fill="url(#backdropGradient)" />
      </Svg>
    </View>
  );
}

export default GradientBackdrop;
