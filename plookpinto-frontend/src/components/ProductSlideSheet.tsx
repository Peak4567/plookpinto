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

const { height: SCREEN_HEIGHT } = Dimensions.get('window');

export interface ProductSlideSheetItem {
  id: number;
  name: string;
  shop_name: string;
  shop_id?: number | null;
  price: number;
  image_url: string | null;
  stock?: number;
}

interface ProductVariant {
  id: string;
  name: string;
  subtitle: string;
  priceMultiplier: number;
}

const DEFAULT_VARIANTS: ProductVariant[] = [
  { id: 'regular', name: 'ขนาดปกติ (1 กก. / 1 แพ็ค)', subtitle: 'ขนาดยอดนิยม เหมาะสำหรับ 1-2 คน', priceMultiplier: 1.0 },
  { id: 'small', name: 'ขนาดทดลอง (500 กรัม)', subtitle: 'ขนาดกะทัดรัด ทานสดวันต่อวัน', priceMultiplier: 0.65 },
  { id: 'large', name: 'ขนาดจุใจ (2 กิโลกรัม / เซ็ตคู่)', subtitle: 'คุ้มค่า สำหรับครอบครัวหรือปรุงอาหาร', priceMultiplier: 1.85 },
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

  useEffect(() => {
    if (visible) {
      setQty(1);
      setSelectedVariant(DEFAULT_VARIANTS[0]);
    }
  }, [visible, product]);

  if (!product) return null;

  const basePrice = Number(product.price) || 0;
  const currentUnitPrice = Math.round(basePrice * selectedVariant.priceMultiplier);
  const totalPrice = currentUnitPrice * qty;
  const maxStock = typeof product.stock === 'number' && product.stock > 0 ? product.stock : 99;

  return (
    <Modal
      visible={visible}
      animationType="slide"
      transparent
      onRequestClose={onClose}
    >
      <View className="flex-1 justify-end bg-black/50">
        {/* Backdrop touch to close */}
        <TouchableOpacity
          activeOpacity={1}
          onPress={onClose}
          className="flex-1"
        />

        <View
          style={{ maxHeight: SCREEN_HEIGHT * 0.88 }}
          className="bg-white rounded-t-3xl overflow-hidden shadow-2xl border-t border-slate-100"
        >
          {/* Drag Handle Bar */}
          <View className="items-center pt-2.5 pb-1">
            <View className="w-12 h-1.5 bg-slate-300 rounded-full" />
          </View>

          {/* Header Bar */}
          <View className="flex-row items-center justify-between px-5 pt-2 pb-3 border-b border-slate-100">
            <View className="flex-row items-center">
              <FontAwesome name="shopping-bag" size={15} color="#5b8c4d" />
              <Text className="font-ibm-bold text-slate-800 text-base ml-2">เลือกขนาดและจำนวนสินค้า</Text>
            </View>

            <TouchableOpacity
              onPress={onClose}
              className="w-8 h-8 rounded-full bg-slate-100 items-center justify-center active:bg-slate-200"
            >
              <FontAwesome name="times" size={14} color="#64748b" />
            </TouchableOpacity>
          </View>

          <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ padding: 20 }}>
            {/* Product Summary Preview */}
            <View className="flex-row bg-[#f8faf8] border border-slate-200/80 rounded-2xl p-3.5 mb-4">
              <View className="w-20 h-20 rounded-2xl bg-slate-100 overflow-hidden mr-3.5">
                {product.image_url ? (
                  <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
                ) : (
                  <View className="w-full h-full items-center justify-center bg-slate-100">
                    <FontAwesome name="image" size={24} color="#cbd5e1" />
                  </View>
                )}
              </View>

              <View className="flex-1 justify-between">
                <View>
                  <Text className="font-ibm-bold text-slate-800 text-sm" numberOfLines={2}>
                    {product.name}
                  </Text>
                  <View className="flex-row items-center mt-1">
                    <FontAwesome name="home" size={11} color="#94a3b8" />
                    <Text className="font-ibm text-slate-500 text-[11px] ml-1.5" numberOfLines={1}>
                      {product.shop_name || 'ร้านค้า PlookPinto'}
                    </Text>
                  </View>
                </View>

                <View className="flex-row items-baseline justify-between mt-1">
                  <View className="flex-row items-baseline">
                    <Text className="font-ibm-bold text-[#5b8c4d] text-lg">
                      ฿{currentUnitPrice.toLocaleString()}
                    </Text>
                    {selectedVariant.priceMultiplier !== 1 && (
                      <Text className="font-ibm text-slate-400 text-xs line-through ml-2">
                        ฿{basePrice.toLocaleString()}
                      </Text>
                    )}
                  </View>
                  <View className="bg-emerald-50 px-2 py-0.5 rounded-full border border-emerald-200">
                    <Text className="font-ibm-bold text-[10px] text-emerald-700">
                      คงเหลือ {maxStock} ชิ้น
                    </Text>
                  </View>
                </View>
              </View>
            </View>

            {/* Section 1: Choose Variant / Size */}
            <View className="mb-4">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="font-ibm-bold text-slate-800 text-xs">เลือกขนาด / รูปแบบบรรจุ</Text>
                <Text className="font-ibm text-slate-400 text-[11px]">เลือกตามความต้องการ</Text>
              </View>

              <View style={{ gap: 8 }}>
                {DEFAULT_VARIANTS.map((variant) => {
                  const isSelected = selectedVariant.id === variant.id;
                  const variantPrice = Math.round(basePrice * variant.priceMultiplier);
                  return (
                    <TouchableOpacity
                      key={variant.id}
                      onPress={() => setSelectedVariant(variant)}
                      activeOpacity={0.8}
                      className={`p-3 rounded-2xl border flex-row items-center justify-between ${
                        isSelected
                          ? 'border-[#5b8c4d] bg-[#f0f9eb]'
                          : 'border-slate-200 bg-white'
                      }`}
                    >
                      <View className="flex-row items-center flex-1 mr-2">
                        <View
                          className={`w-4 h-4 rounded-full border items-center justify-center mr-2.5 ${
                            isSelected ? 'border-[#5b8c4d] bg-[#5b8c4d]' : 'border-slate-300 bg-white'
                          }`}
                        >
                          {isSelected && <FontAwesome name="check" size={9} color="white" />}
                        </View>
                        <View className="flex-1">
                          <Text
                            className={`text-xs ${
                              isSelected ? 'font-ibm-bold text-slate-800' : 'font-ibm text-slate-700'
                            }`}
                          >
                            {variant.name}
                          </Text>
                          <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
                            {variant.subtitle}
                          </Text>
                        </View>
                      </View>

                      <Text
                        className={`text-xs ${
                          isSelected ? 'font-ibm-bold text-[#5b8c4d]' : 'font-ibm text-slate-600'
                        }`}
                      >
                        ฿{variantPrice.toLocaleString()}
                      </Text>
                    </TouchableOpacity>
                  );
                })}
              </View>
            </View>

            {/* Section 2: Quantity Stepper */}
            <View className="bg-white border border-slate-200 rounded-2xl p-4 mb-4">
              <View className="flex-row items-center justify-between">
                <View>
                  <Text className="font-ibm-bold text-slate-800 text-xs">จำนวนสินค้าที่ต้องการ</Text>
                  <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
                    สูงสุด {maxStock} ชิ้นตามสต็อกจริง
                  </Text>
                </View>

                <View className="flex-row items-center">
                  <TouchableOpacity
                    onPress={() => setQty((prev) => Math.max(prev - 1, 1))}
                    disabled={qty <= 1}
                    className={`w-9 h-9 rounded-xl items-center justify-center border ${
                      qty <= 1 ? 'border-slate-200 bg-slate-50 opacity-40' : 'border-slate-300 bg-white'
                    }`}
                  >
                    <FontAwesome name="minus" size={11} color="#5b8c4d" />
                  </TouchableOpacity>

                  <View className="w-12 items-center justify-center">
                    <Text className="font-ibm-bold text-slate-800 text-base">{qty}</Text>
                  </View>

                  <TouchableOpacity
                    onPress={() => setQty((prev) => Math.min(prev + 1, maxStock))}
                    disabled={qty >= maxStock}
                    className={`w-9 h-9 rounded-xl items-center justify-center border ${
                      qty >= maxStock ? 'border-slate-200 bg-slate-50 opacity-40' : 'border-slate-300 bg-white'
                    }`}
                  >
                    <FontAwesome name="plus" size={11} color="#5b8c4d" />
                  </TouchableOpacity>
                </View>
              </View>
            </View>

            {/* Section 3: Total Price Summary Card */}
            <View className="bg-slate-50 border border-slate-200/70 rounded-2xl p-4 mb-4">
              <View className="flex-row justify-between mb-1.5">
                <Text className="font-ibm text-slate-500 text-xs">ขนาด / ตัวเลือก</Text>
                <Text className="font-ibm-bold text-slate-700 text-xs">{selectedVariant.name}</Text>
              </View>
              <View className="flex-row justify-between mb-1.5">
                <Text className="font-ibm text-slate-500 text-xs">ราคาต่อหน่วย</Text>
                <Text className="font-ibm-bold text-slate-700 text-xs">฿{currentUnitPrice.toLocaleString()} / ชิ้น</Text>
              </View>
              <View className="flex-row justify-between mb-1.5">
                <Text className="font-ibm text-slate-500 text-xs">จำนวน</Text>
                <Text className="font-ibm-bold text-slate-700 text-xs">{qty} ชิ้น</Text>
              </View>
              <View className="flex-row justify-between items-center pt-2 mt-1 border-t border-slate-200">
                <Text className="font-ibm-bold text-slate-800 text-sm">ยอดรวมทั้งสิ้น</Text>
                <Text className="font-ibm-bold text-[#5b8c4d] text-2xl">฿{totalPrice.toLocaleString()}</Text>
              </View>
            </View>

            {/* Action Buttons */}
            <View className="flex-row mb-2" style={{ gap: 10 }}>
              <TouchableOpacity
                onPress={() => onAddToCart(product, qty, selectedVariant)}
                className="flex-1 py-3.5 rounded-2xl bg-white border border-[#5b8c4d] items-center flex-row justify-center active:bg-emerald-50"
              >
                <FontAwesome name="cart-plus" size={15} color="#5b8c4d" />
                <Text className="font-ibm-bold text-[#5b8c4d] text-sm ml-2">เพิ่มลงตะกร้า</Text>
              </TouchableOpacity>

              <TouchableOpacity
                onPress={() => onBuyNow(product, qty, selectedVariant)}
                className="flex-1 py-3.5 rounded-2xl bg-[#5b8c4d] items-center flex-row justify-center active:bg-[#4a733e] shadow-md shadow-emerald-700/20"
              >
                <FontAwesome name="bolt" size={15} color="white" />
                <Text className="font-ibm-bold text-white text-sm ml-2">ซื้อเลย / QR จ่าย</Text>
              </TouchableOpacity>
            </View>

            {/* View Full Product Details Link */}
            {onViewDetail && (
              <TouchableOpacity
                onPress={() => onViewDetail(product)}
                className="py-2.5 items-center flex-row justify-center"
              >
                <Text className="font-ibm text-xs text-slate-500">ดูหน้ารายละเอียดสินค้าแบบเต็ม →</Text>
              </TouchableOpacity>
            )}
          </ScrollView>
        </View>
      </View>
    </Modal>
  );
}
