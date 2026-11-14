import { Image } from 'expo-image';
import React from 'react';
import { TouchableOpacity, View } from 'react-native';

export interface PromoTileProps {
  imageUrl: string;
  width: number;
  height?: number;
  onPress?: () => void;
  accessibilityLabel?: string;
}

/** Rounded promo banner tile for the home horizontal promo row. Not pressable when `onPress` is omitted. */
export function PromoTile({ imageUrl, width, height = 90, onPress, accessibilityLabel }: PromoTileProps) {
  const content = (
    <View className="rounded-sheet overflow-hidden bg-line" style={{ width, height }}>
      <Image source={{ uri: imageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
    </View>
  );

  if (!onPress) return content;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? 'โปรโมชัน'}
    >
      {content}
    </TouchableOpacity>
  );
}

export default PromoTile;
