import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';

export interface CategoryCircleProps {
  label: string;
  imageUrl?: string | null;
  selected?: boolean;
  onPress?: () => void;
}

/** Circular category avatar with a label underneath; falls back to a leaf icon when there's no image. */
export function CategoryCircle({ label, imageUrl, selected, onPress }: CategoryCircleProps) {
  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.75}
      accessibilityRole="button"
      accessibilityState={{ selected: !!selected }}
      accessibilityLabel={`หมวด ${label}`}
      className="items-center"
      style={{ width: 64 }}
    >
      <View
        className="w-14 h-14 rounded-full bg-card items-center justify-center overflow-hidden"
        style={{ borderWidth: selected ? 2 : 1, borderColor: selected ? colors.brand : colors.line }}
      >
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        ) : (
          <View className="w-full h-full bg-brand-soft items-center justify-center">
            <Ionicons name="leaf-outline" size={22} color={colors.brand} />
          </View>
        )}
      </View>
      <Text
        className={`text-caption mt-1 text-center ${selected ? 'text-brand' : 'text-ink-2'}`}
        style={{ fontFamily: selected ? 'Kanit-Medium' : 'Kanit-Regular' }}
        numberOfLines={1}
      >
        {label}
      </Text>
    </TouchableOpacity>
  );
}

export default CategoryCircle;
