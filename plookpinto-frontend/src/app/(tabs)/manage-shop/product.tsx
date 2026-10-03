import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { useCart } from '../../../context/CartContext';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

type AddToCartResult = { addedQty: number; blocked: boolean };

const SCREEN_WIDTH = Dimensions.get('window').width;

interface ProductData {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  shop_name: string | null;
  stock?: number;
}

export default function ProductDetailScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{
    id: string | string[];
    name: string | string[];
    price: string | string[];
    image_url: string | string[];
    shop_name: string | string[];
  }>();
  const { items: cartItems, addItem } = useCart();

  const id = firstParam(rawParams.id);
  const paramName = firstParam(rawParams.name);
  const paramPrice = firstParam(rawParams.price);
  const paramImage = firstParam(rawParams.image_url);
  const paramShopName = firstParam(rawParams.shop_name);

  const [qty, setQty] = useState(1);
  const [liked, setLiked] = useState(false);
  const [product, setProduct] = useState<ProductData | null>(
    paramName && paramPrice
      ? {
          id: Number(id) || 0,
          name: paramName,
          price: Number(paramPrice) || 0,
          image_url: paramImage || null,
          shop_name: paramShopName || null,
        }
      : null
  );
  const [isLoading, setIsLoading] = useState(!product);
  const [notFound, setNotFound] = useState(false);

  useEffect(() => {
    if (product || !id) {
      if (!product && !id) setNotFound(true);
      setIsLoading(false);
      return;
    }
    (async () => {
      setIsLoading(true);
      const { data, error } = await supabase
        .from('v_products_with_shop')
        .select('id, name, price, image_url, shop_name, stock')
        .eq('id', id)
        .maybeSingle();
      if (error || !data) {
        setNotFound(true);
      } else {
        setProduct({
          id: data.id,
          name: data.name,
          price: Number(data.price),
          image_url: data.image_url,
          shop_name: data.shop_name,
          stock: data.stock,
        });
      }
      setIsLoading(false);
    })();
  }, [id, product]);

  if (isLoading) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }

  if (notFound || !product) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-8">
        <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
        <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">ไม่พบสินค้า</Text>
        <TouchableOpacity onPress={() => router.back()} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
          <Text className="font-ibm-bold text-white text-sm">กลับ</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const price = product.price;
  const stock = typeof product.stock === 'number' ? product.stock : undefined;

  const handleAddToCart = (): AddToCartResult => {
    if (typeof stock === 'number' && stock <= 0) {
      Alert.alert('สินค้าหมด', 'ขออภัย สินค้านี้หมดสต็อกแล้ว');
      return { addedQty: 0, blocked: true };
    }

    if (typeof stock === 'number') {
      const alreadyInCart = cartItems.find((i) => i.product_id === product.id)?.qty ?? 0;
      const available = stock - alreadyInCart;
      if (qty > available) {
        Alert.alert(
          'สินค้าในสต็อกไม่พอ',
          available > 0
            ? `สินค้าในสต็อกไม่พอ (เพิ่มได้อีก ${available} ชิ้น)`
            : 'คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว'
        );
        return { addedQty: 0, blocked: true };
      }
    }

    let addedQty = 0;
    for (let i = 0; i < qty; i++) {
      const ok = addItem({
        product_id: product.id,
        name: product.name,
        price: product.price,
        image_url: product.image_url,
        maxQty: stock,
      });
      if (!ok) break;
      addedQty++;
    }
    return { addedQty, blocked: false };
  };

  return (
    <View className="flex-1 bg-white">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>

        {/* ── Product Image ── */}
        <View style={{ position: 'relative' }}>
          {product.image_url ? (
            <Image
              source={{ uri: product.image_url }}
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
              resizeMode="cover"
              className="bg-slate-100"
            />
          ) : (
            <View
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
              className="bg-slate-100 items-center justify-center"
            >
              <FontAwesome name="image" size={36} color="#b1c2a3" />
            </View>
          )}
          {/* Back */}
          <TouchableOpacity
            onPress={() => router.back()}
            style={{
              position: 'absolute', top: 48, left: 16,
              backgroundColor: 'rgba(0,0,0,0.3)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <FontAwesome name="arrow-left" size={15} color="#fff" />
          </TouchableOpacity>
          {/* Like */}
          <TouchableOpacity
            onPress={() => setLiked((l) => !l)}
            style={{
              position: 'absolute', top: 48, right: 16,
              backgroundColor: 'rgba(0,0,0,0.3)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <FontAwesome
              name={liked ? 'heart' : 'heart-o'}
              size={15}
              color={liked ? '#ef4444' : '#fff'}
            />
          </TouchableOpacity>
        </View>

        {/* ── Product Info ── */}
        <View className="px-4 pt-4 pb-3 bg-white">
          <Text className="font-ibm-bold text-slate-800 text-lg leading-6">{product.name}</Text>

          <View className="flex-row items-center justify-between mt-2">
            <Text className="font-ibm-bold text-[#5b8c4d] text-2xl">
              ฿{price.toLocaleString()}
            </Text>
            <View className="flex-row items-center" style={{ gap: 4 }}>
              <FontAwesome name="star" size={12} color="#f59e0b" />
              <Text className="font-ibm text-slate-500 text-xs">4.9  (234 รีวิว)</Text>
            </View>
          </View>

          {/* Tags */}
          <View className="flex-row mt-3" style={{ gap: 6 }}>
            {['ออร์แกนิก', 'ส่งฟรี', 'สินค้าสด'].map((tag) => (
              <View key={tag} className="bg-[#f5f5f5] rounded-full px-3 py-1">
                <Text className="font-ibm text-slate-500 text-[10px]">{tag}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="h-2 bg-[#f5f5f5]" />

        {/* ── Shop ── */}
        <TouchableOpacity
          onPress={() => router.back()}
          className="bg-white px-4 py-3 flex-row items-center"
        >
          <View className="w-9 h-9 rounded-full bg-[#eaf4e2] items-center justify-center mr-3">
            <Text style={{ fontSize: 16 }}>🌱</Text>
          </View>
          <View className="flex-1">
            <Text className="font-ibm-bold text-slate-700 text-sm">ปลูกปิ่นโต</Text>
            <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
              {product.shop_name}  ·  คะแนน 4.9 ⭐
            </Text>
          </View>
          <FontAwesome name="chevron-right" size={12} color="#94a3b8" />
        </TouchableOpacity>

        <View className="h-2 bg-[#f5f5f5]" />

        {/* ── Description ── */}
        <View className="bg-white px-4 py-4">
          <Text className="font-ibm-bold text-slate-800 text-sm mb-2">รายละเอียดสินค้า</Text>
          <Text className="font-ibm text-slate-500 text-sm leading-6">
            สินค้าเกษตรคุณภาพสูงจากร้านปลูกปิ่นโต คัดสรรจากเกษตรกรออร์แกนิกโดยตรง
            ปลอดสารพิษ ปลอดภัยสำหรับทุกคนในครอบครัว ส่งตรงถึงบ้านภายใน 1–2 วัน
          </Text>

          <View className="mt-4" style={{ gap: 8 }}>
            {[
              { icon: 'leaf',       text: 'ปลอดสารพิษ 100%' },
              { icon: 'truck',      text: 'จัดส่งภายใน 1–2 วัน' },
              { icon: 'refresh',    text: 'คืนสินค้าได้ภายใน 7 วัน' },
              { icon: 'check-circle', text: 'รับประกันความสด' },
            ].map((item) => (
              <View key={item.text} className="flex-row items-center">
                <FontAwesome name={item.icon as any} size={13} color="#5b8c4d" />
                <Text className="font-ibm text-slate-500 text-sm ml-3">{item.text}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="h-2 bg-[#f5f5f5]" />

        {/* ── Quantity ── */}
        <View className="bg-white px-4 py-4 flex-row items-center justify-between">
          <Text className="font-ibm-bold text-slate-700 text-sm">จำนวน</Text>
          <View className="flex-row items-center" style={{ gap: 16 }}>
            <TouchableOpacity
              onPress={() => setQty((q) => Math.max(1, q - 1))}
              className="w-8 h-8 rounded-full bg-[#f5f5f5] items-center justify-center"
            >
              <FontAwesome name="minus" size={11} color="#475569" />
            </TouchableOpacity>
            <Text className="font-ibm-bold text-slate-800 text-base w-6 text-center">{qty}</Text>
            <TouchableOpacity
              onPress={() => setQty((q) => q + 1)}
              className="w-8 h-8 rounded-full bg-[#f5f5f5] items-center justify-center"
            >
              <FontAwesome name="plus" size={11} color="#5b8c4d" />
            </TouchableOpacity>
          </View>
        </View>

      </ScrollView>

      {/* ── Bottom Action ── */}
      <View
        className="bg-white px-4 pt-3 pb-8 flex-row"
        style={{ gap: 10, borderTopWidth: 1, borderTopColor: '#f0f0f0' }}
      >
        <TouchableOpacity
          className="flex-1 py-3 rounded-xl bg-[#f5f5f5] items-center"
          onPress={() => {
            const { addedQty } = handleAddToCart();
            if (addedQty > 0) {
              Alert.alert('เพิ่มลงตะกร้าแล้ว', `${product.name} x${addedQty}`);
            }
          }}
        >
          <Text className="font-ibm-bold text-[#5b8c4d] text-sm">เพิ่มลงตะกร้า</Text>
        </TouchableOpacity>
        <TouchableOpacity
          className="flex-1 py-3 rounded-xl bg-[#5b8c4d] items-center"
          onPress={() => {
            const { addedQty } = handleAddToCart();
            if (addedQty >= qty) {
              router.push('/cart');
            }
          }}
        >
          <Text className="font-ibm-bold text-white text-sm">ซื้อเลย</Text>
        </TouchableOpacity>
      </View>
    </View>
  );
}
