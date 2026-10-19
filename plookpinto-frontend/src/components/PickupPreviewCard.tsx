import { FontAwesome } from '@expo/vector-icons';
import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import type { PickupPreview } from '../types/api';

const THAI_DAYS = ['อาทิตย์', 'จันทร์', 'อังคาร', 'พุธ', 'พฤหัสบดี', 'ศุกร์', 'เสาร์'];
const THAI_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** 'YYYY-MM-DD' → 'จันทร์ 19 ต.ค. 2569' (Buddhist year). Pure calendar math, device-timezone safe. */
export function formatPickupDateThai(iso: string | null | undefined): string {
  if (!iso || !/^\d{4}-\d{2}-\d{2}$/.test(iso)) return '-';
  const [y, m, d] = iso.split('-').map(Number);
  const dow = new Date(Date.UTC(y, m - 1, d)).getUTCDay();
  return `${THAI_DAYS[dow]} ${d} ${THAI_MONTHS_SHORT[m - 1]} ${y + 543}`;
}

/** Bangkok date-time (ISO) → 'd ต.ค. 2569 HH:MI น.'. */
export function formatBkkDateTimeThai(iso: string | null | undefined): string {
  if (!iso) return '-';
  const dt = new Date(iso);
  if (Number.isNaN(dt.getTime())) return '-';
  const bkk = new Date(dt.getTime() + 7 * 60 * 60 * 1000);
  const hh = String(bkk.getUTCHours()).padStart(2, '0');
  const mm = String(bkk.getUTCMinutes()).padStart(2, '0');
  return `${bkk.getUTCDate()} ${THAI_MONTHS_SHORT[bkk.getUTCMonth()]} ${bkk.getUTCFullYear() + 543} ${hh}:${mm} น.`;
}

/** 'HH:MI' → 'HH:MI น.' */
export function formatTimeThai(hhmm: string | null | undefined): string {
  return hhmm ? `${hhmm} น.` : '-';
}

interface PickupPreviewCardProps {
  preview: PickupPreview | null;
  loading: boolean;
  onRetry?: () => void;
}

/**
 * Cart preview of the school pickup date (PORT-V3-PLAN §3.3). It is an ESTIMATE: the real date is
 * fixed when payment succeeds (`confirm_payment`). Shows the closed message when school delivery is off.
 */
export default function PickupPreviewCard({ preview, loading, onRetry }: PickupPreviewCardProps) {
  if (loading && !preview) {
    return (
      <View className="bg-white rounded-xl border border-slate-200 p-4 mt-3 items-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }

  if (!preview) {
    return (
      <View className="bg-white rounded-xl border border-red-200 p-3 mt-3 flex-row items-center justify-between">
        <Text className="font-ibm text-xs text-red-500 flex-1 pr-2">โหลดข้อมูลวันรับสินค้าไม่สำเร็จ</Text>
        {onRetry && (
          <TouchableOpacity onPress={onRetry} accessibilityRole="button" className="bg-[#5b8c4d] rounded-xl px-3 py-1.5">
            <Text className="font-ibm-bold text-[11px] text-white">ลองใหม่</Text>
          </TouchableOpacity>
        )}
      </View>
    );
  }

  if (!preview.enabled) {
    return (
      <View className="bg-amber-50 rounded-xl border border-amber-200 p-4 mt-3 flex-row items-start">
        <FontAwesome name="ban" size={14} color="#b45309" style={{ marginTop: 2 }} />
        <View className="ml-2.5 flex-1">
          <Text className="font-ibm-bold text-xs text-amber-800">ขณะนี้ปิดรับสินค้าที่โรงเรียน</Text>
          <Text className="font-ibm text-[11px] text-amber-700 mt-1 leading-4">
            กรุณาเลือกจัดส่งถึงบ้าน หรือลองสั่งซื้อใหม่ภายหลัง
          </Text>
        </View>
      </View>
    );
  }

  const windowText = `${formatTimeThai(preview.pickup_start_time)} – ${formatTimeThai(preview.pickup_deadline_time)}`;

  return (
    <View className="bg-white rounded-xl border border-slate-200 p-4 mt-3">
      <View className="flex-row items-center mb-3">
        <View className="w-8 h-8 rounded-full bg-[#eef4ea] items-center justify-center">
          <FontAwesome name="calendar-check-o" size={14} color="#365c2c" />
        </View>
        <Text className="font-ibm-bold text-xs text-slate-800 ml-2.5 flex-1">วันรับสินค้าโดยประมาณ</Text>
      </View>

      {preview.pickup_date ? (
        <Text className="font-ibm-bold text-base text-[#365c2c]" accessibilityRole="text">
          {formatPickupDateThai(preview.pickup_date)}
        </Text>
      ) : (
        <Text className="font-ibm text-xs text-slate-500">ยังไม่มีรอบรับว่างในช่วงนี้ กรุณาลองใหม่ภายหลัง</Text>
      )}

      <View className="flex-row items-start mt-3">
        <FontAwesome name="map-marker" size={12} color="#64748b" style={{ marginTop: 2, width: 16 }} />
        <Text className="font-ibm text-[11px] text-slate-600 ml-1 flex-1 leading-4">{preview.location}</Text>
      </View>
      <View className="flex-row items-start mt-1.5">
        <FontAwesome name="clock-o" size={12} color="#64748b" style={{ marginTop: 2, width: 16 }} />
        <Text className="font-ibm text-[11px] text-slate-600 ml-1 flex-1 leading-4">รับได้ {windowText}</Text>
      </View>

      {preview.is_after_cutoff && (
        <View className="flex-row items-start bg-amber-50 border border-amber-100 rounded-lg p-2.5 mt-3">
          <FontAwesome name="info-circle" size={12} color="#b45309" style={{ marginTop: 2 }} />
          <Text className="font-ibm text-[11px] text-amber-800 ml-2 flex-1 leading-4">
            หลัง {formatTimeThai(preview.order_cutoff_time)} ออเดอร์จะนับเป็นวันถัดไป
          </Text>
        </View>
      )}

      {preview.cap_remaining !== null && preview.cap_remaining > 0 && preview.cap_remaining <= 10 && (
        <Text className="font-ibm-bold text-[11px] text-orange-600 mt-2">เหลือรอบรับอีก {preview.cap_remaining} รายการ</Text>
      )}

      <Text className="font-ibm text-[10px] text-slate-400 mt-3 leading-4">
        วันนี้เป็นค่าประมาณ วันรับจริงจะกำหนดเมื่อชำระเงินสำเร็จ
      </Text>
    </View>
  );
}
