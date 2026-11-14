import { Ionicons } from '@expo/vector-icons';
import { Image } from 'expo-image';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Modal, Text, TouchableOpacity, View } from 'react-native';
import { useCart } from '../context/CartContext';
import { openProductDetail } from '../lib/navigation';
import { colors } from '../theme/tokens';
import { Button } from './ui/Button';
import { Price } from './ui/Price';

/** Row shape of `v_products_with_shop` (plus an optional `sale_price` when the caller has it). */
export interface ProductSlideSheetItem {
  id: number;
  name: string;
  price: number;
  sale_price?: number | null;
  image_url: string | null;
  stock?: number | null;
  shop_name?: string | null;
  shop_id?: number | null;
}

interface ProductSlideSheetProps {
  visible: boolean;
  product: ProductSlideSheetItem | null;
  onClose: () => void;
  /** Hide the "view details" link when the sheet is already shown on the product detail screen. */
  hideDetailLink?: boolean;
}

export default function ProductSlideSheet({ visible, product, onClose, hideDetailLink = false }: ProductSlideSheetProps) {
  const router = useRouter();
  const { items: cartItems, addItem } = useCart();
  const [qty, setQty] = useState(1);

  useEffect(() => {
    if (visible) setQty(1);
  }, [visible, product?.id]);

  if (!product) return null;

  const basePrice = Number(product.price) || 0;
  const salePrice = product.sale_price != null ? Number(product.sale_price) : null;
  const hasSale = salePrice !== null && salePrice > 0 && salePrice < basePrice;
  const unitPrice = hasSale ? (salePrice as number) : basePrice;

  const stock = typeof product.stock === 'number' ? product.stock : null;
  const inCart = cartItems.find((i) => i.product_id === product.id)?.qty ?? 0;
  const available = stock === null ? Infinity : Math.max(stock - inCart, 0);
  const isOutOfStock = stock !== null && stock <= 0;
  const cartFull = !isOutOfStock && available <= 0;
  const maxQty = Number.isFinite(available) ? available : 999;
  const actionsDisabled = isOutOfStock || cartFull;

  const addToCart = (): number => {
    if (qty > available) {
      Alert.alert(
        'สินค้าในสต็อกไม่พอ',
        available > 0
          ? `สินค้าในสต็อกไม่พอ (เพิ่มได้อีก ${available} ชิ้น)`
          : 'คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว'
      );
      return 0;
    }
    let addedQty = 0;
    for (let i = 0; i < qty; i++) {
      const ok = addItem({
        product_id: product.id,
        name: product.name,
        price: unitPrice,
        image_url: product.image_url,
        maxQty: stock ?? undefined,
      });
      if (!ok) break;
      addedQty++;
    }
    return addedQty;
  };

  const handleAddToCart = () => {
    const addedQty = addToCart();
    if (addedQty > 0) {
      onClose();
      Alert.alert('เพิ่มลงตะกร้าแล้ว', `${product.name} x${addedQty}`);
    }
  };

  const handleBuyNow = () => {
    const addedQty = addToCart();
    if (addedQty >= qty) {
      onClose();
      router.push('/cart');
    }
  };

  const handleViewDetail = () => {
    onClose();
    openProductDetail(router, {
      id: product.id,
      name: product.name,
      price: product.price,
      image_url: product.image_url,
      shop_name: product.shop_name,
    });
  };

  return (
    <Modal visible={visible} animationType="slide" transparent onRequestClose={onClose}>
      <View className="flex-1 justify-end" style={{ backgroundColor: 'rgba(0,0,0,0.5)' }}>
        <TouchableOpacity
          activeOpacity={1}
          onPress={onClose}
          accessibilityRole="button"
          accessibilityLabel="ปิด"
          style={{ flex: 1 }}
        />

        <View className="bg-card rounded-t-sheet overflow-hidden">
          <View className="flex-row items-center justify-between px-4 pt-3 pb-2 border-b border-line">
            <View className="flex-row items-center flex-1 mr-3">
              <Ionicons name="leaf-outline" size={14} color={colors.brand} />
              <Text className="text-small text-brand ml-1.5" numberOfLines={1}>
                {product.shop_name || 'ร้านค้า'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="ปิด"
            >
              <Ionicons name="close" size={20} color={colors.ink4} />
            </TouchableOpacity>
          </View>

          <View className="flex-row px-4 pt-4">
            <View className="w-24 h-24 rounded-card bg-page overflow-hidden mr-3">
              {product.image_url ? (
                <Image source={{ uri: product.image_url }} style={{ width: '100%', height: '100%' }} contentFit="cover" />
              ) : (
                <View className="w-full h-full items-center justify-center">
                  <Ionicons name="image-outline" size={22} color={colors.ink4} />
                </View>
              )}
            </View>
            <View className="flex-1">
              <Text className="text-body text-ink" numberOfLines={2} style={{ fontFamily: 'Kanit-Medium' }}>
                {product.name}
              </Text>
              <View className="mt-1.5">
                <Price price={unitPrice} originalPrice={hasSale ? basePrice : undefined} size="md" />
              </View>
              {stock !== null && (
                <Text className={`text-small mt-1 ${isOutOfStock ? 'text-sale' : 'text-ink-3'}`}>
                  {isOutOfStock ? 'สินค้าหมด' : `คงเหลือ ${stock} ชิ้น`}
                </Text>
              )}
            </View>
          </View>

          <View className="flex-row items-center justify-between px-4 pt-5 pb-1">
            <Text className="text-body text-ink-2" style={{ fontFamily: 'Kanit-Medium' }}>จำนวน</Text>
            <View className="flex-row items-center" style={{ gap: 14 }}>
              <TouchableOpacity
                onPress={() => setQty((q) => Math.max(1, q - 1))}
                disabled={actionsDisabled || qty <= 1}
                accessibilityRole="button"
                accessibilityLabel="ลดจำนวน"
                className="w-8 h-8 rounded-full bg-brand-soft items-center justify-center"
                style={actionsDisabled || qty <= 1 ? { opacity: 0.4 } : undefined}
              >
                <Ionicons name="remove" size={14} color={colors.brand} />
              </TouchableOpacity>
              <Text className="text-title text-ink w-8 text-center" style={{ fontFamily: 'Kanit-Medium' }}>{qty}</Text>
              <TouchableOpacity
                onPress={() => setQty((q) => Math.min(maxQty, q + 1))}
                disabled={actionsDisabled || qty >= maxQty}
                accessibilityRole="button"
                accessibilityLabel="เพิ่มจำนวน"
                className="w-8 h-8 rounded-full bg-brand-soft items-center justify-center"
                style={actionsDisabled || qty >= maxQty ? { opacity: 0.4 } : undefined}
              >
                <Ionicons name="add" size={14} color={colors.brand} />
              </TouchableOpacity>
            </View>
          </View>
          {cartFull && (
            <Text className="text-small text-sale px-4 pt-2">
              คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว
            </Text>
          )}

          {!hideDetailLink && (
            <TouchableOpacity
              onPress={handleViewDetail}
              accessibilityRole="link"
              className="flex-row items-center px-4 pt-4"
            >
              <Text className="text-small text-brand mr-1">ดูรายละเอียดและรีวิวสินค้า</Text>
              <Ionicons name="chevron-forward" size={12} color={colors.brand} />
            </TouchableOpacity>
          )}

          <View className="flex-row px-4 pt-4 pb-8" style={{ gap: 10 }}>
            <View className="flex-1">
              <Button
                label="เพิ่มลงตะกร้า"
                onPress={handleAddToCart}
                disabled={actionsDisabled}
                variant="secondary"
                icon={<Ionicons name="cart-outline" size={16} color={colors.brand} />}
                fullWidth
              />
            </View>
            <View className="flex-1">
              <Button
                label={isOutOfStock ? 'สินค้าหมด' : 'ซื้อเลย'}
                onPress={handleBuyNow}
                disabled={actionsDisabled}
                variant="primary"
                fullWidth
              />
            </View>
          </View>
        </View>
      </View>
    </Modal>
  );
}
