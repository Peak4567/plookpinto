import React, { useEffect, useState } from 'react';
import { Animated, type ViewStyle } from 'react-native';

export interface SkeletonProps {
  width?: number | `${number}%`;
  height?: number;
  borderRadius?: number;
  style?: ViewStyle;
}

/** Gray placeholder box with a soft pulsing opacity animation, for loading states. */
export function Skeleton({ width = '100%', height = 16, borderRadius = 8, style }: SkeletonProps) {
  // useState (not useRef().current) keeps one Animated.Value per mount without reading a ref during render.
  const [opacity] = useState(() => new Animated.Value(0.4));

  useEffect(() => {
    const loop = Animated.loop(
      Animated.sequence([
        Animated.timing(opacity, { toValue: 1, duration: 650, useNativeDriver: true }),
        Animated.timing(opacity, { toValue: 0.4, duration: 650, useNativeDriver: true }),
      ])
    );
    loop.start();
    return () => loop.stop();
  }, [opacity]);

  return (
    <Animated.View
      accessibilityLabel="กำลังโหลด"
      className="bg-line"
      style={[{ width, height, borderRadius, opacity }, style]}
    />
  );
}

export default Skeleton;
