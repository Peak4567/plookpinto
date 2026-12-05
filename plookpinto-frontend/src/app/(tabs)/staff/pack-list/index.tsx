import { Ionicons } from '@expo/vector-icons';
import { useFocusEffect } from 'expo-router';
import React, { useCallback, useRef, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { staffPackList, type StaffPackListOutput } from '../../../../lib/api/staff';
import { toThaiMessage } from '../../../../lib/errors';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, HeaderBackdrop, ScreenHeader } from '../../../../components/ui';
const THAI_MONTHS = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

function shiftDate(iso: string, delta: number): string {
  const [y, m, d] = iso.split('-').map(Number);
  return new Date(Date.UTC(y, m - 1, d + delta)).toISOString().slice(0, 10);
}

function formatThaiDate(iso: string): string {
  const [y, m, d] = iso.split('-').map(Number);
  return `${d} ${THAI_MONTHS[m - 1]} ${y + 543}`;
}

/** Pack list for a pickup day: totals per product and per shop. Buyer data is never returned. */
export default function StaffPackListScreen() {
  const [date, setDate] = useState<string | null>(null);
  const [data, setData] = useState<StaffPackListOutput | null>(null);
  const [loading, setLoading] = useState(false);
  const [loadError, setLoadError] = useState(false);
  const requestSeqRef = useRef(0);

  const load = useCallback(
    async (targetDate: string | null) => {
      const requestId = ++requestSeqRef.current;
      setLoading(true);
      try {
        const res = await staffPackList(targetDate);
        if (requestId === requestSeqRef.current) {
          setData(res);
          setLoadError(false);
        }
      } catch (err) {
        if (requestId === requestSeqRef.current) {
          setLoadError(true);
          Alert.alert('ผิดพลาด', toThaiMessage(err));
        }
      } finally {
        if (requestId === requestSeqRef.current) setLoading(false);
      }
    },
    []
  );

  useFocusEffect(
    useCallback(() => {
      void load(date);
    }, [date, load])
  );

  const currentDate = data?.date ?? date ?? '';

  return (
    <View className="flex-1 bg-page">
      <HeaderBackdrop tone="work">
        <ScreenHeader title="รายการแพ็ก" variant="transparent" />
        <View className="px-4 pb-3">
        <View className="flex-row items-center justify-between mt-1 bg-card rounded-section">
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, -1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="วันก่อนหน้า"
          >
            <Ionicons name="chevron-back" size={16} color={colors.brand} />
          </TouchableOpacity>
          <Text className="font-kanit-medium text-body text-ink">{currentDate ? formatThaiDate(currentDate) : 'กำลังโหลด...'}</Text>
          <TouchableOpacity
            onPress={() => setDate(shiftDate(currentDate, 1))}
            disabled={!currentDate}
            className="w-10 h-10 items-center justify-center"
            accessibilityRole="button"
            accessibilityLabel="วันถัดไป"
          >
            <Ionicons name="chevron-forward" size={16} color={colors.brand} />
          </TouchableOpacity>
        </View>
        {date !== null && (
          <TouchableOpacity onPress={() => setDate(null)} className="self-center -mt-1 mb-1">
            <Text className="font-kanit text-caption text-brand">กลับไปวันนี้</Text>
          </TouchableOpacity>
        )}
        </View>
      </HeaderBackdrop>

      {!data && loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : !data ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="warning-outline" size={28} color={colors.sale} />
          <Text className="font-kanit-medium text-title text-ink-2 mt-4">โหลดรายการไม่สำเร็จ</Text>
          <TouchableOpacity onPress={() => void load(date)} className="bg-brand rounded-card px-6 py-3 mt-5">
            <Text className="font-kanit-medium text-body text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }}
          refreshControl={<RefreshControl refreshing={loading} onRefresh={() => void load(date)} tintColor={colors.brand} />}
        >
          {loadError && (
            <View className="bg-sale-soft border border-sale rounded-card p-3 mb-3">
              <Text className="font-kanit-medium text-small text-sale">รีเฟรชไม่สำเร็จ แสดงข้อมูลล่าสุดที่โหลดได้</Text>
            </View>
          )}

          <View className="bg-white rounded-card border border-line p-4 mb-4">
            <Text className="font-kanit-medium text-small text-ink-3">ออเดอร์ทั้งหมดของวันนี้</Text>
            <Text className="font-kanit-medium text-h1 text-ink mt-1">{data.total_orders}</Text>
          </View>

          {data.total_orders === 0 ? (
            <View className="items-center py-16">
              <Ionicons name="file-tray-outline" size={28} color={colors.ink4} />
              <Text className="font-kanit-medium text-body text-ink-3 mt-3">ไม่มีออเดอร์รับที่โรงเรียนในวันนี้</Text>
            </View>
          ) : (
            <>
              <Text className="font-kanit-medium text-body text-ink mb-2">รวมตามร้านค้า</Text>
              <View className="bg-white rounded-card border border-line mb-4">
                {data.by_shop.map((s, idx) => (
                  <View
                    key={`shop-${s.shop_id ?? 'none'}-${idx}`}
                    className={`flex-row items-center justify-between px-4 py-3 ${idx > 0 ? 'border-t border-line' : ''}`}
                  >
                    <Text className="font-kanit-medium text-body text-ink-2 flex-1 mr-2" numberOfLines={1}>
                      {s.shop_name ?? 'ไม่ระบุร้าน'}
                    </Text>
                    <Text className="font-kanit-medium text-body text-brand">{s.total_qty} ชิ้น</Text>
                  </View>
                ))}
              </View>

              <Text className="font-kanit-medium text-body text-ink mb-2">รวมตามสินค้า</Text>
              {data.by_product.map((p, idx) => (
                <View
                  key={`prod-${p.product_id}-${p.shop_id ?? 'none'}-${idx}`}
                  className="bg-white rounded-card border border-line p-4 mb-2"
                >
                  <View className="flex-row items-start justify-between">
                    <View className="flex-1 mr-3">
                      <Text className="font-kanit-medium text-body text-ink" numberOfLines={2}>{p.product_name}</Text>
                      <Text className="font-kanit text-caption text-ink-3 mt-0.5" numberOfLines={1}>
                        {p.shop_name ?? 'ไม่ระบุร้าน'} · {p.order_count} ออเดอร์
                      </Text>
                    </View>
                    <Text className="font-kanit-medium text-lg text-brand">×{p.total_qty}</Text>
                  </View>
                  <Text className="font-kanit text-caption text-ink-3 mt-1">รับเข้าจุดรับแล้ว {p.received_qty} ชิ้น</Text>
                </View>
              ))}
            </>
          )}
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
