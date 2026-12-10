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

type IconName = React.ComponentProps<typeof Ionicons>['name'];

// Until categories have real pictures, pick an icon and pastel fill from the category name so the
// circles are not all the same leaf.
const RULES: { match: RegExp; icon: IconName; bg: string; fg: string }[] = [
  { match: /ผลไม้|มะม่วง|กล้วย|ส้ม/, icon: 'nutrition-outline', bg: colors.tilePink, fg: colors.sale },
  { match: /ต้นกล้า|กล้า|ต้นไม้|ดอก/, icon: 'flower-outline', bg: colors.tileGreen, fg: colors.brand },
  { match: /ข้าว|ธัญ/, icon: 'basket-outline', bg: colors.tileYellow, fg: colors.warn },
  { match: /ไข่|เนื้อ|ไก่|ปลา/, icon: 'egg-outline', bg: colors.saleSoft, fg: colors.warn },
  { match: /เครื่องดื่ม|น้ำ/, icon: 'water-outline', bg: colors.infoSoft, fg: colors.info },
];
const DEFAULT = { icon: 'leaf-outline' as IconName, bg: colors.brandSoft, fg: colors.brand };

/** Circular category avatar with a label underneath; falls back to a per-category icon when there's no image. */
export function CategoryCircle({ label, imageUrl, selected, onPress }: CategoryCircleProps) {
  const look = RULES.find((r) => r.match.test(label)) ?? DEFAULT;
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
        className="w-14 h-14 rounded-full items-center justify-center overflow-hidden"
        style={{ backgroundColor: look.bg, borderWidth: selected ? 2 : 0, borderColor: colors.brand }}
      >
        {imageUrl ? (
          <Image source={{ uri: imageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
        ) : (
          <Ionicons name={look.icon} size={24} color={look.fg} />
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
