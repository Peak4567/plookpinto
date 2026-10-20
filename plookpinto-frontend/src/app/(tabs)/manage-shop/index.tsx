import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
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
import ProductSlideSheet from '../../../components/ProductSlideSheet';
import { StarRating } from '../../../components/StarRating';
import { useAuth } from '../../../context/AuthContext';
import { listProducts } from '../../../lib/api/products';
import { getShopRatingSummary, type ReviewSummary } from '../../../lib/api/reviews';
import { toThaiMessage } from '../../../lib/errors';
import { openProductDetail } from '../../../lib/navigation';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

const SCREEN_WIDTH = Dimensions.get('window').width;
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 10) / 2;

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
    <View className="flex-1 bg-[#F1F8F2]">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 24 }}>
        {/* ── Header ── */}
        <View className="bg-[#2E7D32] pt-12 pb-4 px-4">
          <View className="flex-row items-center justify-between mb-3.5">
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/home')}
              accessibilityRole="button"
              accessibilityLabel="กลับหน้าแรก"
              className="w-8 h-8 rounded-full items-center justify-center"
              style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}
            >
              <FontAwesome name="arrow-left" size={14} color="#fff" />
            </TouchableOpacity>
            <Text className="font-ibm-bold text-white text-base flex-1 text-center mx-3" numberOfLines={1}>
              {title}
            </Text>
            <TouchableOpacity
              onPress={() => router.push('/(tabs)/cart')}
              accessibilityRole="button"
              accessibilityLabel="ตะกร้าสินค้า"
              className="w-8 h-8 rounded-full items-center justify-center"
              style={{ backgroundColor: 'rgba(255,255,255,0.2)' }}
            >
              <FontAwesome name="shopping-basket" size={14} color="#fff" />
            </TouchableOpacity>
          </View>

          {currentShop ? (
            <>
              <View className="flex-row items-center">
                <View className="w-14 h-14 rounded-full bg-[#E8F5E9] border-2 border-white items-center justify-center mr-3">
                  <FontAwesome name="leaf" size={22} color="#2E7D32" />
                </View>
                <View className="flex-1">
                  <Text className="font-ibm-bold text-white text-base" numberOfLines={1}>
                    {currentShop.shop_name}
                  </Text>
                  {!!currentShop.category && (
                    <Text className="font-ibm text-white/80 text-xs mt-0.5" numberOfLines={1}>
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
                    className="px-3 py-1.5 rounded-md"
                    style={{ backgroundColor: followed ? 'rgba(255,255,255,0.2)' : '#ffffff', opacity: followBusy ? 0.6 : 1 }}
                  >
                    <Text className={`font-ibm text-xs ${followed ? 'text-white' : 'text-[#2E7D32]'}`}>
                      {followed ? 'ติดตามแล้ว' : '+ ติดตาม'}
                    </Text>
                  </TouchableOpacity>
                )}
              </View>

              {!!currentShop.description && (
                <Text className="font-ibm text-white/90 text-xs leading-[17px] mt-3">{currentShop.description}</Text>
              )}

              <View className="flex-row items-center mt-3" style={{ gap: 14 }}>
                {hasRating ? (
                  <View className="flex-row items-center" style={{ gap: 4 }}>
                    <StarRating value={ratingSummary!.avg_rating!} size={12} />
                    <Text className="font-ibm-bold text-white text-xs">{ratingSummary!.avg_rating!.toFixed(1)}</Text>
                    <Text className="font-ibm text-white/80 text-xs">({ratingSummary!.count} รีวิว)</Text>
                  </View>
                ) : (
                  <Text className="font-ibm text-white/80 text-xs">ยังไม่มีรีวิว</Text>
                )}
                {soldTotal > 0 && (
                  <Text className="font-ibm text-white/80 text-xs">ขายแล้ว {soldTotal.toLocaleString()} ชิ้น</Text>
                )}
              </View>
            </>
          ) : (
            <Text className="font-ibm text-white/90 text-xs">เลือกชมสินค้าจากร้านเกษตรทั้งหมดในระบบ</Text>
          )}
        </View>

        {/* ── Shop switcher ── */}
        {shops.length > 0 && (
          <View className="bg-white py-2.5 border-b border-[#E8F2E8]">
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
                      isSelected ? 'bg-[#E8F5E9] border-[#2E7D32]' : 'bg-[#F7FAF7] border-[#DCE8DD]'
                    }`}
                  >
                    <Text className={`font-ibm text-xs ${isSelected ? 'text-[#2E7D32]' : 'text-[#4E6852]'}`}>
                      {s.shop_name}
                    </Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>
        )}

        {/* ── Product grid ── */}
        <View className="px-4 mt-3">
          <View className="flex-row items-center justify-between mb-2.5">
            <View className="flex-row items-center">
              <View className="w-1 h-4 bg-[#2E7D32] rounded-sm mr-2" />
              <Text className="font-ibm-bold text-[#1B5E20] text-sm">สินค้าทั้งหมด</Text>
            </View>
            <Text className="font-ibm text-slate-400 text-xs">{products.length} รายการ</Text>
          </View>

          {loading ? (
            <View className="py-12 items-center">
              <ActivityIndicator size="small" color="#2E7D32" />
            </View>
          ) : loadFailed ? (
            <View className="py-12 items-center">
              <Text className="font-ibm text-slate-400 text-sm">โหลดสินค้าไม่สำเร็จ</Text>
              <TouchableOpacity
                onPress={() => setRetryKey((k) => k + 1)}
                accessibilityRole="button"
                className="mt-3 bg-[#2E7D32] px-5 py-2 rounded-xl"
              >
                <Text className="font-ibm-bold text-white text-xs">ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          ) : products.length === 0 ? (
            <View className="py-16 items-center">
              <Text className="font-ibm text-slate-400 text-sm">ยังไม่มีสินค้าในร้าน</Text>
            </View>
          ) : (
            <View className="flex-row flex-wrap justify-between">
              {products.map((item) => {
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
                      {typeof item.stock === 'number' && (
                        <View
                          className="absolute bottom-1.5 left-1.5 rounded px-1.5 py-0.5"
                          style={{ backgroundColor: item.stock > 5 ? 'rgba(27,94,32,0.85)' : '#dc2626' }}
                        >
                          <Text className="font-ibm text-white text-[9px]">
                            {item.stock <= 0 ? 'สินค้าหมด' : `คงเหลือ ${item.stock} ชิ้น`}
                          </Text>
                        </View>
                      )}
                    </TouchableOpacity>

                    <View className="p-2.5">
                      <Text className="font-ibm-bold text-[#1B5E20] text-xs leading-4" numberOfLines={2} style={{ minHeight: 32 }}>
                        {item.name}
                      </Text>
                      {selectedShopId === null && (
                        <Text className="font-ibm text-[#68886A] text-[10px] mt-1" numberOfLines={1}>
                          {item.shop_name}
                        </Text>
                      )}
                      <View className="flex-row items-center justify-between mt-1.5">
                        <Text className="font-ibm-bold text-[#2E7D32] text-base">
                          ฿{Number(item.price).toLocaleString()}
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
