import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import React from 'react';
import { Text, TouchableOpacity, View } from 'react-native';
import { colors } from '../../theme/tokens';
import { Badge } from './Badge';
import { Price } from './Price';

export interface ProductCardProps {
  name: string;
  imageUrl?: string | null;
  price: number;
  originalPrice?: number | null;
  shopName?: string | null;
  rating?: number | null;
  ratingCount?: number;
  sold?: number | null;
  stock?: number | null;
  onPress?: () => void;
  onAddToCart?: () => void;
  /** 'rail' = narrow card for horizontal scrolling rows; 'grid' = roughly half-screen width card. */
  variant: 'rail' | 'grid';
  width?: number;
}

export function ProductCard({
  name,
  imageUrl,
  price,
  originalPrice,
  shopName,
  rating,
  ratingCount,
  sold,
  stock,
  onPress,
  onAddToCart,
  variant,
  width,
}: ProductCardProps) {
  const outOfStock = typeof stock === 'number' && stock <= 0;
  const hasDiscount = typeof originalPrice === 'number' && originalPrice > price;
  const discountPct = hasDiscount ? Math.round(((originalPrice! - price) / originalPrice!) * 100) : 0;
  const hasRating = typeof rating === 'number' && (ratingCount ?? 0) > 0;
  const cardWidth = width ?? (variant === 'rail' ? 136 : undefined);

  return (
    <TouchableOpacity
      onPress={onPress}
      activeOpacity={0.9}
      accessibilityRole="button"
      accessibilityLabel={name}
      className="bg-card rounded-card overflow-hidden border border-line"
      style={cardWidth ? { width: cardWidth } : undefined}
    >
      <View style={{ width: '100%', aspectRatio: 1 }} className="bg-page">
        {imageUrl ? (
          <Image
            source={{ uri: imageUrl }}
            style={{ width: '100%', height: '100%' }}
            contentFit="cover"
          />
        ) : (
          <View className="w-full h-full items-center justify-center">
            <Ionicons name="image-outline" size={24} color={colors.ink4} />
          </View>
        )}
        {hasDiscount && (
          <View className="absolute top-1.5 left-1.5">
            <Badge variant="discount" text={`-${discountPct}%`} />
          </View>
        )}
        {outOfStock && (
          <View className="absolute top-1.5 right-1.5">
            <Badge variant="neutral" text="สินค้าหมด" />
          </View>
        )}
      </View>

      <View className="p-2.5">
        <Text className="text-small text-ink" numberOfLines={2} style={{ minHeight: 32 }}>
          {name}
        </Text>
        {!!shopName && (
          <Text className="text-caption text-ink-3 mt-0.5" numberOfLines={1}>
            {shopName}
          </Text>
        )}
        {hasRating && (
          <View
            className="flex-row items-center mt-0.5"
            accessibilityLabel={`คะแนนร้าน ${rating!.toFixed(1)} จาก 5 ดาว จาก ${ratingCount} รีวิว`}
          >
            <Ionicons name="star" size={10} color={colors.star} />
            <Text className="text-caption text-ink-3 ml-0.5">
              {rating!.toFixed(1)} ({ratingCount})
            </Text>
          </View>
        )}
        <View className="mt-1.5">
          <Price price={price} originalPrice={originalPrice} size="sm" />
        </View>
        <View className="flex-row items-center justify-between mt-1.5">
          <Text className="text-caption text-ink-3">
            {sold && sold > 0 ? `ขายแล้ว ${sold.toLocaleString('th-TH')}` : ''}
          </Text>
          {onAddToCart && (
            <TouchableOpacity
              onPress={onAddToCart}
              disabled={outOfStock}
              accessibilityRole="button"
              accessibilityLabel={`เลือกซื้อ ${name}`}
              className="bg-brand rounded-full items-center justify-center"
              style={{ width: 28, height: 28, opacity: outOfStock ? 0.4 : 1 }}
              hitSlop={{ top: 6, bottom: 6, left: 6, right: 6 }}
            >
              <Ionicons name="cart-outline" size={14} color={colors.card} />
            </TouchableOpacity>
          )}
        </View>
      </View>
    </TouchableOpacity>
  );
}

export default ProductCard;
