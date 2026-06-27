import { FontAwesome } from '@expo/vector-icons';
import React, { useEffect, useRef, useState } from 'react';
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

const BANNER_WIDTH = Dimensions.get('window').width - 32; // mx-4 (16 each side)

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
  { id: 1, image_url: 'https://images.unsplash.com/photo-1592417817098-8f3d6eb19675?w=800&q=80' },
  { id: 2, image_url: 'https://images.unsplash.com/photo-1615678815958-5910c6811c25?w=800&q=80' },
  { id: 3, image_url: 'https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?w=800&q=80' },
];

export default function HomeScreen() {
  const [popularProducts, setPopularProducts] = useState<Product[]>([]);
  const [loading, setLoading] = useState<boolean>(true);
  const [ads, setAds] = useState<Ad[]>([]);
  const [currentAdIndex, setCurrentAdIndex] = useState(0);
  const bannerRef = useRef<FlatList<Ad>>(null);
  const autoScrollRef = useRef<ReturnType<typeof setInterval> | null>(null);

  useEffect(() => {
    const fetchPopularProducts = async () => {
      try {
        const response = await fetch('http://10.0.2.2:8000/api/popular-products');
        const data = await response.json();
        if (response.ok) {
          setPopularProducts(data);
        }
      } catch (error) {
        console.error('Network error fetching products:', error);
      } finally {
        setLoading(false);
      }
    };

    const fetchAds = async () => {
      try {
        const response = await fetch('http://10.0.2.2:8000/api/home-banners');
        const data = await response.json();
        if (response.ok && Array.isArray(data) && data.length > 0) {
          setAds(data);
        } else {
          setAds(MOCK_ADS);
        }
      } catch {
        setAds(MOCK_ADS);
      }
    };

    fetchPopularProducts();
    fetchAds();
  }, []);

  // Auto-scroll banner ทุก 3 วินาที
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

  const categories = [
    { id: 1, name: 'แอปเปิ้ล', icon: '🌿' },
    { id: 2, name: 'กล้วย', icon: '🌱' },
    { id: 3, name: 'มะละกอ', icon: '🍃' },
    { id: 4, name: 'ส้ม', icon: '🍏' },
  ];

  const adCards = [
    { id: 1, text: 'Lorem Ipsum is\nsimply dummy' },
    { id: 2, text: 'Lorem Ipsum is\nsimply dummy' },
    { id: 3, text: 'Lorem Ipsum is\nsimply dummy' },
    { id: 4, text: 'Lorem Ipsum is\nsimply dummy' },
  ];

  return (
    <View className="flex-1 bg-white">
      <Header/>
      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120 }}
        showsVerticalScrollIndicator={false}
      >
        {/* ── Banner Carousel ── */}
        <View className="mx-4 mt-4 rounded-2xl overflow-hidden border border-slate-200 h-36">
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
                    e.nativeEvent.contentOffset.x / BANNER_WIDTH
                  );
                  setCurrentAdIndex(index);
                }}
                renderItem={({ item }) => (
                  <Image
                    source={{ uri: item.image_url }}
                    style={{ width: BANNER_WIDTH, height: 144 }}
                    resizeMode="cover"
                  />
                )}
              />
              {/* Dot indicators */}
              {ads.length > 1 && (
                <View
                  style={{
                    position: 'absolute',
                    bottom: 8,
                    left: 0,
                    right: 0,
                    flexDirection: 'row',
                    justifyContent: 'center',
                    gap: 5,
                  }}
                >
                  {ads.map((_, i) => (
                    <View
                      key={i}
                      style={{
                        width: i === currentAdIndex ? 16 : 6,
                        height: 6,
                        borderRadius: 3,
                        backgroundColor:
                          i === currentAdIndex
                            ? '#ffffff'
                            : 'rgba(255,255,255,0.5)',
                      }}
                    />
                  ))}
                </View>
              )}
            </>
          )}
        </View>

        <View className="mt-5 px-4">
          <Text className="text-base font-ibm-bold text-slate-900 mb-3">หมวดหมู่</Text>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} className="flex-row">
            {categories.map((item) => (
              <TouchableOpacity key={item.id} className="bg-white border border-slate-200 rounded-full flex-row items-center px-4 py-1.5 mr-2 shadow-sm">
                <Text className="text-sm mr-1">{item.icon}</Text>
                <Text className="text-xs font-ibm-bold text-slate-800">{item.name}</Text>
              </TouchableOpacity>
            ))}
            <TouchableOpacity className="bg-slate-200 w-8 h-8 rounded-full items-center justify-center shadow-sm">
              <FontAwesome name="chevron-right" size={12} color="#475569" />
            </TouchableOpacity>
          </ScrollView>
        </View>

        <View className="mt-5 px-4">
          <Text className="text-base font-ibm-bold text-slate-900 mb-3">สินค้าขายดี</Text>

          {loading ? (
            <ActivityIndicator size="small" color="#5b8c4d" className="py-4" />
          ) : (
            <View className="flex-row justify-between flex-wrap">
              {popularProducts.map((item) => (
                <View key={item.id} className="bg-[#f8fafc] border border-slate-200 rounded-xl p-2 items-center w-[23%] shadow-sm mb-2">
                  <Image
                    source={{ uri: item.image_url }}
                    className="w-12 h-12 rounded-lg bg-slate-100 mb-1"
                    resizeMode="cover"
                  />
                  <Text className="text-[9px] font-ibm-bold text-slate-800 text-center" numberOfLines={1}>
                    {item.name}
                  </Text>
                  <Text className="text-[8px] font-ibm text-slate-400 text-center" numberOfLines={1}>
                    {item.shop_name}
                  </Text>
                  <Text className="text-[10px] font-ibm-bold text-[#5b8c4d] mt-0.5">
                    ฿{item.price}
                  </Text>
                </View>
              ))}
            </View>
          )}
        </View>

        <View className="mt-6 px-4">
          <Text className="text-base font-ibm-bold text-green-800 text-center mb-4">โฆษณาสินค้า</Text>
          <View className="flex-row flex-wrap justify-between">
            {adCards.map((item, index) => (
              <View
                key={item.id}
                className={`bg-[#ffe1e1] rounded-3xl p-4 w-[48%] h-36 justify-between mb-4 relative shadow-sm border ${
                  index === 2 ? 'border-2 border-blue-500' : 'border-slate-100'
                }`}
              >
                <Text className="text-xs font-ibm text-slate-900 leading-tight">
                  {item.text}
                </Text>
                <View className="absolute bottom-2 right-2">
                  <Text className="text-5xl">🍒</Text>
                </View>
              </View>
            ))}
          </View>
        </View>
      </ScrollView>
      <BottomNavigation/>
    </View>
  );
}
