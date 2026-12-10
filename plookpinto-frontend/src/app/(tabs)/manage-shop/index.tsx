import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  Alert,
  Dimensions,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import ProductSlideSheet from '../../../components/ProductSlideSheet';
import { StarRating } from '../../../components/StarRating';
import { DoodleFill, EmptyState, GradientHeader, ProductCard, Section, Skeleton } from '../../../components/ui';
import { useAuth } from '../../../context/AuthContext';
import { listProducts } from '../../../lib/api/products';
import { getShopRatingSummary, type ReviewSummary } from '../../../lib/api/reviews';
import { toThaiMessage } from '../../../lib/errors';
import { openProductDetail } from '../../../lib/navigation';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
const SCREEN_WIDTH = Dimensions.get('window').width;
// The grid sits inside a Section (12px side margin + SECTION_PAD inner padding on each side).
const SECTION_PAD = 10;
const CARD_WIDTH = (SCREEN_WIDTH - 12 * 2 - SECTION_PAD * 2 - 8) / 2;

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

interface Shop {
  id: number;
  shop_name: string;
  category: string | null;
  description: string | null;
}

export default function PlookPintoShopScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{ shop_id?: string | string[] }>();
  const { status, profile } = useAuth();

  const paramShopId = Number(firstParam(rawParams.shop_id)) || null;

  const [shops, setShops] = useState<Shop[]>([]);
  const [shopsLoaded, setShopsLoaded] = useState(false);
  const [selectedShopId, setSelectedShopId] = useState<number | null>(paramShopId);
  const [products, setProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState(true);
  const [loadFailed, setLoadFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);
  const [ratingSummary, setRatingSummary] = useState<ReviewSummary | null>(null);
  const [followed, setFollowed] = useState(false);
  const [followBusy, setFollowBusy] = useState(false);
  const [sheetProduct, setSheetProduct] = useState<Product | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const productsReqRef = useRef(0);

  useEffect(() => {
    setSelectedShopId(paramShopId);
  }, [paramShopId]);

  useEffect(() => {
    let active = true;
    (async () => {
      try {
        const { data, error } = await supabase
          .from('shops')
          .select('id, shop_name, category, description')
          .eq('status', 'approved')
          .limit(100);
        if (active && !error && Array.isArray(data)) setShops(data as unknown as Shop[]);
      } finally {
        if (active) setShopsLoaded(true);
      }
    })();
    return () => {
      active = false;
    };
  }, []);

  useEffect(() => {
    // Wait for the shop list: the fallback path filters by shop_name when the
    // database view has no shop_id yet (see lib/api/products.ts).
    if (!shopsLoaded) return;
    const reqId = ++productsReqRef.current;
    setLoading(true);
    setLoadFailed(false);
    (async () => {
      const { data, error } = await listProducts({
        columns: ['id', 'name', 'price', 'image_url', 'sold', 'stock', 'shop_name', 'shop_id'],
        shopIds: selectedShopId !== null ? [selectedShopId] : null,
        shops,
        orderByPopularity: true,
        limit: 100,
      });
      if (reqId !== productsReqRef.current) return;
      if (error || !data) {
        setProducts([]);
        setLoadFailed(true);
      } else {
        setProducts(data as unknown as Product[]);
      }
      setLoading(false);
    })();
  }, [selectedShopId, retryKey, shopsLoaded]);

  useEffect(() => {
    setRatingSummary(null);
    if (selectedShopId === null) return;
    let active = true;
    getShopRatingSummary(selectedShopId)
      .then((s) => {
        if (active) setRatingSummary(s);
      })
      .catch(() => {
        if (active) setRatingSummary(null);
      });
    return () => {
      active = false;
    };
  }, [selectedShopId]);

  const userId = status === 'signedIn' && profile ? profile.id : null;
  const currentShop = selectedShopId !== null ? shops.find((s) => s.id === selectedShopId) ?? null : null;
  const isOwnShop = !!profile?.shop && profile.shop.id === selectedShopId;

  useEffect(() => {
    setFollowed(false);
    if (selectedShopId === null || userId === null) return;
    let active = true;
    (async () => {
      const { data, error } = await supabase
        .from('shop_followers')
        .select('id')
        .eq('shop_id', selectedShopId)
        .eq('user_id', userId)
        .maybeSingle();
      if (active && !error) setFollowed(!!data);
    })();
    return () => {
      active = false;
    };
  }, [selectedShopId, userId]);

  const toggleFollow = async () => {
    if (selectedShopId === null || followBusy) return;
    if (userId === null) {
      router.push('/login' as any);
      return;
    }
    setFollowBusy(true);
    try {
      if (followed) {
        const { error } = await supabase
          .from('shop_followers')
          .delete()
          .eq('shop_id', selectedShopId)
          .eq('user_id', userId);
        if (error) throw error;
        setFollowed(false);
      } else {
        const { error } = await supabase
          .from('shop_followers')
          .insert({ shop_id: selectedShopId, user_id: userId });
        if (error) throw error;
        setFollowed(true);
      }
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      setFollowBusy(false);
    }
  };

  const soldTotal = products.reduce((sum, p) => sum + (p.sold ?? 0), 0);
  const hasRating = !!ratingSummary && ratingSummary.count > 0 && ratingSummary.avg_rating !== null;
  const title = currentShop?.shop_name ?? 'ร้านค้าทั้งหมด';

  return (
    <View className="flex-1 bg-page">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ flexGrow: 1, paddingBottom: 24 }}>
        {/* ── Header ── */}
        <GradientHeader tail={140}>
        <View className="pt-2 pb-4 px-4">
          <View className="flex-row items-center justify-between mb-3.5">
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/home')}
              accessibilityRole="button"
              accessibilityLabel="กลับหน้าแรก"
              className="w-10 h-10 rounded-full items-center justify-center"
            >
              <Ionicons name="chevron-back" size={22} color={colors.ink} />
            </TouchableOpacity>
            <Text className="font-kanit-medium text-ink text-title flex-1 text-center mx-3" numberOfLines={1}>
              {title}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/cart')}
              accessibilityRole="button"
              accessibilityLabel="ตะกร้าสินค้า"
              className="w-10 h-10 rounded-full items-center justify-center"
            >
              <Ionicons name="cart-outline" size={22} color={colors.ink} />
            </TouchableOpacity>
          </View>

          {currentShop ? (
            <>
              <View className="flex-row items-center">
                <View className="w-14 h-14 rounded-full bg-card border border-line items-center justify-center mr-3">
                  <Ionicons name="leaf-outline" size={22} color={colors.brand} />
                </View>
                <View className="flex-1">
                  <Text className="font-kanit-bold text-ink text-title" numberOfLines={1}>
                    {currentShop.shop_name}
                  </Text>
                  {!!currentShop.category && (
                    <Text className="font-kanit text-ink-3 text-small mt-0.5" numberOfLines={1}>
                      {currentShop.category}
                    </Text>
                  )}
                </View>
                {!isOwnShop && (
                  <TouchableOpacity
                    onPress={toggleFollow}
                    disabled={followBusy}
                    accessibilityRole="button"
                    accessibilityLabel={followed ? 'เลิกติดตามร้าน' : 'ติดตามร้าน'}
                    className={`px-3.5 py-1.5 rounded-full border ${followed ? 'bg-card border-line' : 'bg-brand border-brand'}`}
                    style={{ opacity: followBusy ? 0.6 : 1 }}
                  >
                    <Text className={`font-kanit-medium text-small ${followed ? 'text-ink-2' : 'text-card'}`}>
                      {followed ? 'ติดตามแล้ว' : '+ ติดตาม'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {!!currentShop.description && (
                <Text className="font-kanit text-ink-2 text-small mt-3">{currentShop.description}</Text>
              )}

              <View className="flex-row items-center mt-3" style={{ gap: 14 }}>
                {hasRating ? (
                  <View className="flex-row items-center" style={{ gap: 4 }}>
                    <StarRating value={ratingSummary!.avg_rating!} size={12} />
                    <Text className="font-kanit-medium text-ink text-small">{ratingSummary!.avg_rating!.toFixed(1)}</Text>
                    <Text className="font-kanit text-ink-3 text-small">({ratingSummary!.count} รีวิว)</Text>
                  </View>
                ) : (
                  <Text className="font-kanit text-ink-3 text-small">ยังไม่มีรีวิว</Text>
                )}
                {soldTotal > 0 && (
                  <Text className="font-kanit text-ink-3 text-small">ขายแล้ว {soldTotal.toLocaleString()} ชิ้น</Text>
                )}
              </View>
            </>
          ) : (
            <Text className="font-kanit text-ink-2 text-small">เลือกชมสินค้าจากร้านเกษตรทั้งหมดในระบบ</Text>
          )}
        </View>
        </GradientHeader>

        {/* ── Shop switcher ── */}
        {shops.length > 0 && (
          <View className="py-2.5">
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              contentContainerStyle={{ paddingHorizontal: 14, gap: 8 }}
            >
              {[{ id: null as number | null, shop_name: 'ทั้งหมด' }, ...shops].map((s) => {
                const isSelected = selectedShopId === s.id;
                return (
                  <TouchableOpacity
                    key={s.id ?? 'all'}
                    onPress={() => setSelectedShopId(s.id)}
                    accessibilityRole="button"
                    accessibilityState={{ selected: isSelected }}
                    className={`px-3.5 py-1.5 rounded-full border ${
                      isSelected ? 'bg-brand-soft border-brand' : 'bg-card border-line'
                    }`}
                  >
                    <Text className={`text-small ${isSelected ? 'font-kanit-medium text-brand' : 'font-kanit text-ink-2'}`}>
                      {s.shop_name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
              <DoodleFill />
            </ScrollView>
          </View>
        )}

        {/* ── Product grid ── */}
        <Section
          title="สินค้าทั้งหมด"
          right={<Text className="font-kanit text-ink-3 text-small">{products.length} รายการ</Text>}
          padding={SECTION_PAD}
          style={{ marginTop: 4 }}
        >

          {loading ? (
            <View className="flex-row flex-wrap justify-between">
              {[0, 1, 2, 3].map((i) => (
                <View key={i} style={{ width: CARD_WIDTH, marginBottom: 8 }}>
                  <Skeleton width={CARD_WIDTH} height={CARD_WIDTH + 70} borderRadius={8} />
                </View>
              ))}
            </View>
          ) : loadFailed ? (
            <EmptyState
              icon="cloud-offline-outline"
              title="โหลดสินค้าไม่สำเร็จ"
              actionLabel="ลองใหม่"
              onAction={() => setRetryKey((k) => k + 1)}
            />
          ) : products.length === 0 ? (
            <EmptyState icon="basket-outline" title="ยังไม่มีสินค้าในร้าน" />
          ) : (
            <View className="flex-row flex-wrap justify-between">
              {products.map((item) => (
                <View key={item.id} style={{ width: CARD_WIDTH, marginBottom: 8 }}>
                  <ProductCard
                    variant="grid"
                    width={CARD_WIDTH}
                    name={item.name}
                    imageUrl={item.image_url}
                    price={Number(item.price)}
                    shopName={selectedShopId === null ? item.shop_name : null}
                    sold={item.sold}
                    stock={item.stock}
                    onPress={() => openProductDetail(router, item)}
                    onAddToCart={() => {
                      setSheetProduct(item);
                      setSheetVisible(true);
                    }}
                  />
                </View>
              ))}
            </View>
          )}
        </Section>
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
