import { FontAwesome } from '@expo/vector-icons';
import { useFocusEffect, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Image,
  RefreshControl,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { QC_REASON_LABEL, staffListQcRecords, type QcRecordRow } from '../../../../lib/api/qc';
import { toThaiMessage } from '../../../../lib/errors';
import { getSignedUrl } from '../../../../lib/supabase';
import { formatThaiDateShort, formatTimeHM } from '../../../../lib/format';

type Tab = 'new' | 'history';

/** Staff QC: entry point to record a new check, and the staff's own records of the last 7 days.
 * Staff can only sign their own `<uid>/qc/` photos, so other staff's photos show a placeholder. */
export default function StaffQcScreen() {
  const router = useRouter();
  const [tab, setTab] = useState<Tab>('new');
  const [records, setRecords] = useState<QcRecordRow[] | null>(null);
  const [loading, setLoading] = useState(false);
  const [refreshing, setRefreshing] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [expandedId, setExpandedId] = useState<number | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setError(null);
    try {
      // Default window on the server = last 7 days.
      setRecords(await staffListQcRecords({ p_limit: 50 }));
    } catch (err) {
      setError(toThaiMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useFocusEffect(
    useCallback(() => {
      if (tab === 'history') void load();
    }, [tab, load])
  );

  const tabButton = (key: Tab, label: string) => (
    <TouchableOpacity
      onPress={() => setTab(key)}
      className={`flex-1 py-2.5 items-center rounded-lg ${tab === key ? 'bg-white' : ''}`}
    >
      <Text className={`font-ibm-bold text-sm ${tab === key ? 'text-[#5b8c4d]' : 'text-slate-500'}`}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 border-b border-slate-100">
        <View className="flex-row items-center justify-between mb-4">
          <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
          <Text className="font-ibm-bold text-base text-slate-800">ตรวจรับ / ตีกลับสินค้า</Text>
          <View style={{ width: 60 }} />
        </View>
        <View className="flex-row bg-slate-100 rounded-xl p-1">
          {tabButton('new', 'บันทึกใหม่')}
          {tabButton('history', 'ประวัติ 7 วัน')}
        </View>
      </View>

      {tab === 'new' ? (
        <ScrollView contentContainerStyle={{ padding: 16 }}>
          <TouchableOpacity
            onPress={() => router.push('/staff/qc/new' as Href)}
            className="bg-[#5b8c4d] rounded-xl py-5 items-center flex-row justify-center active:bg-[#4a733e]"
          >
            <FontAwesome name="plus-circle" size={18} color="white" />
            <Text className="font-ibm-bold text-base text-white ml-2">บันทึกการตรวจรับสินค้า</Text>
          </TouchableOpacity>
          <Text className="font-ibm text-xs text-slate-500 mt-4 leading-5">
            เลือกสินค้า ระบุจำนวนที่รับผ่านและตีกลับ หากตีกลับต้องระบุเหตุผลและแนบรูปหลักฐาน 1–5 รูป
            ระบบจะตัดสต็อกตามจำนวนที่ตีกลับโดยอัตโนมัติ
          </Text>
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor="#5b8c4d"
            />
          }
        >
          {loading && records === null && (
            <View className="items-center py-16">
              <ActivityIndicator size="large" color="#5b8c4d" />
            </View>
          )}

          {error && (
            <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3 flex-row items-center justify-between">
              <Text className="flex-1 font-ibm-bold text-xs text-red-600 mr-2">{error}</Text>
              <TouchableOpacity onPress={() => void load()} className="bg-red-100 rounded-lg px-3 py-1.5">
                <Text className="font-ibm-bold text-xs text-red-600">ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          )}

          {records && records.length === 0 && (
            <View className="items-center py-16">
              <FontAwesome name="check-square-o" size={28} color="#94a3b8" />
              <Text className="font-ibm-bold text-sm text-slate-500 mt-3">ยังไม่มีรายการตรวจรับใน 7 วันนี้</Text>
            </View>
          )}

          {records?.map((r) => (
            <QcRecordCard
              key={r.id}
              record={r}
              expanded={expandedId === r.id}
              onToggle={() => setExpandedId((prev) => (prev === r.id ? null : r.id))}
            />
          ))}
        </ScrollView>
      )}
    </View>
  );
}

function QcRecordCard({
  record,
  expanded,
  onToggle,
}: {
  record: QcRecordRow;
  expanded: boolean;
  onToggle: () => void;
}) {
  return (
    <TouchableOpacity
      onPress={onToggle}
      activeOpacity={0.8}
      className="bg-white rounded-xl border border-slate-200 p-4 mb-3"
    >
      <View className="flex-row items-start justify-between">
        <View className="flex-1 mr-2">
          <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={2}>
            {record.product_name}
          </Text>
          <Text className="font-ibm text-[11px] text-slate-500 mt-0.5" numberOfLines={1}>
            {record.shop_name ?? 'ไม่ระบุร้าน'} · {formatThaiDateShort(record.recorded_at)} {formatTimeHM(record.recorded_at)}
          </Text>
        </View>
        <FontAwesome name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color="#94a3b8" />
      </View>

      <View className="flex-row items-center mt-3" style={{ gap: 8 }}>
        <View className="bg-emerald-100 rounded-md px-2 py-1">
          <Text className="font-ibm-bold text-[11px] text-emerald-700">ผ่าน {record.accepted_qty}</Text>
        </View>
        <View className={`rounded-md px-2 py-1 ${record.rejected_qty > 0 ? 'bg-red-100' : 'bg-slate-100'}`}>
          <Text className={`font-ibm-bold text-[11px] ${record.rejected_qty > 0 ? 'text-red-700' : 'text-slate-500'}`}>
            ตีกลับ {record.rejected_qty}
          </Text>
        </View>
        {record.reason && (
          <Text className="font-ibm text-[11px] text-slate-600">{QC_REASON_LABEL[record.reason]}</Text>
        )}
      </View>

      {record.shortfall_qty > 0 && (
        <View className="bg-amber-50 border border-amber-200 rounded-lg px-2.5 py-1.5 mt-2">
          <Text className="font-ibm-bold text-[11px] text-amber-700">
            ตีกลับเกินสต็อก {record.shortfall_qty} ชิ้น · แจ้งแอดมินให้จัดการออเดอร์
          </Text>
        </View>
      )}

      {expanded && (
        <View className="mt-3 border-t border-slate-100 pt-3">
          {record.note ? <Text className="font-ibm text-xs text-slate-600 mb-2">หมายเหตุ: {record.note}</Text> : null}
          <Text className="font-ibm text-[11px] text-slate-400 mb-2">
            ตัดสต็อก {record.stock_deducted} ชิ้น · บันทึกโดย {record.recorded_by_name ?? '-'}
          </Text>
          {record.photo_paths.length > 0 ? (
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {record.photo_paths.map((path) => (
                <QcPhoto key={path} path={path} />
              ))}
            </View>
          ) : (
            <Text className="font-ibm text-[11px] text-slate-400">ไม่มีรูปหลักฐาน</Text>
          )}
        </View>
      )}
    </TouchableOpacity>
  );
}

/** Loads a short-lived signed URL when mounted (only rendered for expanded cards). */
function QcPhoto({ path }: { path: string }) {
  const [url, setUrl] = useState<string | null>(null);
  const [failed, setFailed] = useState(false);

  useEffect(() => {
    let active = true;
    getSignedUrl(path)
      .then((u) => {
        if (active) setUrl(u);
      })
      .catch(() => {
        if (active) setFailed(true);
      });
    return () => {
      active = false;
    };
  }, [path]);

  if (url) {
    return <Image source={{ uri: url }} style={{ width: 80, height: 80, borderRadius: 8 }} resizeMode="cover" />;
  }
  return (
    <View className="w-20 h-20 rounded-lg bg-slate-100 items-center justify-center px-1">
      {failed ? (
        <Text className="font-ibm text-[9px] text-slate-400 text-center">ไม่มีสิทธิ์ดูรูปนี้</Text>
      ) : (
        <ActivityIndicator size="small" color="#94a3b8" />
      )}
    </View>
  );
}
