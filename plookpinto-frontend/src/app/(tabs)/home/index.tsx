import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import {
  ActivityIndicator,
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
import ProductSlideSheet from '../../../components/ProductSlideSheet';
import { getShopRatings } from '../../../lib/api/reviews';
import { openProductDetail } from '../../../lib/navigation';
import { getPublicSettings } from '../../../lib/settings';
import { supabase } from '../../../lib/supabase';

const SCREEN_WIDTH = Dimensions.get('window').width;
const BANNER_WIDTH = SCREEN_WIDTH;
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 10) / 2;
const ALL_CATEGORY = 'ทั้งหมด';
const MAX_RECOMMENDED_SHOPS = 10;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  shop_id: number | null;
  price: number;
  image_url: string | null;
  stock: number | null;
  sold: number | null;
}

interface ShopRatingInfo {
  avg: number | null;
  count: number;
}

interface Shop {
  id: number;
  shop_name: string;
  category: string | null;
  description: string | null;
}

interface Ad {
  id: number;
  image_url: string;
}

interface QuickAction {
  key: string;
  icon: React.ComponentProps<typeof FontAwesome>['name'];
  label: string;
  route: string;
  accessibilityLabel?: string;
}

function SectionTitle({ title, actionLabel, onAction }: { title: string; actionLabel?: string; onAction?: () => void }) {
  return (
    <View className="flex-row items-center justify-between px-4 mb-2.5">
      <View className="flex-row items-center">
        <View className="w-1 h-4 bg-[#2E7D32] rounded-sm mr-2" />
        <Text className="font-ibm-bold text-[#1B5E20] text-sm">{title}</Text>
      </View>
      {actionLabel && onAction && (
        <TouchableOpacity onPress={onAction} accessibilityRole="link">
          <Text className="font-ibm text-[#2E7D32] text-xs">{actionLabel}</Text>
        </TouchableOpacity>
      )}
    </View>
  );
}

export default function HomeScreen() {
  const router = useRouter();
  const [products, setProducts] = useState<Product[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopsLoaded, setShopsLoaded] = useState(false);
  const [shopRatings, setShopRatings] = useState<Record<number, ShopRatingInfo>>({});
  const [selectedCategory, setSelectedCategory] = useState(ALL_CATEGORY);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ads, setAds] = useState<Ad[]>([]);
  const [adsLoading, setAdsLoading] = useState(true);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const [sheetProduct, setSheetProduct] = useState<Product | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const bannerRef = useRef<FlatList<Ad>>(null);
  const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const productsReqRef = useRef(0);

  useEffect(() => {
    getPublicSettings()
      .then((s) => setAiEnabled(!!s?.ai_chat_enabled))
      .catch(() => setAiEnabled(false));

    (async () => {
      try {
        const { data, error } = await supabase
          .from('home_banners')
          .select('id, image_url')
          .eq('is_active', true);
        if (!error && Array.isArray(data)) setAds(data as Ad[]);
      } catch {
        // no banners: the banner area is simply hidden
      } finally {
        setAdsLoading(false);
      }
    })();

    // Approved shops are publicly readable (RLS); the list drives the category chips and the recommended row.
    (async () => {
      try {
        const { data, error } = await supabase
          .from('shops')
          .select('id, shop_name, category, description')
          .eq('status', 'approved')
          .limit(100);
        if (!error && Array.isArray(data)) {
          const rows = data as unknown as Shop[];
          setShops(rows);
          getShopRatings(rows.map((s) => s.id))
            .then((list) => {
              const next: Record<number, ShopRatingInfo> = {};
              for (const r of list) next[r.shop_id] = { avg: r.avg_rating, count: r.count };
              setShopRatings(next);
            })
            .catch(() => setShopRatings({}));
        }
      } catch {
        // chips and the recommended row stay hidden
      } finally {
        setShopsLoaded(true);
      }
    })();
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of shops) {
      const c = s.category?.trim();
      if (c) set.add(c);
    }
    return [ALL_CATEGORY, ...Array.from(set)];
  }, [shops]);

  const recommendedShops = useMemo(() => {
    const score = (s: Shop) => {
      const r = shopRatings[s.id];
      return r && r.count > 0 && r.avg !== null ? r.avg : -1;
    };
    return [...shops]
      .sort((a, b) => score(b) - score(a) || (shopRatings[b.id]?.count ?? 0) - (shopRatings[a.id]?.count ?? 0))
      .slice(0, MAX_RECOMMENDED_SHOPS);
  }, [shops, shopRatings]);

  useEffect(() => {
    if (!shopsLoaded) return;
    const reqId = ++productsReqRef.current;
    setLoading(true);
    (async () => {
      try {
        let query = supabase
          .from('v_products_with_shop')
          .select('id, name, price, image_url, sold, stock, shop_name, shop_id')
          .eq('status', 'อนุมัติ');
        if (selectedCategory !== ALL_CATEGORY) {
          const shopIds = shops.filter((s) => s.category?.trim() === selectedCategory).map((s) => s.id);
          query = query.in('shop_id', shopIds);
        }
        const { data, error } = await query
          .order('is_promoted', { ascending: false })
          .order('sold', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(20);
        if (reqId !== productsReqRef.current) return;
        setProducts(!error && data ? (data as unknown as Product[]) : []);
      } catch {
        if (reqId === productsReqRef.current) setProducts([]);
      } finally {
        if (reqId === productsReqRef.current) setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopsLoaded, selectedCategory]);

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

  const quickActions: QuickAction[] = [
    { key: 'shops', icon: 'shopping-bag', label: 'ร้านค้า', route: '/(tabs)/manage-shop' },
    { key: 'coupons', icon: 'ticket', label: 'คูปอง', route: '/(tabs)/coupons' },
    { key: 'promotions', icon: 'tags', label: 'โปรโมชั่น', route: '/(tabs)/promotions' },
    { key: 'video', icon: 'play-circle', label: 'วิดีโอ', route: '/(tabs)/video' },
    ...(aiEnabled
      ? [{
          key: 'ai',
          icon: 'magic' as const,
          label: 'ถาม AI',
          route: '/(tabs)/ai-chat',
          accessibilityLabel: 'ถามผู้ช่วย AI ซื้อของ',
        }]
      : []),
  ];

  return (
    <View className="flex-1 bg-[#F1F8F2]">
      <Header />

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 24 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Banner ── */}
        {adsLoading ? (
          <View style={{ height: 160 }} className="items-center justify-center bg-slate-100">
            <ActivityIndicator size="small" color="#2E7D32" />
          </View>
        ) : ads.length > 0 ? (
          <View style={{ height: 160 }}>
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
                {ads.map((ad, i) => (
                  <View key={ad.id} style={{
                    width: i === currentAdIndex ? 16 : 5,
                    height: 5, borderRadius: 3,
                    backgroundColor: i === currentAdIndex ? '#2E7D32' : 'rgba(255,255,255,0.6)',
                  }} />
                ))}
              </View>
            )}
          </View>
        ) : null}

        {/* ── Quick Actions ── */}
        <View className="bg-white flex-row justify-around py-3.5 px-2 mb-2">
          {quickActions.map((action) => (
            <TouchableOpacity
              key={action.key}
              activeOpacity={0.7}
              onPress={() => router.push(action.route as any)}
              accessibilityRole="button"
              accessibilityLabel={action.accessibilityLabel ?? action.label}
              className="items-center"
              style={{ width: (SCREEN_WIDTH - 16) / 5 }}
            >
              <View className="w-11 h-11 rounded-2xl bg-[#E8F5E9] items-center justify-center mb-1">
                <FontAwesome name={action.icon} size={19} color="#2E7D32" />
              </View>
              <Text className="font-ibm text-[#2E7D32] text-center" style={{ fontSize: 10.5 }} numberOfLines={1}>
                {action.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* ── Recommended Shops ── */}
        {recommendedShops.length > 0 && (
          <View className="bg-white py-3.5 mb-2">
            <SectionTitle
              title="ร้านค้าแนะนำ"
              actionLabel="ดูร้านทั้งหมด >"
              onAction={() => router.push('/(tabs)/manage-shop' as any)}
            />
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 14, gap: 12 }}
            >
              {recommendedShops.map((shop) => {
                const r = shopRatings[shop.id];
                const hasRating = !!r && r.count > 0 && r.avg !== null;
                return (
                  <TouchableOpacity
                    key={shop.id}
                    activeOpacity={0.85}
                    onPress={() =>
                      router.push({ pathname: '/(tabs)/manage-shop', params: { shop_id: String(shop.id) } })
                    }
                    accessibilityRole="button"
                    accessibilityLabel={`ร้าน ${shop.shop_name}`}
                    className="bg-[#FAFCFA] rounded-xl p-3 border border-[#E8F5E9]"
                    style={{ width: 200 }}
                  >
                    <View className="flex-row items-center">
                      <View className="w-10 h-10 rounded-full bg-[#E8F5E9] items-center justify-center mr-2.5">
                        <FontAwesome name="leaf" size={16} color="#2E7D32" />
                      </View>
                      <View className="flex-1">
                        <Text className="font-ibm-bold text-[#1B5E20] text-xs" numberOfLines={1}>
                          {shop.shop_name}
                        </Text>
                        {hasRating ? (
                          <View
                            className="flex-row items-center mt-0.5"
                            accessibilityLabel={`คะแนนร้าน ${r.avg!.toFixed(1)} จาก 5 ดาว จาก ${r.count} รีวิว`}
                          >
                            <FontAwesome name="star" size={9} color="#f59e0b" />
                            <Text className="font-ibm text-slate-500 text-[10px] ml-0.5">
                              {r.avg!.toFixed(1)} ({r.count})
                            </Text>
                          </View>
                        ) : shop.category ? (
                          <Text className="font-ibm text-slate-400 text-[10px] mt-0.5" numberOfLines={1}>
                            {shop.category}
                          </Text>
                        ) : null}
                      </View>
                    </View>
                    {!!shop.description && (
                      <Text className="font-ibm text-slate-500 text-[11px] leading-4 mt-2" numberOfLines={2}>
                        {shop.description}
                      </Text>
                    )}
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* ── Category chips ── */}
        {categories.length > 1 && (
          <View className="bg-white py-3 mb-2">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 14, gap: 10 }}
            >
              {categories.map((cat) => {
                const isSelected = selectedCategory === cat;
                return (
                  <TouchableOpacity
                    key={cat}
                    onPress={() => setSelectedCategory(cat)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    className={`px-3.5 py-1.5 rounded-full border ${
                      isSelected ? 'bg-[#E8F5E9] border-[#2E7D32]' : 'bg-[#F7FAF7] border-[#E0EAE1]'
                    }`}
                  >
                    <Text className={`font-ibm text-xs ${isSelected ? 'text-[#2E7D32]' : 'text-[#4E6852]'}`}>
                      {cat}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* ── Product grid ── */}
        <View>
          <SectionTitle title={selectedCategory === ALL_CATEGORY ? 'สินค้ายอดนิยม' : selectedCategory} />

          {loading ? (
            <View className="py-10 items-center">
              <ActivityIndicator size="small" color="#2E7D32" />
            </View>
          ) : products.length === 0 ? (
            <View className="py-10 items-center">
              <Text className="font-ibm text-slate-400 text-sm">ยังไม่มีสินค้าในหมวดนี้</Text>
            </View>
          ) : (
            <View className="flex-row flex-wrap justify-between px-4">
              {products.map((item) => {
                const r = item.shop_id != null ? shopRatings[item.shop_id] : undefined;
                const outOfStock = typeof item.stock === 'number' && item.stock <= 0;
                return (
                  <View
                    key={item.id}
                    className="bg-white rounded-xl overflow-hidden border border-[#E8F2E8]"
                    style={{ width: CARD_WIDTH, marginBottom: 10 }}
                  >
                    <TouchableOpacity
                      activeOpacity={0.9}
                      onPress={() => openProductDetail(router, item)}
                      accessibilityRole="button"
                      accessibilityLabel={item.name}
                    >
                      {item.image_url ? (
                        <Image
                          source={{ uri: item.image_url }}
                          style={{ width: '100%', height: CARD_WIDTH }}
                          resizeMode="cover"
                          className="bg-slate-100"
                        />
                      ) : (
                        <View
                          style={{ width: '100%', height: CARD_WIDTH }}
                          className="bg-slate-100 items-center justify-center"
                        >
                          <FontAwesome name="image" size={24} color="#b1c2a3" />
                        </View>
                      )}
                      {outOfStock && (
                        <View className="absolute top-1.5 left-1.5 bg-red-500 rounded px-1.5 py-0.5">
                          <Text className="font-ibm text-white text-[9px]">สินค้าหมด</Text>
                        </View>
                      )}
                    </TouchableOpacity>

                    <View className="p-2.5">
                      <Text className="font-ibm-bold text-[#1B5E20] text-xs leading-4" numberOfLines={2} style={{ minHeight: 32 }}>
                        {item.name}
                      </Text>
                      <Text className="font-ibm text-[#68886A] text-[10px] mt-1" numberOfLines={1}>
                        {item.shop_name}
                      </Text>
                      {!!r && r.count > 0 && r.avg !== null && (
                        <View
                          className="flex-row items-center mt-0.5"
                          accessibilityLabel={`คะแนนร้าน ${r.avg.toFixed(1)} จาก 5 ดาว จาก ${r.count} รีวิว`}
                        >
                          <FontAwesome name="star" size={9} color="#f59e0b" />
                          <Text className="font-ibm text-slate-500 text-[10px] ml-0.5">
                            {r.avg.toFixed(1)} ({r.count})
                          </Text>
                        </View>
                      )}
                      <Text className="font-ibm-bold text-[#2E7D32] text-base mt-1.5">
                        ฿{Number(item.price).toLocaleString()}
                      </Text>
                      <View className="flex-row items-center justify-between mt-1.5">
                        <Text className="font-ibm text-[#5C7A5E] text-[10px]">
                          {item.sold && item.sold > 0 ? `ขายแล้ว ${item.sold.toLocaleString()} ชิ้น` : ''}
                        </Text>
                        <TouchableOpacity
                          onPress={() => {
                            setSheetProduct(item);
                            setSheetVisible(true);
                          }}
                          disabled={outOfStock}
                          accessibilityRole="button"
                          accessibilityLabel={`เลือกซื้อ ${item.name}`}
                          className="bg-[#E8F5E9] w-7 h-7 rounded-full border border-[#2E7D32] items-center justify-center"
                          style={outOfStock ? { opacity: 0.4 } : undefined}
                        >
                          <FontAwesome name="cart-plus" size={13} color="#2E7D32" />
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                );
              })}
            </View>
          )}
        </View>
      </ScrollView>

      <ProductSlideSheet
        visible={sheetVisible}
        product={sheetProduct}
        onClose={() => setSheetVisible(false)}
      />

      <BottomNavigation />
    </View>
  );
}
