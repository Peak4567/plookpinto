import { Image } from 'expo-image';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';

type Tone = 'green' | 'yellow' | 'pink';

export interface PromoTileProps {
  width: number;
  height?: number;
  /** Banner picture. When omitted, the tile is drawn in code from `tone` / `kicker` / `title` / `caption`. */
  imageUrl?: string;
  tone?: Tone;
  /** Small line above the title. */
  kicker?: string;
  /** Big headline. */
  title?: string;
  /** Small line under the title. */
  caption?: string;
  /** Small pill button label (designed tiles only). */
  cta?: string;
  onPress?: () => void;
  accessibilityLabel?: string;
}

const TONES: Record<Tone, { bg: string; title: string }> = {
  green: { bg: colors.tileGreen, title: colors.brand },
  yellow: { bg: colors.tileYellow, title: colors.sale },
  pink: { bg: colors.tilePink, title: colors.sale },
};

/** Rounded promo tile for the home promo row: a banner picture, or a designed tile with text. */
export function PromoTile({ width, height = 110, imageUrl, tone = 'green', kicker, title, caption, cta, onPress, accessibilityLabel }: PromoTileProps) {
  const t = TONES[tone];
  const content = imageUrl ? (
    <View className="rounded-sheet overflow-hidden bg-line" style={{ width, height }}>
      <Image source={{ uri: imageUrl }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
    </View>
  ) : (
    <View className="rounded-sheet overflow-hidden justify-between" style={{ width, height, backgroundColor: t.bg, padding: 10 }}>
      <View>
        {!!kicker && (
          <Text className="text-caption text-ink-2" numberOfLines={1}>
            {kicker}
          </Text>
        )}
        {!!title && (
          <Text style={{ fontFamily: 'Kanit-Bold', fontSize: 20, lineHeight: 28, color: t.title }} numberOfLines={1}>
            {title}
          </Text>
        )}
        {!!caption && (
          <Text className="text-caption text-ink-3" numberOfLines={1}>
            {caption}
          </Text>
        )}
      </View>
      {!!cta && (
        <View className="self-start rounded-full bg-brand px-2.5 py-0.5">
          <Text className="text-caption text-white" style={{ fontFamily: 'Kanit-Medium' }}>
            {cta}
          </Text>
        </View>
      )}
    </View>
  );

  if (!onPress) return content;

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.85}
      accessibilityRole="button"
      accessibilityLabel={accessibilityLabel ?? title ?? 'โปรโมชัน'}
    >
      {content}
    </TouchableOpacity>
  );
}

export default PromoTile;
