/**
 * Read-only shipment timeline for home-delivery orders (PORT-V3-PLAN §3.10, FE-7).
 * Calls the `track-shipment` Edge Function; it never changes order state.
 * The server caches per order (15 min) and allows one carrier fetch per minute, so the refresh
 * button is disabled for 60 seconds after each press.
 */
import { Ionicons } from '@expo/vector-icons';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { ApiError } from '../lib/api/core';
import { type TrackEvent, type TrackShipmentOutput, trackShipment } from '../lib/api/tracking';
import { CARRIER_LABEL } from '../lib/shipping';
import { toThaiMessage } from '../lib/errors';
import { formatBkkDateTimeThai } from './PickupPreviewCard';

import { colors } from '../theme/tokens';
const REFRESH_COOLDOWN_MS = 60 * 1000;

/** Newest first; events without a timestamp keep their carrier order at the end. */
function sortNewestFirst(events: TrackEvent[]): TrackEvent[] {
  return events
    .map((e, i) => ({ e, i, t: e.at ? Date.parse(e.at) : NaN }))
    .sort((a, b) => {
      const at = Number.isFinite(a.t) ? a.t : -Infinity;
      const bt = Number.isFinite(b.t) ? b.t : -Infinity;
      if (at !== bt) return bt > at ? 1 : -1;
      return a.i - b.i;
    })
    .map((x) => x.e);
}

function errorText(err: unknown): string {
  if (err instanceof ApiError && err.code === 'RATE_LIMITED') {
    return 'ตรวจสอบพัสดุบ่อยเกินไป กรุณารอ 1 นาทีแล้วลองใหม่';
  }
  return toThaiMessage(err);
}

interface ShipmentTrackingProps {
  orderId: number;
  /** Shown as the carrier name when the API does not return one. */
  carrier?: string | null;
  trackingNumber: string;
}

export default function ShipmentTracking({ orderId, carrier, trackingNumber }: ShipmentTrackingProps) {
  const [data, setData] = useState<TrackShipmentOutput | null>(null);
  const [isLoading, setIsLoading] = useState(true);
  const [error, setError] = useState<string | null>(null);
  const [cooldownUntil, setCooldownUntil] = useState(0);
  const [now, setNow] = useState(() => Date.now());
  const requestSeq = useRef(0);

  const load = useCallback(async () => {
    const seq = ++requestSeq.current;
    setIsLoading(true);
    setError(null);
    try {
      const res = await trackShipment(orderId);
      if (seq !== requestSeq.current) return;
      setData(res);
    } catch (err) {
      if (seq !== requestSeq.current) return;
      setError(errorText(err));
    } finally {
      if (seq === requestSeq.current) setIsLoading(false);
    }
  }, [orderId]);

  useEffect(() => {
    setData(null);
    setCooldownUntil(0);
    load();
  }, [load, trackingNumber]);

  const onRefresh = () => {
    const t = Date.now();
    setNow(t);
    setCooldownUntil(t + REFRESH_COOLDOWN_MS);
    load();
  };

  // Ticks only while the cooldown is running.
  useEffect(() => {
    if (cooldownUntil <= Date.now()) return;
    const timer = setInterval(() => {
      const t = Date.now();
      setNow(t);
      if (t >= cooldownUntil) clearInterval(timer);
    }, 1000);
    return () => clearInterval(timer);
  }, [cooldownUntil]);

  const cooling = cooldownUntil > now;
  const secondsLeft = cooling ? Math.ceil((cooldownUntil - now) / 1000) : 0;
  const carrierName = CARRIER_LABEL[data?.carrier ?? carrier ?? ''] ?? data?.carrier ?? carrier ?? 'ไปรษณีย์ไทย';
  const events = data ? sortNewestFirst(data.events ?? []) : [];

  return (
    <View className="mx-4 mt-4 bg-white rounded-card border border-line p-4">
      <View className="flex-row items-center justify-between mb-3">
        <View className="flex-row items-center flex-1 pr-2">
          <View className="w-9 h-9 rounded-full bg-info-soft items-center justify-center">
            <Ionicons name="car-outline" size={14} color={colors.info} />
          </View>
          <View className="ml-3 flex-1">
            <Text className="font-kanit-medium text-body text-ink">การเคลื่อนไหวของพัสดุ</Text>
            <Text className="font-kanit text-caption text-ink-3 mt-0.5" numberOfLines={1}>
              {carrierName} · {trackingNumber}
            </Text>
          </View>
        </View>
        <TouchableOpacity
          onPress={onRefresh}
          disabled={isLoading || cooling}
          accessibilityRole="button"
          accessibilityLabel="รีเฟรชข้อมูลพัสดุ"
          className={`px-3 py-2 rounded-card border ${isLoading || cooling ? 'border-line bg-page' : 'border-brand bg-white'}`}
        >
          {isLoading ? (
            <ActivityIndicator size="small" color={colors.brand} />
          ) : (
            <Text className={`font-kanit-medium text-caption ${cooling ? 'text-ink-3' : 'text-brand'}`}>
              {cooling ? `รอ ${secondsLeft} วินาที` : 'รีเฟรช'}
            </Text>
          )}
        </TouchableOpacity>
      </View>

      {error && (
        <View className="bg-sale-soft border border-sale rounded-card p-3 mb-3">
          <Text className="font-kanit text-small text-sale">{error}</Text>
        </View>
      )}

      {!isLoading && data && !data.trackable && (
        <Text className="font-kanit text-small text-ink-3 leading-5">
          ยังไม่มีข้อมูลการเคลื่อนไหวของพัสดุ (ระบบจะแสดงเมื่อผู้ให้บริการเริ่มอัปเดต)
        </Text>
      )}

      {data?.trackable && data.stale && (
        <View className="bg-warn-soft border border-amber-200 rounded-card p-2.5 mb-3">
          <Text className="font-kanit text-caption text-warn leading-4">
            เชื่อมต่อผู้ให้บริการไม่ได้ชั่วคราว แสดงข้อมูลล่าสุดที่บันทึกไว้
          </Text>
        </View>
      )}

      {data?.trackable && events.length === 0 && !isLoading && (
        <Text className="font-kanit text-small text-ink-3">ยังไม่มีเหตุการณ์ของพัสดุนี้</Text>
      )}

      {events.map((ev, idx) => {
        const isLast = idx === events.length - 1;
        const isLatest = idx === 0;
        return (
          <View key={`${ev.at ?? 'na'}-${idx}`} className="flex-row">
            <View className="items-center mr-3">
              <View className={`w-3 h-3 rounded-full mt-1 ${isLatest ? 'bg-info' : 'bg-slate-300'}`} />
              {!isLast && <View className="w-0.5 flex-1 bg-slate-200" />}
            </View>
            <View className={`flex-1 ${isLast ? '' : 'pb-4'}`}>
              <Text className={`text-small ${isLatest ? 'font-kanit-medium text-ink' : 'font-kanit text-ink-2'}`}>
                {ev.description || ev.status}
              </Text>
              {!!ev.location && <Text className="font-kanit text-caption text-ink-3 mt-0.5">{ev.location}</Text>}
              {!!ev.at && <Text className="font-kanit text-caption text-ink-3 mt-0.5">{formatBkkDateTimeThai(ev.at)}</Text>}
            </View>
          </View>
        );
      })}

      {data?.fetched_at && !isLoading && (
        <Text className="font-kanit text-caption text-ink-3 mt-2">
          อัปเดตเมื่อ {formatBkkDateTimeThai(data.fetched_at)}
        </Text>
      )}
    </View>
  );
}
