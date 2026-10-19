import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  FlatList,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import Header from '../../../components/Header';
import ProductSlideSheet, { ProductSlideSheetItem } from '../../../components/ProductSlideSheet';
import PurchaseModal from '../../../components/PurchaseModal';
import { useCart } from '../../../context/CartContext';
import { getShopRatings } from '../../../lib/api/reviews';
import { openProductDetail } from '../../../lib/navigation';
import { getPublicSettings } from '../../../lib/settings';
import { supabase } from '../../../lib/supabase';

const SCREEN_WIDTH = Dimensions.get('window').width;
const BANNER_WIDTH = SCREEN_WIDTH;
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 8) / 2;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  shop_id: number | null;
  price: number;
  image_url: string | null;
}

interface ShopRatingInfo {
  avg: number | null;
  count: number;
}

interface Ad {
  id: number;
  image_url: string;
}

const MOCK_ADS: Ad[] = [
  { id: 1, image_url: 'https://images.unsplash.com/photo-1592417817098-8f3d6eb19675?w=800&q=80' },
  { id: 2, image_url: 'https://images.unsplash.com/photo-1615678815958-5910c6811c25?w=800&q=80' },
  { id: 3, image_url: 'https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?w=800&q=80' },
];

const QUICK_ICONS = [
  { icon: 'tags',        label: 'ดีลเด็ด',  route: '/(tabs)/promotions' },
  { icon: 'truck',       label: 'ส่งฟรี',    route: '/(tabs)/search' },
  { icon: 'leaf',        label: 'สินค้าสด',  route: '/(tabs)/search' },
  { icon: 'play-circle', label: 'วิดีโอ',    route: '/(tabs)/video' },
  { icon: 'th-large',   label: 'หมวดหมู่',  route: '/(tabs)/search' },
];

const CATEGORIES = [
  { icon: 'leaf',            label: 'ผัก' },
  { icon: 'lemon-o',         label: 'ผลไม้' },
  { icon: 'shopping-basket', label: 'ธัญพืช' },
  { icon: 'flask',           label: 'สมุนไพร' },
  { icon: 'tint',            label: 'ไข่/นม' },
  { icon: 'pagelines',       label: 'ต้นกล้า' },
  { icon: 'recycle',         label: 'ปุ๋ย' },
  { icon: 'wrench',          label: 'เครื่องมือ' },
  { icon: 'archive',         label: 'แปรรูป' },
  { icon: 'th-large',        label: 'อื่นๆ' },
] as const;

// Placeholder shop cards (no shop_id). They carry no rating: ratings shown in the app are real only
// (get_shop_ratings, shown on product cards when count > 0).
const MOCK_SHOPS = [
  { id: 1, name: 'สวนผักอินทรีย์', sold: '2.1k', image: 'https://images.unsplash.com/photo-1416879595882-3373a0480b5b?w=200&q=80' },
  { id: 2, name: 'ไร่ข้าวทอง',     sold: '1.8k', image: 'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=200&q=80' },
  { id: 3, name: 'สวนผลไม้ไทย',   sold: '3.2k', image: 'https://images.unsplash.com/photo-1474564862817-1704ac24f27e?w=200&q=80' },
  { id: 4, name: 'ฟาร์มสมุนไพร',  sold: '980',  image: 'https://images.unsplash.com/photo-1463936575829-25148e1db1b8?w=200&q=80' },
];

const MOCK_POPULAR_PRODUCTS: Product[] = [
  { id: 14, name: 'มะม่วงแก้วขมิ้น', shop_name: 'ร้านข้าวแกงต้นมะยมเจ้าเก่า ซอยเรวดี 14 (ซ.รัตนาธิเบศร์ 3)', shop_id: 6, price: 45, image_url: 'https://images.unsplash.com/photo-1553279768-865429fa0078?w=400&q=80' },
  { id: 13, name: 'มะม่วงพันธุ์อกร่อง', shop_name: 'ร้านข้าวแกงต้นมะยมเจ้าเก่า ซอยเรวดี 14 (ซ.รัตนาธิเบศร์ 3)', shop_id: 6, price: 60, image_url: 'https://images.unsplash.com/photo-1605027990121-3b176ba1f4b1?w=400&q=80' },
  { id: 16, name: 'มะม่วงน้ำดอกไม้สุก หอม พร้อมทาน', shop_name: 'ร้านข้าวแกงต้นมะยมเจ้าเก่า ซอยเรวดี 14 (ซ.รัตนาธิเบศร์ 3)', shop_id: 6, price: 50, image_url: 'https://images.unsplash.com/photo-1591073113125-e46713c829ed?w=400&q=80' },
  { id: 7, name: 'ข้าวหอมมะลิแท้ ถุง 5 กก.', shop_name: 'ไร่ข้าวทอง', shop_id: 2, price: 220, image_url: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=400&q=80' },
  { id: 9, name: 'ไข่ไก่ออร์แกนิก แผง 30 ฟอง', shop_name: 'สวนผักอินทรีย์ของพีค', shop_id: 2, price: 120, image_url: 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=400&q=80' },
  { id: 5, name: 'ผักคะน้าออร์แกนิก มัดละ 300 กรัม', shop_name: 'สวนผักอินทรีย์ของพีค', shop_id: 2, price: 45, image_url: 'https://images.unsplash.com/photo-1568584711075-3d021a7c3ca3?w=400&q=80' },
];

function useCountdown() {
  const [time, setTime] = useState({ h: 5, m: 59, s: 59 });
  useEffect(() => {
    const id = setInterval(() => {
      setTime((prev) => {
        let { h, m, s } = prev;
        s--;
        if (s < 0) { s = 59; m--; }
        if (m < 0) { m = 59; h--; }
        if (h < 0) { h = 5; m = 59; s = 59; }
        return { h, m, s };
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const pad = (n: number) => String(n).padStart(2, '0');
  return `${pad(time.h)}:${pad(time.m)}:${pad(time.s)}`;
}

function SectionHeader({ title, onPress }: { title: string; onPress?: () => void }) {
  return (
    <View className="flex-row items-center justify-between px-4 pt-4 pb-2">
      <Text className="font-ibm-bold text-slate-800 text-sm">{title}</Text>
      {onPress && (
        <TouchableOpacity onPress={onPress} className="flex-row items-center">
          <Text className="font-ibm text-slate-400 text-xs mr-1">ดูทั้งหมด</Text>
          <FontAwesome name="chevron-right" size={10} color="#94a3b8" />
        </TouchableOpacity>
      )}
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const { addItem } = useCart();
  const [popularProducts, setPopularProducts] = useState<Product[]>([]);
  const [shopRatings, setShopRatings] = useState<Record<number, ShopRatingInfo>>({});
  const [aiEnabled, setAiEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ads, setAds] = useState<Ad[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const bannerRef = useRef<FlatList<Ad>>(null);
  const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdown = useCountdown();

  useEffect(() => {
    const fetchProducts = async () => {
      try {
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, image_url, sold, shop_name')
          .eq('status', 'อนุมัติ')
          .order('is_promoted', { ascending: false })
          .order('sold', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(20);
        if (!error && Array.isArray(data) && data.length > 0) {
          const rows = data as unknown as Product[];
          // Map shop_id via shops table by shop_name so ratings can resolve
          const shopNames = Array.from(new Set(rows.map((r) => r.shop_name).filter(Boolean)));
          const shopIdMap: Record<string, number> = {};
          if (shopNames.length > 0) {
            try {
              const { data: shops } = await supabase
                .from('shops')
                .select('id, shop_name')
                .in('shop_name', shopNames);
              if (shops) {
                for (const s of shops) {
                  if (s.shop_name) shopIdMap[s.shop_name] = s.id;
                }
              }
            } catch {}
          }
          const productsWithShopId = rows.map((r) => ({
            ...r,
            shop_id: r.shop_id ?? (r.shop_name ? shopIdMap[r.shop_name] ?? null : null),
          }));
          setPopularProducts(productsWithShopId);
          const shopIds = Array.from(
            new Set(productsWithShopId.map((r) => r.shop_id).filter((id): id is number => typeof id === 'number'))
          );
          if (shopIds.length > 0) {
            getShopRatings(shopIds)
              .then((list) => {
                const next: Record<number, ShopRatingInfo> = {};
                for (const r of list) next[r.shop_id] = { avg: r.avg_rating, count: r.count };
                setShopRatings(next);
              })
              .catch(() => setShopRatings({}));
          }
        } else {
          setPopularProducts(MOCK_POPULAR_PRODUCTS);
        }
      } catch {
        setPopularProducts(MOCK_POPULAR_PRODUCTS);
      } finally {
        setLoading(false);
      }
    };
    getPublicSettings()
      .then((s) => setAiEnabled(!!s?.ai_chat_enabled))
      .catch(() => setAiEnabled(false));
    const fetchAds = async () => {
      try {
        const { data, error } = await supabase
          .from('home_banners')
          .select('id, image_url')
          .eq('is_active', true);
        if (!error && Array.isArray(data) && data.length > 0) setAds(data as Ad[]);
        else setAds(MOCK_ADS);
      } catch { setAds(MOCK_ADS); }
    };
    fetchProducts();
    fetchAds();
  }, []);

  useEffect(() => {
    if (ads.length <= 1) return;
    autoScrollRef.current = setInterval(() => {
      setCurrentAdIndex((prev) => {
        const next = (prev + 1) % ads.length;
        bannerRef.current?.scrollToIndex({ index: next, animated: true });
        return next;
      });
    }, 3000);
    return () => { if (autoScrollRef.current) clearInterval(autoScrollRef.current); };
  }, [ads]);

  const [selectedSlideProduct, setSelectedSlideProduct] = useState<Product | null>(null);
  const [isSlideSheetVisible, setIsSlideSheetVisible] = useState(false);
  const [purchaseModalProduct, setPurchaseModalProduct] = useState<any>(null);
  const [purchaseModalQty, setPurchaseModalQty] = useState(1);
  const [isPurchaseModalVisible, setIsPurchaseModalVisible] = useState(false);

  const handleOpenSlideSheet = (item: Product) => {
    setSelectedSlideProduct(item);
    setIsSlideSheetVisible(true);
  };

  const handleSlideAddToCart = (item: ProductSlideSheetItem, qty: number, variant: any) => {
    const finalPrice = Math.round(item.price * (variant?.priceMultiplier ?? 1));
    const variantName = variant?.name ? `${item.name} (${variant.name})` : item.name;
    addItem({
      product_id: item.id,
      name: variantName,
      price: finalPrice,
      image_url: item.image_url,
    });
    Alert.alert('เพิ่มลงตะกร้าแล้ว', `${variantName} จำนวน ${qty} ชิ้น รวม ฿${(finalPrice * qty).toLocaleString()}`);
  };

  const handleSlideBuyNow = (item: ProductSlideSheetItem, qty: number, variant: any) => {
    setIsSlideSheetVisible(false);
    const finalPrice = Math.round(item.price * (variant?.priceMultiplier ?? 1));
    const variantName = variant?.name ? `${item.name} (${variant.name})` : item.name;
    setPurchaseModalProduct({
      id: item.id,
      name: variantName,
      price: finalPrice,
      image_url: item.image_url,
      shop_name: item.shop_name,
      stock: item.stock ?? 99,
    });
    setPurchaseModalQty(qty);
    setIsPurchaseModalVisible(true);
  };

  const handleSlideViewDetail = (item: ProductSlideSheetItem) => {
    setIsSlideSheetVisible(false);
    openProductDetail(router, item as Product);
  };

  const handleAddToCart = (item: Product) => {
    handleOpenSlideSheet(item);
  };

  return (
    <View className="flex-1 bg-[#f5f5f5]">
      <Header />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 16 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Banner ── */}
        <View style={{ height: 160 }}>
          {ads.length === 0 ? (
            <View className="flex-1 items-center justify-center bg-slate-100">
              <ActivityIndicator size="small" color="#5b8c4d" />
            </View>
          ) : (
            <>
              <FlatList
                ref={bannerRef}
                data={ads}
                keyExtractor={(item) => String(item.id)}
                horizontal
                pagingEnabled
                showsHorizontalScrollIndicator={false}
                getItemLayout={(_, index) => ({
                  length: BANNER_WIDTH,
                  offset: BANNER_WIDTH * index,
                  index,
                })}
                onMomentumScrollEnd={(e) => {
                  const index = Math.round(e.nativeEvent.contentOffset.x / BANNER_WIDTH);
                  setCurrentAdIndex(index);
                }}
                renderItem={({ item }) => (
                  <Image
                    source={{ uri: item.image_url }}
                    style={{ width: BANNER_WIDTH, height: 160 }}
                    resizeMode="cover"
                  />
                )}
              />
              {ads.length > 1 && (
                <View style={{
                  position: 'absolute', bottom: 8, left: 0, right: 0,
                  flexDirection: 'row', justifyContent: 'center', gap: 5,
                }}>
                  {ads.map((_, i) => (
                    <View key={i} style={{
                      width: i === currentAdIndex ? 16 : 5,
                      height: 5, borderRadius: 3,
                      backgroundColor: i === currentAdIndex ? '#fff' : 'rgba(255,255,255,0.5)',
                    }} />
                  ))}
                </View>
              )}
            </>
          )}
        </View>

        {/* ── Quick Icons ── */}
        <View className="bg-white px-4 py-3 flex-row justify-between">
          {QUICK_ICONS.map((item) => (
            <TouchableOpacity
              key={item.label}
              className="items-center"
              style={{ width: (SCREEN_WIDTH - 32) / 5 }}
              onPress={() => item.route && router.push(item.route as any)}
            >
              <View className="mb-1">
                <FontAwesome name={item.icon as any} size={18} color="#5b8c4d" />
              </View>
              <Text className="font-ibm text-slate-500" style={{ fontSize: 10 }}>{item.label}</Text>
            </TouchableOpacity>
          ))}
        </View>

        {aiEnabled && (
          <TouchableOpacity
            onPress={() => router.push('/(tabs)/ai-chat' as any)}
            accessibilityRole="button"
            accessibilityLabel="ถามผู้ช่วย AI ซื้อของ"
            activeOpacity={0.85}
            className="bg-white px-4 pb-3"
          >
            <View className="flex-row items-center bg-[#f1f7ee] border border-[#c9dcc0] rounded-xl px-3.5 py-2.5">
              <View className="w-8 h-8 rounded-full bg-white items-center justify-center">
                <FontAwesome name="magic" size={14} color="#5b8c4d" />
              </View>
              <View className="flex-1 ml-3">
                <Text className="font-ibm-bold text-slate-800 text-xs">ถามผู้ช่วย AI ซื้อของ</Text>
                <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">ค้นหาสินค้าและร้านค้าด้วยการพิมพ์ถาม</Text>
              </View>
              <FontAwesome name="chevron-right" size={10} color="#94a3b8" />
            </View>
          </TouchableOpacity>
        )}

        <View className="h-2" />

        {/* ── Flash Deal ── */}
        <View className="bg-white">
          <View className="flex-row items-center px-4 pt-3 pb-2">
            <Text className="font-ibm-bold text-slate-800 text-sm mr-2">⚡ ดีลสุดปัง</Text>
            <View className="bg-slate-800 rounded px-2 py-0.5">
              <Text className="font-ibm text-white text-xs">{countdown}</Text>
            </View>
            <TouchableOpacity className="ml-auto flex-row items-center">
              <Text className="font-ibm text-slate-400 text-xs mr-1">ดูทั้งหมด</Text>
              <FontAwesome name="chevron-right" size={10} color="#94a3b8" />
            </TouchableOpacity>
          </View>

          {loading ? (
            <View className="py-6 items-center">
              <ActivityIndicator size="small" color="#5b8c4d" />
            </View>
          ) : (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 14, gap: 10 }}
            >
              {popularProducts.slice(0, 6).map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={{ width: 90 }}
                  onPress={() => openProductDetail(router, item)}
                >
                  {item.image_url ? (
                    <Image
                      source={{ uri: item.image_url }}
                      style={{ width: 90, height: 90, borderRadius: 8 }}
                      resizeMode="cover"
                      className="bg-slate-100"
                    />
                  ) : (
                    <View style={{ width: 90, height: 90, borderRadius: 8 }} className="bg-slate-100 items-center justify-center">
                      <FontAwesome name="image" size={18} color="#b1c2a3" />
                    </View>
                  )}
                  <Text className="font-ibm-bold text-[#5b8c4d] text-xs mt-1">
                    ฿{Number(item.price).toLocaleString()}
                  </Text>
                  <Text className="font-ibm text-slate-400 text-[9px]" numberOfLines={1}>
                    {item.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        <View className="h-2" />

        {/* ── Categories ── */}
        <View className="bg-white pb-2.5">
          <SectionHeader
            title="หมวดหมู่สินค้า"
            onPress={() => router.push('/(tabs)/search' as any)}
          />
          <View className="flex-row flex-wrap justify-between px-4 mt-1">
            {CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat.label}
                activeOpacity={0.7}
                onPress={() => router.push({ pathname: '/search/results', params: { q: cat.label } })}
                className="items-center mb-3"
                style={{ width: (SCREEN_WIDTH - 32) / 5 }}
              >
                <View
                  style={{ width: 46, height: 46 }}
                  className="rounded-2xl bg-[#f2f7ef] border border-[#d8e8ce] items-center justify-center mb-1.5"
                >
                  <FontAwesome name={cat.icon as any} size={20} color="#5b8c4d" />
                </View>
                <Text
                  className="font-ibm-bold text-slate-700 text-center"
                  style={{ fontSize: 11 }}
                  numberOfLines={1}
                >
                  {cat.label}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View className="h-2" />

        {/* ── Vouchers ── */}
        <View className="bg-white px-4 py-3">
          <SectionHeader title="คูปองของฉัน" />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ gap: 8, paddingBottom: 4 }}
          >
            {[
              { label: 'ส่วนลด 20%',   sub: 'ขั้นต่ำ ฿199' },
              { label: 'ซื้อ 2 แถม 1', sub: 'สินค้าเกษตร' },
              { label: 'คะแนน 2×',     sub: 'สมาชิกใหม่' },
              { label: 'ส่งฟรี',        sub: 'ไม่มีขั้นต่ำ' },
            ].map((v) => (
              <View
                key={v.label}
                className="bg-[#f5f5f5] rounded-xl py-2.5 px-4"
                style={{ minWidth: 110 }}
              >
                <Text className="font-ibm-bold text-slate-800 text-xs">{v.label}</Text>
                <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">{v.sub}</Text>
                <TouchableOpacity className="mt-2">
                  <Text className="font-ibm text-[#5b8c4d] text-[10px]">รับสิทธิ์ →</Text>
                </TouchableOpacity>
              </View>
            ))}
          </ScrollView>
        </View>

        <View className="h-2" />

        {/* ── Recommended Shops ── */}
        <View className="bg-white">
          <SectionHeader title="ร้านค้าแนะนำ" onPress={() => {}} />
          <ScrollView
            horizontal
            showsHorizontalScrollIndicator={false}
            contentContainerStyle={{ paddingHorizontal: 16, paddingBottom: 14, gap: 12 }}
          >
            {MOCK_SHOPS.map((shop) => (
              <TouchableOpacity key={shop.id} className="items-center" style={{ width: 72 }}>
                <Image
                  source={{ uri: shop.image }}
                  style={{ width: 60, height: 60, borderRadius: 30 }}
                  resizeMode="cover"
                  className="bg-slate-100"
                />
                <Text className="font-ibm-bold text-slate-700 text-[10px] mt-1.5 text-center" numberOfLines={1}>
                  {shop.name}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View className="h-2" />

        {/* ── Popular Products ── */}
        <View className="bg-white px-4 pt-1 pb-4">
          <SectionHeader title="สินค้ายอดนิยม" onPress={() => router.push('/(tabs)/search' as any)} />

          {loading ? (
            <View className="py-6 items-center">
              <ActivityIndicator size="small" color="#5b8c4d" />
            </View>
          ) : (
            <View className="flex-row flex-wrap justify-between">
              {popularProducts.map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={{ width: CARD_WIDTH, marginBottom: 12 }}
                  activeOpacity={0.85}
                  onPress={() => handleOpenSlideSheet(item)}
                >
                  {item.image_url ? (
                    <Image
                      source={{ uri: item.image_url }}
                      style={{ width: CARD_WIDTH, height: CARD_WIDTH * 0.85, borderRadius: 8 }}
                      resizeMode="cover"
                      className="bg-slate-100"
                    />
                  ) : (
                    <View
                      style={{ width: CARD_WIDTH, height: CARD_WIDTH * 0.85, borderRadius: 8 }}
                      className="bg-slate-100 items-center justify-center"
                    >
                      <FontAwesome name="image" size={20} color="#b1c2a3" />
                    </View>
                  )}
                  <View className="pt-1.5">
                    <Text className="font-ibm-bold text-slate-800 text-xs leading-4" numberOfLines={2}>
                      {item.name}
                    </Text>
                    <Text className="font-ibm text-slate-400 text-[10px] mt-0.5" numberOfLines={1}>
                      {item.shop_name}
                    </Text>
                    {(() => {
                      const r = item.shop_id != null ? shopRatings[item.shop_id] : undefined;
                      if (!r || r.count <= 0 || r.avg === null) return null;
                      return (
                        <View className="flex-row items-center mt-0.5" accessibilityLabel={`คะแนนร้าน ${r.avg.toFixed(1)} จาก 5 ดาว จาก ${r.count} รีวิว`}>
                          <FontAwesome name="star" size={9} color="#f59e0b" />
                          <Text className="font-ibm text-slate-500 text-[10px] ml-0.5">
                            {r.avg.toFixed(1)} ({r.count})
                          </Text>
                        </View>
                      );
                    })()}
                    <View className="flex-row items-center justify-between mt-1">
                      <Text className="font-ibm-bold text-[#5b8c4d] text-sm">
                        ฿{Number(item.price).toLocaleString()}
                      </Text>
                      <TouchableOpacity
                        onPress={() => handleOpenSlideSheet(item)}
                        className="bg-[#eaf4e2] rounded-full w-6 h-6 items-center justify-center"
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

      {/* ── Slide Sheet Menu for Popular Products ── */}
      <ProductSlideSheet
        visible={isSlideSheetVisible}
        product={selectedSlideProduct}
        onClose={() => setIsSlideSheetVisible(false)}
        onAddToCart={handleSlideAddToCart}
        onBuyNow={handleSlideBuyNow}
        onViewDetail={handleSlideViewDetail}
      />

      {/* ── Direct Purchase Modal with Thai QR Payment ── */}
      <PurchaseModal
        visible={isPurchaseModalVisible}
        product={purchaseModalProduct}
        initialQty={purchaseModalQty}
        onClose={() => setIsPurchaseModalVisible(false)}
        onSuccess={() => {
          setIsPurchaseModalVisible(false);
          Alert.alert('ชำระเงินสำเร็จ', 'คำสั่งซื้อของคุณได้รับการยืนยันแล้ว ร้านค้าจะเริ่มจัดส่งให้คุณโดยเร็วที่สุด');
        }}
      />

      <BottomNavigation />
    </View>
  );
}
