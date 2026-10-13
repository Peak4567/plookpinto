/**
 * "คูปองของฉัน" (package FE-3, DESIGN-V3.md E.4). Lists the signed-in user's coupons from
 * `list_my_coupons` (newest first). Active coupons are usable at the cart (one per order).
 */
import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';
import { listMyCoupons, type Coupon, type CouponStatus } from '../../../lib/api/coupons';
import { toThaiMessage } from '../../../lib/errors';
import { formatThaiDateShort } from '../../../lib/labels';

const COUPON_STATUS_LABEL: Record<CouponStatus, string> = {
  active: 'ใช้ได้',
  used: 'ใช้แล้ว',
  expired: 'หมดอายุ',
  void: 'ยกเลิก',
};

const COUPON_STATUS_CHIP: Record<CouponStatus, { bg: string; text: string }> = {
  active: { bg: 'bg-[#eef4ea]', text: 'text-[#365c2c]' },
  used: { bg: 'bg-slate-100', text: 'text-slate-500' },
  expired: { bg: 'bg-slate-100', text: 'text-slate-500' },
  void: { bg: 'bg-red-50', text: 'text-red-500' },
};

function CouponCard({ coupon }: { coupon: Coupon }) {
  const chip = COUPON_STATUS_CHIP[coupon.status];
  const isActive = coupon.status === 'active';
  return (
    <View className={`bg-white rounded-xl border p-4 mb-3 ${isActive ? 'border-[#5b8c4d]' : 'border-slate-200'}`}>
      <View className="flex-row items-center justify-between">
        <Text className={`font-ibm-bold text-lg ${isActive ? 'text-[#5b8c4d]' : 'text-slate-400'}`}>
          ฿{coupon.amount.toLocaleString()}
        </Text>
        <View className={`rounded-full px-3 py-1 ${chip.bg}`}>
          <Text className={`font-ibm-bold text-[11px] ${chip.text}`}>{COUPON_STATUS_LABEL[coupon.status]}</Text>
        </View>
      </View>

      <View className="mt-3 bg-[#f8f9fa] rounded-lg border border-dashed border-slate-300 px-3 py-2.5 items-center">
        <Text selectable className={`font-ibm-bold text-base tracking-[3px] ${isActive ? 'text-slate-800' : 'text-slate-400'}`}>
          {coupon.code}
        </Text>
      </View>
      <Text className="font-ibm text-[10px] text-slate-400 text-center mt-1">แตะค้างเพื่อคัดลอกรหัส</Text>

      <Text className="font-ibm text-xs text-slate-500 mt-3">
        {coupon.status === 'used' && coupon.used_at
          ? `ใช้เมื่อ ${formatThaiDateShort(coupon.used_at)}`
          : `หมดอายุ ${formatThaiDateShort(coupon.expires_at)}`}
      </Text>
      {coupon.note ? <Text className="font-ibm text-[11px] text-slate-400 mt-1">{coupon.note}</Text> : null}
    </View>
  );
}

export default function CouponsScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const [coupons, setCoupons] = useState<Coupon[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setIsLoading(true);
    setHasError(null);
    try {
      setCoupons(await listMyCoupons());
    } catch (error) {
      setHasError(toThaiMessage(error));
    } finally {
      setIsLoading(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (status === 'signedIn') void load();
    }, [load, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const active = coupons.filter((c) => c.status === 'active');
  const inactive = coupons.filter((c) => c.status !== 'active');

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity
          onPress={() => (router.canGoBack() ? router.back() : router.replace('/wallet'))}
          className="flex-row items-center"
        >
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">คูปองของฉัน</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">{hasError}</Text>
          <TouchableOpacity onPress={() => void load()} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : coupons.length === 0 ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="ticket" size={40} color="#b1c2a3" />
          <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">ยังไม่มีคูปอง</Text>
          <Text className="font-ibm text-xs text-slate-400 mt-1 text-center leading-5">
            คูปองจะปรากฏที่นี่เมื่อได้รับจากการคืนเงินหรือโปรโมชัน
          </Text>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          <Text className="font-ibm-bold text-sm text-slate-800 mb-2">ใช้ได้ ({active.length})</Text>
          {active.length === 0 ? (
            <Text className="font-ibm text-xs text-slate-400 mb-4">ยังไม่มีคูปองที่ใช้ได้</Text>
          ) : (
            active.map((coupon) => <CouponCard key={coupon.id} coupon={coupon} />)
          )}

          {inactive.length > 0 ? (
            <>
              <Text className="font-ibm-bold text-sm text-slate-800 mt-4 mb-2">ใช้แล้วหรือหมดอายุ ({inactive.length})</Text>
              {inactive.map((coupon) => (
                <CouponCard key={coupon.id} coupon={coupon} />
              ))}
            </>
          ) : null}

          <Text className="font-ibm text-[11px] text-slate-400 text-center mt-4">
            ใช้ได้ 1 คูปองต่อ 1 ออเดอร์ ที่หน้าตะกร้า
          </Text>
        </ScrollView>
      )}
    </View>
  );
}
