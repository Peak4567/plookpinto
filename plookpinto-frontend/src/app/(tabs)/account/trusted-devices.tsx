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

import { colors } from '../../../theme/tokens';
import { ScreenHeader } from '../../../components/ui';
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={'อุปกรณ์ที่เชื่อถือ'}/>

      {!ready || loading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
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
          <Text className="text-small font-kanit text-ink-3 mb-3 leading-5">
            อุปกรณ์เหล่านี้จะข้ามการยืนยัน OTP ได้ภายใน 30 วันนับจากวันที่เพิ่ม หากไม่รู้จักอุปกรณ์ใด ให้ยกเลิกทันที
          </Text>

          {error ? <Text className="font-kanit text-small text-sale mb-3">{error}</Text> : null}

          {devices.length === 0 && !error ? (
            <View className="bg-white rounded-card border border-line p-6 items-center">
              <Text className="font-kanit-medium text-body text-ink-3">ไม่มีอุปกรณ์ที่เชื่อถือ</Text>
            </View>
          ) : (
            <View className="bg-white rounded-card border border-line overflow-hidden">
              {devices.map((device, index) => (
                <View
                  key={device.id}
                  className={`p-4 flex-row items-center justify-between ${index !== devices.length - 1 ? 'border-b border-line' : ''}`}
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-body font-kanit-medium text-ink" numberOfLines={1}>
                      {device.label || 'อุปกรณ์ที่ไม่ระบุชื่อ'}
                    </Text>
                    <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                      เพิ่มเมื่อ {formatDate(device.created_at)}
                    </Text>
                    <Text className="text-caption font-kanit text-ink-3">
                      ใช้ล่าสุด {formatDate(device.last_used_at)} · หมดอายุ {formatDate(device.expires_at)}
                    </Text>
                  </View>
                  <TouchableOpacity
                    onPress={() => revoke(device)}
                    disabled={revokingId !== null}
                    className="px-3 py-2 rounded-card border border-sale"
                  >
                    {revokingId === device.id ? (
                      <ActivityIndicator size="small" color={colors.sale} />
                    ) : (
                      <Text className="text-small font-kanit-medium text-sale">ยกเลิก</Text>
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
