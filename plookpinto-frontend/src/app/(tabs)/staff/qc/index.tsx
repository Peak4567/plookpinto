import { Ionicons } from '@expo/vector-icons';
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

import { colors } from '../../../../theme/tokens';
import { DoodleFill, HeaderBackdrop, ScreenHeader } from '../../../../components/ui';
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
      className={`flex-1 py-2.5 items-center rounded-card ${tab === key ? 'bg-white' : ''}`}
    >
      <Text className={`font-kanit-medium text-body ${tab === key ? 'text-brand' : 'text-ink-3'}`}>{label}</Text>
    </TouchableOpacity>
  );

  return (
    <View className="flex-1 bg-page">
      <HeaderBackdrop tone="work">
        <ScreenHeader title="ตรวจรับ / ตีกลับสินค้า" variant="transparent" />
        <View className="px-4 pb-3">
        <View className="flex-row bg-card rounded-card p-1">
          {tabButton('new', 'บันทึกใหม่')}
          {tabButton('history', 'ประวัติ 7 วัน')}
        </View>
        </View>
      </HeaderBackdrop>

      {tab === 'new' ? (
        <ScrollView contentContainerStyle={{ flexGrow: 1, padding: 16 }}>
          <TouchableOpacity
            onPress={() => router.push('/staff/qc/new' as Href)}
            className="bg-brand rounded-card py-5 items-center flex-row justify-center active:bg-brand-dark"
          >
            <Ionicons name="add-circle-outline" size={18} color="white" />
            <Text className="font-kanit-medium text-title text-white ml-2">บันทึกการตรวจรับสินค้า</Text>
          </TouchableOpacity>
          <Text className="font-kanit text-small text-ink-3 mt-4 leading-5">
            เลือกสินค้า ระบุจำนวนที่รับผ่านและตีกลับ หากตีกลับต้องระบุเหตุผลและแนบรูปหลักฐาน 1–5 รูป
            ระบบจะตัดสต็อกตามจำนวนที่ตีกลับโดยอัตโนมัติ
          </Text>
          <DoodleFill />
        </ScrollView>
      ) : (
        <ScrollView
          contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
              tintColor={colors.brand}
            />
          }
        >
          {loading && records === null && (
            <View className="items-center py-16">
              <ActivityIndicator size="large" color={colors.brand} />
            </View>
          )}

          {error && (
            <View className="bg-sale-soft border border-sale rounded-card p-3 mb-3 flex-row items-center justify-between">
              <Text className="flex-1 font-kanit-medium text-small text-sale mr-2">{error}</Text>
              <TouchableOpacity onPress={() => void load()} className="bg-red-100 rounded-card px-3 py-1.5">
                <Text className="font-kanit-medium text-small text-sale">ลองใหม่</Text>
              </TouchableOpacity>
            </View>
          )}

          {records && records.length === 0 && (
            <View className="items-center py-16">
              <Ionicons name="checkbox-outline" size={28} color={colors.ink4} />
              <Text className="font-kanit-medium text-body text-ink-3 mt-3">ยังไม่มีรายการตรวจรับใน 7 วันนี้</Text>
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
          <DoodleFill />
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
      className="bg-white rounded-card border border-line p-4 mb-3"
    >
      <View className="flex-row items-start justify-between">
        <View className="flex-1 mr-2">
          <Text className="font-kanit-medium text-body text-ink" numberOfLines={2}>
            {record.product_name}
          </Text>
          <Text className="font-kanit text-caption text-ink-3 mt-0.5" numberOfLines={1}>
            {record.shop_name ?? 'ไม่ระบุร้าน'} · {formatThaiDateShort(record.recorded_at)} {formatTimeHM(record.recorded_at)}
          </Text>
        </View>
        <Ionicons name={expanded ? 'chevron-up' : 'chevron-down'} size={12} color={colors.ink4} />
      </View>

      <View className="flex-row items-center mt-3" style={{ gap: 8 }}>
        <View className="bg-brand-soft rounded-card px-2 py-1">
          <Text className="font-kanit-medium text-caption text-brand">ผ่าน {record.accepted_qty}</Text>
        </View>
        <View className={`rounded-card px-2 py-1 ${record.rejected_qty > 0 ? 'bg-red-100' : 'bg-page'}`}>
          <Text className={`font-kanit-medium text-caption ${record.rejected_qty > 0 ? 'text-sale' : 'text-ink-3'}`}>
            ตีกลับ {record.rejected_qty}
          </Text>
        </View>
        {record.reason && (
          <Text className="font-kanit text-caption text-ink-2">{QC_REASON_LABEL[record.reason]}</Text>
        )}
      </View>

      {record.shortfall_qty > 0 && (
        <View className="bg-warn-soft border border-amber-200 rounded-card px-2.5 py-1.5 mt-2">
          <Text className="font-kanit-medium text-caption text-warn">
            ตีกลับเกินสต็อก {record.shortfall_qty} ชิ้น · แจ้งแอดมินให้จัดการออเดอร์
          </Text>
        </View>
      )}

      {expanded && (
        <View className="mt-3 border-t border-line pt-3">
          {record.note ? <Text className="font-kanit text-small text-ink-2 mb-2">หมายเหตุ: {record.note}</Text> : null}
          <Text className="font-kanit text-caption text-ink-3 mb-2">
            ตัดสต็อก {record.stock_deducted} ชิ้น · บันทึกโดย {record.recorded_by_name ?? '-'}
          </Text>
          {record.photo_paths.length > 0 ? (
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {record.photo_paths.map((path) => (
                <QcPhoto key={path} path={path} />
              ))}
            </View>
          ) : (
            <Text className="font-kanit text-caption text-ink-3">ไม่มีรูปหลักฐาน</Text>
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
    <View className="w-20 h-20 rounded-card bg-page items-center justify-center px-1">
      {failed ? (
        <Text className="font-kanit text-caption text-ink-3 text-center">ไม่มีสิทธิ์ดูรูปนี้</Text>
      ) : (
        <ActivityIndicator size="small" color={colors.ink4} />
      )}
    </View>
  );
}
