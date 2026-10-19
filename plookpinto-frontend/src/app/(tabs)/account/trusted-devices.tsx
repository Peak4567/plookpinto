import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, RefreshControl, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import * as Device from 'expo-device';
import { useRequireAuth } from '../../../hooks/useRequireAuth';
import { authListDevices, authRevokeDevice } from '../../../lib/api/auth';
import { toThaiMessage } from '../../../lib/errors';
import { clearTrustedDeviceSecret } from '../../../lib/secureStorage';
import type { TrustedDevice } from '../../../types/api';

function formatDate(iso: string | null): string {
  if (!iso) return '-';
  const d = new Date(iso);
  if (Number.isNaN(d.getTime())) return '-';
  return d.toLocaleString('th-TH', { dateStyle: 'medium', timeStyle: 'short' });
}

/** Trusted devices of the account (K Q2): list and revoke. Revoking forces OTP on that device. */
export default function TrustedDevicesScreen() {
  const router = useRouter();
  const { ready } = useRequireAuth();

  const [devices, setDevices] = useState<TrustedDevice[]>([]);
  const [loading, setLoading] = useState(true);
  const [refreshing, setRefreshing] = useState(false);
  const [revokingId, setRevokingId] = useState<string | null>(null);
  const [error, setError] = useState<string | null>(null);

  const load = useCallback(async () => {
    setError(null);
    try {
      const out = await authListDevices();
      setDevices(out.devices);
    } catch (err) {
      setError(toThaiMessage(err));
    } finally {
      setLoading(false);
      setRefreshing(false);
    }
  }, []);

  useEffect(() => {
    if (ready) void load();
  }, [ready, load]);

  const revoke = (device: TrustedDevice) => {
    Alert.alert('ยกเลิกอุปกรณ์ที่เชื่อถือ', `ต้องการยกเลิก "${device.label || 'อุปกรณ์นี้'}" หรือไม่? ครั้งถัดไปที่เข้าสู่ระบบจากอุปกรณ์นี้ต้องใช้รหัส OTP`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ยกเลิกอุปกรณ์',
        style: 'destructive',
        onPress: async () => {
          setRevokingId(device.id);
          try {
            await authRevokeDevice({ device_id: device.id });
            const remaining = devices.filter((d) => d.id !== device.id);
            setDevices(remaining);
            // The local secret belongs to this device: drop it when this device (matched by the label it was
            // registered with) or every device is revoked, so the next login asks for OTP.
            const thisDeviceLabel = Device.modelName ?? 'อุปกรณ์นี้';
            if (remaining.length === 0 || device.label === thisDeviceLabel) {
              await clearTrustedDeviceSecret();
            }
          } catch (err) {
            Alert.alert('ผิดพลาด', toThaiMessage(err));
          } finally {
            setRevokingId(null);
          }
        },
      },
    ]);
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="text-lg font-ibm-bold text-slate-800">อุปกรณ์ที่เชื่อถือ</Text>
        <View className="w-10" />
      </View>

      {!ready || loading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView
          className="flex-1"
          contentContainerStyle={{ padding: 16, paddingBottom: 40 }}
          refreshControl={
            <RefreshControl
              refreshing={refreshing}
              onRefresh={() => {
                setRefreshing(true);
                void load();
              }}
            />
          }
        >
          <Text className="text-xs font-ibm text-slate-500 mb-3 leading-5">
            อุปกรณ์เหล่านี้จะข้ามการยืนยัน OTP ได้ภายใน 30 วันนับจากวันที่เพิ่ม หากไม่รู้จักอุปกรณ์ใด ให้ยกเลิกทันที
          </Text>

          {error ? <Text className="font-ibm text-xs text-red-600 mb-3">{error}</Text> : null}

          {devices.length === 0 && !error ? (
            <View className="bg-white rounded-xl border border-slate-200 p-6 items-center">
              <Text className="font-ibm-bold text-sm text-slate-500">ไม่มีอุปกรณ์ที่เชื่อถือ</Text>
            </View>
          ) : (
            <View className="bg-white rounded-xl border border-slate-200 overflow-hidden">
              {devices.map((device, index) => (
                <View
                  key={device.id}
                  className={`p-4 flex-row items-center justify-between ${index !== devices.length - 1 ? 'border-b border-slate-100' : ''}`}
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-sm font-ibm-bold text-slate-800" numberOfLines={1}>
                      {device.label || 'อุปกรณ์ที่ไม่ระบุชื่อ'}
                    </Text>
                    <Text className="text-[11px] font-ibm text-slate-500 mt-0.5">
                      เพิ่มเมื่อ {formatDate(device.created_at)}
                    </Text>
                    <Text className="text-[11px] font-ibm text-slate-500">
                      ใช้ล่าสุด {formatDate(device.last_used_at)} · หมดอายุ {formatDate(device.expires_at)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => revoke(device)}
                    disabled={revokingId !== null}
                    className="px-3 py-2 rounded-lg border border-red-200"
                  >
                    {revokingId === device.id ? (
                      <ActivityIndicator size="small" color="#dc2626" />
                    ) : (
                      <Text className="text-xs font-ibm-bold text-red-500">ยกเลิก</Text>
                    )}
                  </TouchableOpacity>
                </View>
              ))}
            </View>
          )}
        </ScrollView>
      )}
    </View>
  );
}
