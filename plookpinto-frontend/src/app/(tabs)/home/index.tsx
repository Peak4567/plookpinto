import { FontAwesome } from "@expo/vector-icons";
import { useRouter } from "expo-router";
import React, { useEffect, useRef, useState } from "react";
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
<<<<<<< HEAD
} from "react-native";
import BottomNavigation from "../../../components/BottomNavigation";
import Header from "../../../components/Header";
import PurchaseModal from "../../../components/PurchaseModal";
import { useCart } from "../../../context/CartContext";
=======
} from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import Header from '../../../components/Header';
import { useCart } from '../../../context/CartContext';
import { supabase } from '../../../lib/supabase';
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699

const SCREEN_WIDTH = Dimensions.get("window").width;
const BANNER_WIDTH = SCREEN_WIDTH;
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 8) / 2;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  price: number;
  image_url: string;
}

interface Ad {
  id: number;
  image_url: string;
}

const MOCK_ADS: Ad[] = [
  {
    id: 1,
    image_url:
      "https://images.unsplash.com/photo-1592417817098-8f3d6eb19675?w=800&q=80",
  },
  {
    id: 2,
    image_url:
      "https://images.unsplash.com/photo-1615678815958-5910c6811c25?w=800&q=80",
  },
  {
    id: 3,
    image_url:
      "https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?w=800&q=80",
  },
];

const QUICK_ICONS = [
  { icon: "tags", label: "ดีลเด็ด", route: null },
  { icon: "truck", label: "ส่งฟรี", route: null },
  { icon: "leaf", label: "สินค้าสด", route: null },
  { icon: "play-circle", label: "วิดีโอ", route: "/(tabs)/video" },
  { icon: "th-large", label: "หมวดหมู่", route: null },
];

const CATEGORIES = [
<<<<<<< HEAD
  { icon: "🥦", label: "ผัก" },
  { icon: "🍎", label: "ผลไม้" },
  { icon: "🌾", label: "ธัญพืช" },
  { icon: "🌿", label: "สมุนไพร" },
  { icon: "🥚", label: "ไข่/นม" },
  { icon: "🌱", label: "ต้นกล้า" },
  { icon: "🪴", label: "ปุ๋ย" },
  { icon: "🚜", label: "เครื่องมือ" },
  { icon: "🍯", label: "แปรรูป" },
  { icon: "📦", label: "อื่นๆ" },
];
=======
  { icon: 'leaf',             label: 'ผัก' },
  { icon: 'lemon-o',          label: 'ผลไม้' },
  { icon: 'shopping-basket',  label: 'ธัญพืช' },
  { icon: 'flask',            label: 'สมุนไพร' },
  { icon: 'tint',             label: 'ไข่/นม' },
  { icon: 'pagelines',        label: 'ต้นกล้า' },
  { icon: 'recycle',          label: 'ปุ๋ย' },
  { icon: 'wrench',           label: 'เครื่องมือ' },
  { icon: 'archive',          label: 'แปรรูป' },
  { icon: 'th-large',         label: 'อื่นๆ' },
] as const;
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699

const MOCK_SHOPS = [
  {
    id: 1,
    name: "สวนผักอินทรีย์",
    rating: 4.9,
    sold: "2.1k",
    image:
      "https://images.unsplash.com/photo-1416879595882-3373a0480b5b?w=200&q=80",
  },
  {
    id: 2,
    name: "ไร่ข้าวทอง",
    rating: 4.8,
    sold: "1.8k",
    image:
      "https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=200&q=80",
  },
  {
    id: 3,
    name: "สวนผลไม้ไทย",
    rating: 4.7,
    sold: "3.2k",
    image:
      "https://images.unsplash.com/photo-1474564862817-1704ac24f27e?w=200&q=80",
  },
  {
    id: 4,
    name: "ฟาร์มสมุนไพร",
    rating: 4.9,
    sold: "980",
    image:
      "https://images.unsplash.com/photo-1463936575829-25148e1db1b8?w=200&q=80",
  },
];

function useCountdown() {
  const [time, setTime] = useState({ h: 5, m: 59, s: 59 });
  useEffect(() => {
    const id = setInterval(() => {
      setTime((prev) => {
        let { h, m, s } = prev;
        s--;
        if (s < 0) {
          s = 59;
          m--;
        }
        if (m < 0) {
          m = 59;
          h--;
        }
        if (h < 0) {
          h = 5;
          m = 59;
          s = 59;
        }
        return { h, m, s };
      });
    }, 1000);
    return () => clearInterval(id);
  }, []);
  const pad = (n: number) => String(n).padStart(2, "0");
  return `${pad(time.h)}:${pad(time.m)}:${pad(time.s)}`;
}

function SectionHeader({
  title,
  onPress,
}: {
  title: string;
  onPress?: () => void;
}) {
  return (
    <View className="flex-row items-center justify-between px-4 pt-4 pb-2">
      <Text className="font-ibm-bold text-slate-800 text-sm">{title}</Text>
      {onPress && (
        <TouchableOpacity onPress={onPress} className="flex-row items-center">
          <Text className="font-ibm text-slate-400 text-xs mr-1">
            ดูทั้งหมด
          </Text>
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
  const [loading, setLoading] = useState(true);
  const [ads, setAds] = useState<Ad[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const bannerRef = useRef<FlatList<Ad>>(null);
  const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null);
  const countdown = useCountdown();
  const [selectedProduct, setSelectedProduct] = useState<Product | null>(null);
  const [purchaseModalVisible, setPurchaseModalVisible] = useState(false);

  const handleOpenPurchase = (item: Product) => {
    setSelectedProduct(item);
    setPurchaseModalVisible(true);
  };

  useEffect(() => {
    const fetchProducts = async () => {
      try {
<<<<<<< HEAD
        const r = await fetch("http://10.0.2.2:8001/api/popular-products");
        const d = await r.json();
        if (r.ok) setPopularProducts(d);
      } catch {
      } finally {
        setLoading(false);
      }
    };
    const fetchAds = async () => {
      try {
        const r = await fetch(
          "http://10.0.2.2:8001/api/home-banners?activeOnly=true",
        );
        const d = await r.json();
        if (r.ok && Array.isArray(d) && d.length > 0) setAds(d);
=======
        const { data, error } = await supabase
          .from('v_products_with_shop')
          .select('id, name, price, image_url, sold, shop_name')
          .eq('status', 'อนุมัติ')
          .order('is_promoted', { ascending: false })
          .order('sold', { ascending: false })
          .order('created_at', { ascending: false })
          .limit(20);
        if (!error && data) setPopularProducts(data as unknown as Product[]);
      } catch {}
      finally { setLoading(false); }
    };
    const fetchAds = async () => {
      try {
        const { data, error } = await supabase
          .from('home_banners')
          .select('id, image_url')
          .eq('is_active', true);
        if (!error && Array.isArray(data) && data.length > 0) setAds(data as Ad[]);
>>>>>>> 7fe44027ab5e241096e2af30143405539168b699
        else setAds(MOCK_ADS);
      } catch {
        setAds(MOCK_ADS);
      }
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
    return () => {
      if (autoScrollRef.current) clearInterval(autoScrollRef.current);
    };
  }, [ads]);

  const handleAddToCart = (item: Product) => {
    addItem({
      product_id: item.id,
      name: item.name,
      price: item.price,
      image_url: item.image_url,
    });
    Alert.alert("เพิ่มลงตะกร้าแล้ว", item.name);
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
                  const index = Math.round(
                    e.nativeEvent.contentOffset.x / BANNER_WIDTH,
                  );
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
                <View
                  style={{
                    position: "absolute",
                    bottom: 8,
                    left: 0,
                    right: 0,
                    flexDirection: "row",
                    justifyContent: "center",
                    gap: 5,
                  }}
                >
                  {ads.map((_, i) => (
                    <View
                      key={i}
                      style={{
                        width: i === currentAdIndex ? 16 : 5,
                        height: 5,
                        borderRadius: 3,
                        backgroundColor:
                          i === currentAdIndex
                            ? "#fff"
                            : "rgba(255,255,255,0.5)",
                      }}
                    />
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
                <FontAwesome
                  name={item.icon as any}
                  size={18}
                  color="#5b8c4d"
                />
              </View>
              <Text
                className="font-ibm text-slate-500"
                style={{ fontSize: 10 }}
              >
                {item.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        <View className="h-2" />

        {/* ── Flash Deal ── */}
        <View className="bg-white">
          <View className="flex-row items-center px-4 pt-3 pb-2">
            <Text className="font-ibm-bold text-slate-800 text-sm mr-2">
              ⚡ ดีลสุดปัง
            </Text>
            <View className="bg-slate-800 rounded px-2 py-0.5">
              <Text className="font-ibm text-white text-xs">{countdown}</Text>
            </View>
            <TouchableOpacity className="ml-auto flex-row items-center">
              <Text className="font-ibm text-slate-400 text-xs mr-1">
                ดูทั้งหมด
              </Text>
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
              contentContainerStyle={{
                paddingHorizontal: 16,
                paddingBottom: 14,
                gap: 10,
              }}
            >
              {popularProducts.slice(0, 6).map((item) => (
                <TouchableOpacity
                  key={item.id}
                  style={{ width: 90 }}
                  onPress={() => handleOpenPurchase(item)}
                >
                  <Image
                    source={{ uri: item.image_url }}
                    style={{ width: 90, height: 90, borderRadius: 8 }}
                    resizeMode="cover"
                    className="bg-slate-100"
                  />
                  <Text className="font-ibm-bold text-[#5b8c4d] text-xs mt-1">
                    ฿{Number(item.price).toLocaleString()}
                  </Text>
                  <Text
                    className="font-ibm text-slate-400 text-[9px]"
                    numberOfLines={1}
                  >
                    {item.name}
                  </Text>
                </TouchableOpacity>
              ))}
            </ScrollView>
          )}
        </View>

        <View className="h-2" />

        {/* ── Categories ── */}
        <View className="bg-white px-4 pt-3 pb-2">
          <SectionHeader title="หมวดหมู่สินค้า" />
          <View className="flex-row flex-wrap">
            {CATEGORIES.map((cat) => (
              <TouchableOpacity
                key={cat.label}
                className="items-center mb-3"
                style={{ width: (SCREEN_WIDTH - 32) / 5 }}
              >
                <View className="w-12 h-12 rounded-xl bg-[#f5f5f5] items-center justify-center mb-1">
                  <FontAwesome name={cat.icon as any} size={20} color="#5b8c4d" />
                </View>
                <Text
                  className="font-ibm text-slate-500"
                  style={{ fontSize: 10 }}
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
              { label: "ส่วนลด 20%", sub: "ขั้นต่ำ ฿199" },
              { label: "ซื้อ 2 แถม 1", sub: "สินค้าเกษตร" },
              { label: "คะแนน 2×", sub: "สมาชิกใหม่" },
              { label: "ส่งฟรี", sub: "ไม่มีขั้นต่ำ" },
            ].map((v) => (
              <View
                key={v.label}
                className="bg-[#f5f5f5] rounded-xl py-2.5 px-4"
                style={{ minWidth: 110 }}
              >
                <Text className="font-ibm-bold text-slate-800 text-xs">
                  {v.label}
                </Text>
                <Text className="font-ibm text-slate-400 text-[10px] mt-0.5">
                  {v.sub}
                </Text>
                <TouchableOpacity className="mt-2">
                  <Text className="font-ibm text-[#5b8c4d] text-[10px]">
                    รับสิทธิ์ →
                  </Text>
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
            contentContainerStyle={{
              paddingHorizontal: 16,
              paddingBottom: 14,
              gap: 12,
            }}
          >
            {MOCK_SHOPS.map((shop) => (
              <TouchableOpacity
                key={shop.id}
                className="items-center"
                style={{ width: 72 }}
              >
                <Image
                  source={{ uri: shop.image }}
                  style={{ width: 60, height: 60, borderRadius: 30 }}
                  resizeMode="cover"
                  className="bg-slate-100"
                />
                <Text
                  className="font-ibm-bold text-slate-700 text-[10px] mt-1.5 text-center"
                  numberOfLines={1}
                >
                  {shop.name}
                </Text>
                <View className="flex-row items-center mt-0.5">
                  <FontAwesome name="star" size={8} color="#f59e0b" />
                  <Text className="font-ibm text-slate-400 text-[9px] ml-0.5">
                    {shop.rating}
                  </Text>
                </View>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        <View className="h-2" />

        {/* ── Popular Products ── */}
        <View className="bg-white px-4 pt-1 pb-4">
          <SectionHeader title="สินค้ายอดนิยม" onPress={() => {}} />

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
                  onPress={() => handleOpenPurchase(item)}
                >
                  <Image
                    source={{ uri: item.image_url }}
                    style={{
                      width: CARD_WIDTH,
                      height: CARD_WIDTH * 0.85,
                      borderRadius: 8,
                    }}
                    resizeMode="cover"
                    className="bg-slate-100"
                  />
                  <View className="pt-1.5">
                    <Text
                      className="font-ibm-bold text-slate-800 text-xs leading-4"
                      numberOfLines={2}
                    >
                      {item.name}
                    </Text>
                    <Text
                      className="font-ibm text-slate-400 text-[10px] mt-0.5"
                      numberOfLines={1}
                    >
                      {item.shop_name}
                    </Text>
                    <View className="flex-row items-center justify-between mt-1">
                      <Text className="font-ibm-bold text-[#5b8c4d] text-sm">
                        ฿{Number(item.price).toLocaleString()}
                      </Text>
                      <View className="flex-row items-center">
                        <TouchableOpacity
                          onPress={(e) => {
                            e.stopPropagation();
                            handleAddToCart(item);
                          }}
                          className="bg-[#f5f5f5] rounded-full w-6 h-6 items-center justify-center mr-1.5"
                        >
                          <FontAwesome name="shopping-basket" size={9} color="#5b8c4d" />
                        </TouchableOpacity>
                        <TouchableOpacity
                          onPress={() => handleOpenPurchase(item)}
                          className="bg-[#5b8c4d] rounded-full px-2.5 py-1 items-center justify-center"
                        >
                          <Text className="font-ibm-bold text-white text-[10px]">ซื้อ</Text>
                        </TouchableOpacity>
                      </View>
                    </View>
                  </View>
                </TouchableOpacity>
              ))}
            </View>
          )}
        </View>
      </ScrollView>

      <PurchaseModal
        visible={purchaseModalVisible}
        product={selectedProduct}
        onClose={() => setPurchaseModalVisible(false)}
      />

      <BottomNavigation />
    </View>
  );
}
