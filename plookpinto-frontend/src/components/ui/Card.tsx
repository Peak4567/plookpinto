import React from 'react';
import { View, type ViewStyle } from 'react-native';

export interface CardProps {
  children: React.ReactNode;
  style?: ViewStyle;
  /** Extra class names appended to the card container. */
  className?: string;
}

/** White, rounded-card surface with a hairline border — the base building block for list cards. */
export function Card({ children, style, className = '' }: CardProps) {
  return (
    <View className={`bg-card rounded-card border border-line ${className}`} style={style}>
      {children}
    </View>
  );
}

export default Card;
