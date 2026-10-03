import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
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
import BottomNavigation from '../../../components/BottomNavigation';
import { useCart } from '../../../context/CartContext';
import { supabase } from '../../../lib/supabase';

const SCREEN_WIDTH = Dimensions.get('window').width;
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 8) / 2;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  price: number;
  image_url: string | null;
  stock?: number;
}

const SHOP_CATEGORIES = ['ทั้งหมด', 'ผัก', 'ผลไม้', 'สมุนไพร', 'ปุ๋ย/ดิน', 'เมล็ดพันธุ์'];

export default function PlookPintoShopScreen() {
  const router = useRouter();
  const { addItem } = useCart();
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [activeCategory, setActiveCategory] = useState('ทั้งหมด');
  const [followed, setFollowed] = useState(false);

  const handleAddToCart = (item: Product) => {
    const stock = typeof item.stock === 'number' ? item.stock : undefined;
    if (typeof stock === 'number' && stock <= 0) {
      Alert.alert('สินค้าหมด', 'ขออภัย สินค้านี้หมดสต็อกแล้ว');
      return;
    }
    const ok = addItem({
      product_id: item.id,
      name: item.name,
      price: Number(item.price),
      image_url: item.image_url,
      maxQty: stock,
    });
    if (!ok) {
      Alert.alert('สินค้าในสต็อกไม่พอ', 'คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว');
      return;
    }
    Alert.alert('เพิ่มลงตะกร้าแล้ว', item.name);
  };

  useEffect(() => {
    (async () => {
      const { data, error } = await supabase
        .from('v_products_with_shop')
        .select('id, name, price, image_url, sold, shop_name, stock')
        .eq('status', 'อนุมัติ')
        .order('is_promoted', { ascending: false })
        .order('sold', { ascending: false })
        .order('created_at', { ascending: false })
        .limit(20);
      if (!error && data) setProducts(data as unknown as Product[]);
      setLoading(false);
    })();
  }, []);

  return (
    <View className="flex-1 bg-[#f5f5f5]">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 20 }}>

        {/* ── Shop Banner ── */}
        <View style={{ position: 'relative', height: 160 }}>
          <Image
            source={{ uri: 'https://images.unsplash.com/photo-1416879595882-3373a0480b5b?w=800&q=80' }}
            style={{ width: SCREEN_WIDTH, height: 160 }}
            resizeMode="cover"
            className="bg-slate-200"
          />
          {/* Back button */}
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/home')}
            style={{
              position: 'absolute', top: 48, left: 16,
              backgroundColor: 'rgba(0,0,0,0.35)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <FontAwesome name="arrow-left" size={15} color="#fff" />
          </TouchableOpacity>
        </View>

        {/* ── Shop Info Card ── */}
        <View className="bg-white px-4 pt-4 pb-4">
          <View className="flex-row items-start">
            {/* Avatar */}
            <View style={{
              width: 64, height: 64, borderRadius: 32,
              backgroundColor: '#eaf4e2',
              alignItems: 'center', justifyContent: 'center',
              marginTop: -32,
            }}>
              <Text style={{ fontSize: 28 }}>🌱</Text>
            </View>

            <View className="flex-1 ml-3 mt-1">
              <Text className="font-ibm-bold text-slate-800 text-base">ปลูกปิ่นโต</Text>
              <Text className="font-ibm text-slate-400 text-xs mt-0.5">ร้านเกษตรออร์แกนิก ผักสด ผลไม้ ปลอดภัย</Text>
            </View>

            <TouchableOpacity
              onPress={() => setFollowed((f) => !f)}
              className="mt-1 px-4 py-1.5 rounded-xl"
              style={{ backgroundColor: followed ? '#f5f5f5' : '#5b8c4d' }}
            >
              <Text
                className="font-ibm text-xs"
                style={{ color: followed ? '#5b8c4d' : '#fff' }}
              >
                {followed ? 'ติดตามแล้ว' : '+ ติดตาม'}
              </Text>
            </TouchableOpacity>
          </View>

          {/* Stats row */}
          <View className="flex-row mt-4" style={{ gap: 0 }}>
            {[
              { label: 'สินค้า',   value: products.length || '—' },
              { label: 'ผู้ติดตาม', value: '1.2k' },
              { label: 'คะแนน',   value: '4.9 ⭐' },
              { label: 'ขายแล้ว', value: '3.4k' },
            ].map((stat, i) => (
              <View
                key={stat.label}
                className="flex-1 items-center"
                style={i < 3 ? { borderRightWidth: 1, borderRightColor: '#f0f0f0' } : {}}
              >
                <Text className="font-ibm-bold text-slate-800 text-sm">{stat.value}</Text>
                <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">{stat.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="h-2" />

        {/* ── Category Tabs ── */}
        <View className="bg-white">
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, paddingVertical: 10, gap: 8 }}
          >
            {SHOP_CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat}
                onPress={() => setActiveCategory(cat)}
                style={{
                  paddingHorizontal: 16,
                  paddingVertical: 6,
                  borderRadius: 999,
                  backgroundColor: activeCategory === cat ? '#5b8c4d' : '#f5f5f5',
                }}
              >
                <Text
                  style={{
                    fontFamily: 'IBM-Regular',
                    fontSize: 12,
                    color: activeCategory === cat ? '#fff' : '#64748b',
                  }}
                >
                  {cat}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View className="h-2" />

        {/* ── Product Grid ── */}
        <View className="bg-white px-4 pt-3 pb-4">
          <View className="flex-row items-center justify-between mb-3">
            <Text className="font-ibm-bold text-slate-800 text-sm">สินค้าทั้งหมด</Text>
            <Text className="font-ibm text-slate-400 text-xs">{products.length} รายการ</Text>
          </View>

          {loading ? (
            <View className="py-12 items-center">
              <ActivityIndicator size="small" color="#5b8c4d" />
            </View>
          ) : products.length === 0 ? (
            <View className="py-16 items-center">
              <Text className="font-ibm text-slate-400 text-sm">ยังไม่มีสินค้าในร้าน</Text>
            </View>
          ) : (
            <View className="flex-row flex-wrap justify-between">
              {products.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={{ width: CARD_WIDTH, marginBottom: 12 }}
                  activeOpacity={0.85}
                  onPress={() =>
                    router.push({
                      pathname: '/(tabs)/manage-shop/product',
                      params: {
                        id: String(item.id),
                        name: item.name,
                        price: String(item.price),
                        image_url: item.image_url,
                        shop_name: item.shop_name,
                      },
                    })
                  }
                >
                  {item.image_url ? (
                    <Image
                      source={{ uri: item.image_url }}
                      style={{ width: CARD_WIDTH, height: CARD_WIDTH, borderRadius: 10 }}
                      resizeMode="cover"
                      className="bg-slate-100"
                    />
                  ) : (
                    <View
                      style={{ width: CARD_WIDTH, height: CARD_WIDTH, borderRadius: 10 }}
                      className="bg-slate-100 items-center justify-center"
                    >
                      <FontAwesome name="image" size={20} color="#b1c2a3" />
                    </View>
                  )}
                  <View className="pt-2">
                    <Text className="font-ibm-bold text-slate-800 text-xs leading-4" numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text className="font-ibm text-slate-400 text-[10px] mt-0.5" numberOfLines={1}>
                      {item.shop_name}
                    </Text>
                    <View className="flex-row items-center justify-between mt-1.5">
                      <Text className="font-ibm-bold text-[#5b8c4d] text-sm">
                        ฿{Number(item.price).toLocaleString()}
                      </Text>
                      <TouchableOpacity
                        onPress={() => handleAddToCart(item)}
                        className="bg-[#f5f5f5] rounded-full w-6 h-6 items-center justify-center"
                      >
                        <FontAwesome name="plus" size={10} color="#5b8c4d" />
                      </TouchableOpacity>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>

      </ScrollView>
      <BottomNavigation />
    </View>
  );
}
