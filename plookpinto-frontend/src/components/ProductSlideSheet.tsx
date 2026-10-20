import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { Alert, Image, Modal, Text, TouchableOpacity, View } from 'react-native';
import { useCart } from '../context/CartContext';
import { openProductDetail } from '../lib/navigation';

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

        <View className="bg-white rounded-t-3xl overflow-hidden">
          <View className="flex-row items-center justify-between px-4 pt-3 pb-2 border-b border-[#E8F5E9]">
            <View className="flex-row items-center flex-1 mr-3">
              <FontAwesome name="leaf" size={12} color="#2E7D32" />
              <Text className="font-ibm text-[#2E7D32] text-xs ml-1.5" numberOfLines={1}>
                {product.shop_name || 'ร้านค้า'}
              </Text>
            </View>
            <TouchableOpacity
              onPress={onClose}
              hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}
              accessibilityRole="button"
              accessibilityLabel="ปิด"
            >
              <FontAwesome name="times" size={18} color="#94a3b8" />
            </TouchableOpacity>
          </View>

          <View className="flex-row px-4 pt-4">
            <View className="w-24 h-24 rounded-xl bg-slate-100 overflow-hidden mr-3">
              {product.image_url ? (
                <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
              ) : (
                <View className="w-full h-full items-center justify-center">
                  <FontAwesome name="image" size={22} color="#b1c2a3" />
                </View>
              )}
            </View>
            <View className="flex-1">
              <Text className="font-ibm-bold text-slate-800 text-sm leading-5" numberOfLines={2}>
                {product.name}
              </Text>
              <View className="flex-row items-baseline mt-1.5" style={{ gap: 8 }}>
                <Text className="font-ibm-bold text-[#2E7D32] text-xl">฿{unitPrice.toLocaleString()}</Text>
                {hasSale && (
                  <Text className="font-ibm text-slate-400 text-xs" style={{ textDecorationLine: 'line-through' }}>
                    ฿{basePrice.toLocaleString()}
                  </Text>
                )}
              </View>
              {stock !== null && (
                <Text
                  className={`font-ibm text-xs mt-1 ${isOutOfStock ? 'text-red-500' : 'text-slate-500'}`}
                >
                  {isOutOfStock ? 'สินค้าหมด' : `คงเหลือ ${stock} ชิ้น`}
                </Text>
              )}
            </View>
          </View>

          <View className="flex-row items-center justify-between px-4 pt-5 pb-1">
            <Text className="font-ibm-bold text-slate-700 text-sm">จำนวน</Text>
            <View className="flex-row items-center" style={{ gap: 14 }}>
              <TouchableOpacity
                onPress={() => setQty((q) => Math.max(1, q - 1))}
                disabled={actionsDisabled || qty <= 1}
                accessibilityRole="button"
                accessibilityLabel="ลดจำนวน"
                className="w-8 h-8 rounded-full bg-[#E8F5E9] items-center justify-center"
                style={actionsDisabled || qty <= 1 ? { opacity: 0.4 } : undefined}
              >
                <FontAwesome name="minus" size={11} color="#2E7D32" />
              </TouchableOpacity>
              <Text className="font-ibm-bold text-slate-800 text-base w-8 text-center">{qty}</Text>
              <TouchableOpacity
                onPress={() => setQty((q) => Math.min(maxQty, q + 1))}
                disabled={actionsDisabled || qty >= maxQty}
                accessibilityRole="button"
                accessibilityLabel="เพิ่มจำนวน"
                className="w-8 h-8 rounded-full bg-[#E8F5E9] items-center justify-center"
                style={actionsDisabled || qty >= maxQty ? { opacity: 0.4 } : undefined}
              >
                <FontAwesome name="plus" size={11} color="#2E7D32" />
              </TouchableOpacity>
            </View>
          </View>
          {cartFull && (
            <Text className="font-ibm text-red-500 text-xs px-4 pt-2">
              คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว
            </Text>
          )}

          {!hideDetailLink && (
            <TouchableOpacity
              onPress={handleViewDetail}
              accessibilityRole="link"
              className="flex-row items-center px-4 pt-4"
            >
              <Text className="font-ibm text-[#2E7D32] text-xs mr-1">ดูรายละเอียดและรีวิวสินค้า</Text>
              <FontAwesome name="chevron-right" size={9} color="#2E7D32" />
            </TouchableOpacity>
          )}

          <View className="flex-row px-4 pt-4 pb-8" style={{ gap: 10 }}>
            <TouchableOpacity
              onPress={handleAddToCart}
              disabled={actionsDisabled}
              accessibilityRole="button"
              className="flex-1 py-3 rounded-xl bg-[#E8F5E9] border border-[#2E7D32] items-center flex-row justify-center"
              style={actionsDisabled ? { opacity: 0.5 } : undefined}
            >
              <FontAwesome name="cart-plus" size={15} color="#2E7D32" />
              <Text className="font-ibm-bold text-[#2E7D32] text-sm ml-2">เพิ่มลงตะกร้า</Text>
            </TouchableOpacity>
            <TouchableOpacity
              onPress={handleBuyNow}
              disabled={actionsDisabled}
              accessibilityRole="button"
              className="flex-1 py-3 rounded-xl bg-[#2E7D32] items-center"
              style={actionsDisabled ? { opacity: 0.5 } : undefined}
            >
              <Text className="font-ibm-bold text-white text-sm">{isOutOfStock ? 'สินค้าหมด' : 'ซื้อเลย'}</Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
