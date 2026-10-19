import { FontAwesome } from '@expo/vector-icons';
import React, { useEffect, useState } from 'react';
import {
  Dimensions,
  Image,
  Modal,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';

const { width: SCREEN_WIDTH, height: SCREEN_HEIGHT } = Dimensions.get('window');

export interface ProductSlideSheetItem {
  id: number;
  name: string;
  shop_name: string;
  shop_id?: number | null;
  shop_badge?: 'mall' | 'star' | 'regular';
  price: number;
  original_price?: number;
  discount_percent?: number;
  image_url: string | null;
  images?: string[];
  stock?: number;
  rating?: number;
  sold_count?: number;
}

interface ProductVariant {
  id: string;
  name: string;
  subtitle: string;
  priceMultiplier: number;
}

const DEFAULT_VARIANTS: ProductVariant[] = [
  { id: 'regular', name: 'ขนาดมาตรฐาน (1 แพ็ค / 1 กก.)', subtitle: 'ขนาดแนะนำ สดใหม่พอดีมื้อ', priceMultiplier: 1.0 },
  { id: 'small', name: 'ขนาดทดลอง (500 กรัม)', subtitle: 'ขนาดกะทัดรัด ทานวันต่อวัน', priceMultiplier: 0.65 },
  { id: 'large', name: 'เซ็ตสุดคุ้ม (2 กิโลกรัม / ชุดคู่)', subtitle: 'ประหยัดยิ่งขึ้น สำหรับครอบครัว', priceMultiplier: 1.85 },
];

interface ProductSlideSheetProps {
  visible: boolean;
  product: ProductSlideSheetItem | null;
  onClose: () => void;
  onAddToCart: (product: ProductSlideSheetItem, qty: number, variant: ProductVariant) => void;
  onBuyNow: (product: ProductSlideSheetItem, qty: number, variant: ProductVariant) => void;
  onViewDetail?: (product: ProductSlideSheetItem) => void;
}

export default function ProductSlideSheet({
  visible,
  product,
  onClose,
  onAddToCart,
  onBuyNow,
  onViewDetail,
}: ProductSlideSheetProps) {
  const [qty, setQty] = useState(1);
  const [selectedVariant, setSelectedVariant] = useState<ProductVariant>(DEFAULT_VARIANTS[0]);
  const [activeImageIndex, setActiveImageIndex] = useState(0);

  useEffect(() => {
    if (visible) {
      setQty(1);
      setSelectedVariant(DEFAULT_VARIANTS[0]);
      setActiveImageIndex(0);
    }
  }, [visible, product]);

  if (!product) return null;

  const basePrice = Number(product.price) || 0;
  const currentUnitPrice = Math.round(basePrice * selectedVariant.priceMultiplier);
  const totalPrice = currentUnitPrice * qty;
  const maxStock = typeof product.stock === 'number' ? product.stock : 99;

  // รวบรวมรูปภาพสินค้าทั้งหมด (ไม่จำกัดจำนวน)
  const imageList: string[] =
    Array.isArray(product.images) && product.images.length > 0
      ? product.images
      : product.image_url
      ? [product.image_url]
      : ['https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80'];

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View style={{ flex: 1, justifyContent: 'flex-end', backgroundColor: 'rgba(0,0,0,0.5)' }}>
        {/* Backdrop touch to close */}
        <TouchableOpacity
          activeOpacity={1}
          onPress={onClose}
          style={{ flex: 1 }}
        />

        <View
          style={{
            maxHeight: SCREEN_HEIGHT * 0.90,
            backgroundColor: '#ffffff',
            borderTopLeftRadius: 24,
            borderTopRightRadius: 24,
            overflow: 'hidden',
          }}
        >
          {/* Top Bar with Close Button */}
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            justifyContent: 'space-between',
            paddingHorizontal: 16,
            paddingTop: 12,
            paddingBottom: 8,
            borderBottomWidth: 1,
            borderBottomColor: '#f0f0f0',
          }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              {product.shop_badge === 'mall' ? (
                <View style={{ backgroundColor: '#EE4D2D', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginRight: 6 }}>
                  <Text style={{ color: '#fff', fontSize: 10, fontWeight: '500' }}>Mall</Text>
                </View>
              ) : (
                <View style={{ backgroundColor: '#2E7D32', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4, marginRight: 6 }}>
                  <Text style={{ color: '#fff', fontSize: 10, fontWeight: '400' }}>แนะนำ</Text>
                </View>
              )}
              <Text style={{ fontSize: 13, color: '#666', fontWeight: '400' }}>{product.shop_name}</Text>
            </View>
            <TouchableOpacity onPress={onClose} hitSlop={{ top: 10, bottom: 10, left: 10, right: 10 }}>
              <FontAwesome name="times" size={18} color="#999" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
            {/* Multi-Image Gallery Carousel (รองรับหลายรูปภาพ ไม่จำกัด) */}
            <View style={{ position: 'relative', width: '100%', height: 230, backgroundColor: '#f9f9f9' }}>
              <ScrollView
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                onMomentumScrollEnd={(e) => {
                  const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
                  setActiveImageIndex(idx);
                }}
              >
                {imageList.map((imgUrl, idx) => (
                  <View key={idx} style={{ width: SCREEN_WIDTH, height: 230 }}>
                    <Image
                      source={{ uri: imgUrl }}
                      style={{ width: '100%', height: '100%' }}
                      resizeMode="cover"
                    />
                  </View>
                ))}
              </ScrollView>

              {/* Image Counter Badge แบบ Shopee (เช่น 1/4) */}
              {imageList.length > 1 && (
                <View style={{
                  position: 'absolute',
                  bottom: 10,
                  right: 14,
                  backgroundColor: 'rgba(0,0,0,0.6)',
                  paddingHorizontal: 8,
                  paddingVertical: 3,
                  borderRadius: 12,
                }}>
                  <Text style={{ color: '#fff', fontSize: 11, fontWeight: '400' }}>
                    {activeImageIndex + 1}/{imageList.length}
                  </Text>
                </View>
              )}
            </View>

            {/* Price & Name Info (Shopee Style Clean Typography) */}
            <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10, borderBottomWidth: 1, borderBottomColor: '#f5f5f5' }}>
              <View style={{ flexDirection: 'row', alignItems: 'baseline', gap: 8 }}>
                <Text style={{ fontSize: 24, color: '#EE4D2D', fontWeight: '500' }}>
                  ฿{currentUnitPrice.toLocaleString()}
                </Text>
                {product.original_price && product.original_price > currentUnitPrice ? (
                  <Text style={{ fontSize: 14, color: '#999', textDecorationLine: 'line-through', fontWeight: '300' }}>
                    ฿{product.original_price.toLocaleString()}
                  </Text>
                ) : null}
                {product.discount_percent ? (
                  <View style={{ backgroundColor: '#FFF0ED', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 4 }}>
                    <Text style={{ fontSize: 11, color: '#EE4D2D', fontWeight: '400' }}>-{product.discount_percent}%</Text>
                  </View>
                ) : null}
              </View>

              <Text style={{ fontSize: 15, color: '#222', marginTop: 4, lineHeight: 22, fontWeight: '400' }}>
                {product.name}
              </Text>

              <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 8, gap: 14 }}>
                <Text style={{ fontSize: 12, color: '#777', fontWeight: '300' }}>
                  สต็อกคงเหลือ: <Text style={{ color: maxStock > 0 ? '#2E7D32' : '#EE4D2D', fontWeight: '400' }}>{maxStock} ชิ้น</Text>
                </Text>
                {product.sold_count ? (
                  <Text style={{ fontSize: 12, color: '#777', fontWeight: '300' }}>
                    ขายแล้ว {product.sold_count} ชิ้น
                  </Text>
                ) : null}
              </View>
            </View>

            {/* Variants Selection (Shopee Style Tag Chips) */}
            <View style={{ paddingHorizontal: 16, paddingTop: 14, paddingBottom: 10 }}>
              <Text style={{ fontSize: 13, color: '#555', marginBottom: 10, fontWeight: '400' }}>
                ตัวเลือกสินค้า / ขนาด
              </Text>
              <View style={{ flexDirection: 'row', flexWrap: 'wrap', gap: 8 }}>
                {DEFAULT_VARIANTS.map((v) => {
                  const isSelected = selectedVariant.id === v.id;
                  return (
                    <TouchableOpacity
                      key={v.id}
                      onPress={() => setSelectedVariant(v)}
                      style={{
                        paddingHorizontal: 14,
                        paddingVertical: 8,
                        borderRadius: 8,
                        backgroundColor: isSelected ? '#FFF5F1' : '#F7F7F7',
                        borderWidth: 1,
                        borderColor: isSelected ? '#EE4D2D' : '#E8E8E8',
                      }}
                    >
                      <Text style={{
                        fontSize: 13,
                        color: isSelected ? '#EE4D2D' : '#333',
                        fontWeight: isSelected ? '500' : '400',
                      }}>
                        {v.name}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Quantity Selector */}
            <View style={{
              flexDirection: 'row',
              alignItems: 'center',
              justifyContent: 'space-between',
              paddingHorizontal: 16,
              paddingTop: 10,
              paddingBottom: 16,
            }}>
              <Text style={{ fontSize: 13, color: '#555', fontWeight: '400' }}>จำนวน</Text>
              <View style={{ flexDirection: 'row', alignItems: 'center', borderWidth: 1, borderColor: '#e0e0e0', borderRadius: 6, overflow: 'hidden' }}>
                <TouchableOpacity
                  onPress={() => setQty((prev) => Math.max(1, prev - 1))}
                  disabled={qty <= 1}
                  style={{ width: 34, height: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fafafa' }}
                >
                  <FontAwesome name="minus" size={12} color={qty <= 1 ? '#ccc' : '#555'} />
                </TouchableOpacity>

                <View style={{ width: 44, height: 32, alignItems: 'center', justifyContent: 'center', borderLeftWidth: 1, borderRightWidth: 1, borderColor: '#e0e0e0' }}>
                  <Text style={{ fontSize: 14, color: '#222', fontWeight: '400' }}>{qty}</Text>
                </View>

                <TouchableOpacity
                  onPress={() => setQty((prev) => Math.min(maxStock, prev + 1))}
                  disabled={qty >= maxStock}
                  style={{ width: 34, height: 32, alignItems: 'center', justifyContent: 'center', backgroundColor: '#fafafa' }}
                >
                  <FontAwesome name="plus" size={12} color={qty >= maxStock ? '#ccc' : '#555'} />
                </TouchableOpacity>
              </View>
            </View>
          </ScrollView>

          {/* Action Footer: Add to Cart + Buy Now (Shopee Standard Bottom Action Bar) */}
          <View style={{
            flexDirection: 'row',
            alignItems: 'center',
            paddingHorizontal: 14,
            paddingVertical: 12,
            borderTopWidth: 1,
            borderTopColor: '#f0f0f0',
            backgroundColor: '#ffffff',
            gap: 10,
          }}>
            {/* View Full Detail Button */}
            {onViewDetail && (
              <TouchableOpacity
                onPress={() => onViewDetail(product)}
                style={{
                  paddingHorizontal: 12,
                  paddingVertical: 12,
                  borderRadius: 8,
                  borderWidth: 1,
                  borderColor: '#ddd',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FontAwesome name="eye" size={16} color="#666" />
              </TouchableOpacity>
            )}

            {/* Add to Cart Button */}
            <TouchableOpacity
              onPress={() => onAddToCart(product, qty, selectedVariant)}
              disabled={maxStock <= 0}
              style={{
                flex: 1,
                backgroundColor: '#FFF0ED',
                borderWidth: 1,
                borderColor: '#EE4D2D',
                paddingVertical: 12,
                borderRadius: 8,
                alignItems: 'center',
                justifyContent: 'center',
                flexDirection: 'row',
                gap: 6,
                opacity: maxStock <= 0 ? 0.5 : 1,
              }}
            >
              <FontAwesome name="cart-plus" size={16} color="#EE4D2D" />
              <Text style={{ color: '#EE4D2D', fontSize: 13, fontWeight: '400' }}>
                เพิ่มไปยังรถเข็น
              </Text>
            </TouchableOpacity>

            {/* Buy Now Button (เด้งไปหน้าซื้อสินค้าทันที) */}
            <TouchableOpacity
              onPress={() => onBuyNow(product, qty, selectedVariant)}
              disabled={maxStock <= 0}
              style={{
                flex: 1,
                backgroundColor: maxStock > 0 ? '#EE4D2D' : '#ccc',
                paddingVertical: 12,
                borderRadius: 8,
                alignItems: 'center',
                justifyContent: 'center',
              }}
            >
              <Text style={{ color: '#ffffff', fontSize: 14, fontWeight: '400' }}>
                {maxStock > 0 ? `ซื้อทันที (฿${totalPrice.toLocaleString()})` : 'สินค้าหมด'}
              </Text>
            </TouchableOpacity>
          </View>
        </View>
      </View>
    </Modal>
  );
}
