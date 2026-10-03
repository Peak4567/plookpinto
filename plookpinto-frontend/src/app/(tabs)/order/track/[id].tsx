import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Animated, Dimensions, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { supabase } from '../../../../lib/supabase';
import { firstParam } from '../../../../lib/validate';
const SCREEN_WIDTH = Dimensions.get('window').width;

const TILE_SIZE = 256;
const ZOOM = 12;
const PIXEL_PADDING = 190;
const MAP_MAX_HEIGHT = 380;

const START = { lat: 13.913, lon: 100.518, label: 'จุดเริ่มต้น (โรงเรียนชลประทานวิทยา)' };
const END = { lat: 14.0208, lon: 100.525, label: 'ปทุมธานี (ที่อยู่จัดส่ง)' };

const STATUS_LABEL: Record<string, string> = {
  paid: 'รอเริ่มจัดส่ง',
  shipped: 'กำลังจัดส่ง',
  completed: 'จัดส่งสำเร็จแล้ว',
  cancelled: 'ยกเลิกแล้ว',
};

function lon2px(lon: number, zoom: number) {
  return ((lon + 180) / 360) * Math.pow(2, zoom) * TILE_SIZE;
}
function lat2px(lat: number, zoom: number) {
  const rad = (lat * Math.PI) / 180;
  return ((1 - Math.log(Math.tan(rad) + 1 / Math.cos(rad)) / Math.PI) / 2) * Math.pow(2, zoom) * TILE_SIZE;
}

function buildMapLayout() {
  const startPx = { x: lon2px(START.lon, ZOOM), y: lat2px(START.lat, ZOOM) };
  const endPx = { x: lon2px(END.lon, ZOOM), y: lat2px(END.lat, ZOOM) };

  const minX = Math.min(startPx.x, endPx.x) - PIXEL_PADDING;
  const maxX = Math.max(startPx.x, endPx.x) + PIXEL_PADDING;
  const minY = Math.min(startPx.y, endPx.y) - PIXEL_PADDING;
  const maxY = Math.max(startPx.y, endPx.y) + PIXEL_PADDING;

  const tileXMin = Math.floor(minX / TILE_SIZE);
  const tileXMax = Math.floor(maxX / TILE_SIZE);
  const tileYMin = Math.floor(minY / TILE_SIZE);
  const tileYMax = Math.floor(maxY / TILE_SIZE);

  const originX = tileXMin * TILE_SIZE;
  const originY = tileYMin * TILE_SIZE;
  const mosaicWidth = (tileXMax - tileXMin + 1) * TILE_SIZE;
  const mosaicHeight = (tileYMax - tileYMin + 1) * TILE_SIZE;

  const tiles: { x: number; y: number; left: number; top: number }[] = [];
  for (let x = tileXMin; x <= tileXMax; x++) {
    for (let y = tileYMin; y <= tileYMax; y++) {
      tiles.push({ x, y, left: (x - tileXMin) * TILE_SIZE, top: (y - tileYMin) * TILE_SIZE });
    }
  }

  const startLocal = { x: startPx.x - originX, y: startPx.y - originY };
  const endLocal = { x: endPx.x - originX, y: endPx.y - originY };

  const scaleByWidth = (SCREEN_WIDTH - 32) / mosaicWidth;
  const scaleByHeight = MAP_MAX_HEIGHT / mosaicHeight;
  const scale = Math.min(scaleByWidth, scaleByHeight);

  return { tiles, mosaicWidth, mosaicHeight, startLocal, endLocal, scale };
}

interface OrderDetail {
  id: string;
  order_no: string;
  total_amount: string;
  status: string;
  created_at: string;
  items: { id: number; product_name: string; qty: number }[];
}

export default function OrderTrackScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ id: string | string[] }>();
  const id = firstParam(params.id);
  const [order, setOrder] = useState<OrderDetail | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [reloadKey, setReloadKey] = useState(0);
  const progress = useRef(new Animated.Value(0.08)).current;
  const [progressPct, setProgressPct] = useState(8);

  const layout = useMemo(() => buildMapLayout(), []);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;
      const fetchOrder = async () => {
        setIsLoading(true);
        setHasError(false);
        if (!id) {
          if (isActive) {
            setHasError(true);
            setIsLoading(false);
          }
          return;
        }
        try {
          const { data, error } = await supabase
            .from('orders')
            .select('id, order_no, total_amount, status, created_at, order_items(*)')
            .eq('id', id)
            .maybeSingle();
          if (!isActive) return;
          if (error || !data) {
            setHasError(true);
            setOrder(null);
          } else {
            setOrder({ ...(data as any), items: (data as any).order_items || [] });
          }
        } catch (error) {
          console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
          if (isActive) setHasError(true);
        } finally {
          if (isActive) setIsLoading(false);
        }
      };
      fetchOrder();
      return () => {
        isActive = false;
      };
    }, [id, reloadKey])
  );

  React.useEffect(() => {
    if (!order) return;
    const listenerId = progress.addListener(({ value }) => setProgressPct(Math.round(value * 100)));

    if (order.status === 'completed') {
      Animated.timing(progress, { toValue: 1, duration: 600, useNativeDriver: false }).start();
    } else if (order.status === 'shipped') {
      Animated.timing(progress, { toValue: 0.88, duration: 9000, useNativeDriver: false }).start();
    } else {
      progress.setValue(0.03);
    }
    return () => progress.removeListener(listenerId);
  }, [order?.status]);

  const markerLeft = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [layout.startLocal.x, layout.endLocal.x],
  });
  const markerTop = progress.interpolate({
    inputRange: [0, 1],
    outputRange: [layout.startLocal.y, layout.endLocal.y],
  });

  const dx = layout.endLocal.x - layout.startLocal.x;
  const dy = layout.endLocal.y - layout.startLocal.y;
  const lineLength = Math.sqrt(dx * dx + dy * dy);
  const lineAngle = (Math.atan2(dy, dx) * 180) / Math.PI;

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        </TouchableOpacity>
        <Text className="text-base font-ibm-bold text-slate-800">ติดตามการจัดส่ง</Text>
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError || !order ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">
            ไม่พบข้อมูลคำสั่งซื้อ หรือเกิดข้อผิดพลาดในการโหลดข้อมูล
          </Text>
          <TouchableOpacity
            onPress={() => setReloadKey((k) => k + 1)}
            className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl"
          >
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <View
            style={{
              width: layout.mosaicWidth * layout.scale,
              height: layout.mosaicHeight * layout.scale,
              alignSelf: 'center',
              marginTop: 16,
              borderRadius: 16,
              overflow: 'hidden',
              backgroundColor: '#e2e8f0',
            }}
          >
            <View
              style={{
                width: layout.mosaicWidth,
                height: layout.mosaicHeight,
                transform: [{ scale: layout.scale }],
                transformOrigin: 'top left' as any,
              }}
            >
              {layout.tiles.map((t) => (
                <Image
                  key={`${t.x}-${t.y}`}
                  source={{ uri: `https://basemaps.cartocdn.com/rastertiles/voyager/${ZOOM}/${t.x}/${t.y}.png` }}
                  style={{ position: 'absolute', left: t.left, top: t.top, width: TILE_SIZE, height: TILE_SIZE }}
                />
              ))}

              <View
                style={{
                  position: 'absolute',
                  left: (layout.startLocal.x + layout.endLocal.x) / 2 - lineLength / 2,
                  top: (layout.startLocal.y + layout.endLocal.y) / 2 - 1,
                  width: lineLength,
                  height: 2,
                  backgroundColor: '#5b8c4d',
                  opacity: 0.6,
                  borderRadius: 2,
                  transform: [{ rotate: `${lineAngle}deg` }],
                }}
              />

              <View style={{ position: 'absolute', left: layout.startLocal.x - 12, top: layout.startLocal.y - 24 }}>
                <FontAwesome name="map-marker" size={26} color="#365c2c" />
              </View>
              <View style={{ position: 'absolute', left: layout.endLocal.x - 12, top: layout.endLocal.y - 24 }}>
                <FontAwesome name="flag-checkered" size={22} color="#d97706" />
              </View>

              <Animated.View
                style={{
                  position: 'absolute',
                  left: markerLeft,
                  top: markerTop,
                  transform: [{ translateX: -14 }, { translateY: -14 }],
                  width: 28,
                  height: 28,
                  borderRadius: 14,
                  backgroundColor: '#5b8c4d',
                  alignItems: 'center',
                  justifyContent: 'center',
                }}
              >
                <FontAwesome name="motorcycle" size={14} color="#ffffff" />
              </Animated.View>
            </View>
          </View>

          <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4">
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-sm text-slate-800">{order.order_no}</Text>
              <View className="bg-[#eef4ea] rounded-full px-3 py-1">
                <Text className="font-ibm-bold text-[11px] text-[#365c2c]">{STATUS_LABEL[order.status] || order.status}</Text>
              </View>
            </View>

            <View className="flex-row items-start mb-2">
              <FontAwesome name="map-marker" size={14} color="#365c2c" style={{ marginTop: 2, width: 18 }} />
              <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1">{START.label}</Text>
            </View>
            <View className="flex-row items-start mb-4">
              <FontAwesome name="flag-checkered" size={14} color="#d97706" style={{ marginTop: 2, width: 18 }} />
              <Text className="font-ibm text-xs text-slate-600 ml-1 flex-1">{END.label}</Text>
            </View>

            <View className="bg-[#f1f5f2] rounded-full h-2 overflow-hidden">
              <Animated.View
                style={{
                  height: '100%',
                  borderRadius: 999,
                  backgroundColor: '#5b8c4d',
                  width: progress.interpolate({ inputRange: [0, 1], outputRange: ['0%', '100%'] }),
                }}
              />
            </View>
            <Text className="font-ibm text-[11px] text-slate-400 mt-1.5">{progressPct}% ของเส้นทาง</Text>

            <View className="border-t border-slate-100 mt-4 pt-3">
              {order.items.map((item) => (
                <View key={item.id} className="flex-row justify-between mb-1">
                  <Text className="font-ibm text-xs text-slate-600 flex-1" numberOfLines={1}>{item.product_name}</Text>
                  <Text className="font-ibm text-xs text-slate-400 ml-2">x{item.qty}</Text>
                </View>
              ))}
              <View className="flex-row justify-between mt-2">
                <Text className="font-ibm-bold text-xs text-slate-700">ยอดชำระ</Text>
                <Text className="font-ibm-bold text-xs text-[#5b8c4d]">฿{Number(order.total_amount).toLocaleString()}</Text>
              </View>
            </View>
          </View>
        </ScrollView>
      )}
    </View>
  );
}
