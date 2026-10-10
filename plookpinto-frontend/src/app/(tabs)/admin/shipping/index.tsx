import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  adminShippingConfigGet,
  adminShippingConfigSetSecret,
  adminShippingConfigTestCarrier,
  adminShippingConfigUpdateCarrier,
} from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import type { Carrier, SecretStatus } from '../../../../types/api';

export default function AdminShippingScreen() {
  const router = useRouter();
  const [isFetching, setIsFetching] = useState(true);
  const [carriers, setCarriers] = useState<Carrier[]>([]);
  const [secrets, setSecrets] = useState<Record<string, SecretStatus>>({});
  const [busyCode, setBusyCode] = useState<string | null>(null);

  const [secretModalVisible, setSecretModalVisible] = useState(false);
  const [secretTargetCode, setSecretTargetCode] = useState<string | null>(null);
  const [secretInput, setSecretInput] = useState('');

  const [testModalVisible, setTestModalVisible] = useState(false);
  const [testTargetCode, setTestTargetCode] = useState<string | null>(null);
  const [testTrackingNo, setTestTrackingNo] = useState('');
  const [testing, setTesting] = useState(false);

  const fetchAll = useCallback(async () => {
    setIsFetching(true);
    try {
      const { carriers: rows, secrets: secretStatus } = await adminShippingConfigGet();
      setCarriers(rows);
      setSecrets(secretStatus);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchAll();
  }, [fetchAll]);

  const toggleEnabled = async (carrier: Carrier) => {
    setBusyCode(carrier.code);
    try {
      const { carrier: updated } = await adminShippingConfigUpdateCarrier({ code: carrier.code, is_enabled: !carrier.is_enabled });
      setCarriers((prev) => prev.map((c) => (c.code === updated.code ? updated : c)));
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setBusyCode(null);
    }
  };

  const openSecretModal = (code: string) => {
    setSecretTargetCode(code);
    setSecretInput('');
    setSecretModalVisible(true);
  };

  const confirmSetSecret = async () => {
    if (!secretTargetCode) return;
    if (!secretInput.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกค่า API key ก่อนบันทึก');
      return;
    }
    try {
      const status = await adminShippingConfigSetSecret({ code: secretTargetCode, value: secretInput.trim() });
      setSecrets((prev) => ({ ...prev, [secretTargetCode]: status }));
      setSecretModalVisible(false);
      Alert.alert('สำเร็จ', 'บันทึกกุญแจ API เรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    }
  };

  const handleClearSecret = (code: string) => {
    Alert.alert('ลบกุญแจ API', 'ต้องการลบกุญแจ API ของผู้ให้บริการขนส่งนี้หรือไม่?', [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const status = await adminShippingConfigSetSecret({ code, value: '' });
            setSecrets((prev) => ({ ...prev, [code]: status }));
          } catch (err) {
            Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
          }
        },
      },
    ]);
  };

  const openTestModal = (code: string) => {
    setTestTargetCode(code);
    setTestTrackingNo('');
    setTestModalVisible(true);
  };

  const confirmTest = async () => {
    if (!testTargetCode || !testTrackingNo.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกหมายเลขพัสดุสำหรับทดสอบ');
      return;
    }
    setTesting(true);
    try {
      const result = await adminShippingConfigTestCarrier({ code: testTargetCode, tracking_no: testTrackingNo.trim() });
      Alert.alert(result.ok ? 'เชื่อมต่อสำเร็จ' : 'เชื่อมต่อไม่สำเร็จ', `${result.message_th}\nพบ ${result.events_count} รายการ`);
      setTestModalVisible(false);
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setTesting(false);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="truck" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">ตั้งค่าขนส่ง</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {carriers.map((carrier) => {
          const secret = carrier.adapter !== 'manual' ? secrets[carrier.code] : null;
          const busy = busyCode === carrier.code;
          return (
            <View key={carrier.code} className="bg-white rounded-xl border border-slate-200 mb-4 p-4">
              <View className="flex-row items-center justify-between pb-3 border-b border-slate-100">
                <View className="flex-1 pr-4">
                  <Text className="font-ibm-bold text-sm text-slate-800">{carrier.name_th}</Text>
                  <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">รหัส: {carrier.code} · ระบบ: {carrier.adapter}</Text>
                </View>
                {busy ? (
                  <ActivityIndicator size="small" color="#5b8c4d" />
                ) : (
                  <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={carrier.is_enabled ? '#10b981' : '#f1f5f9'} onValueChange={() => toggleEnabled(carrier)} value={carrier.is_enabled} />
                )}
              </View>

              {carrier.adapter !== 'manual' && (
                <View className="mt-3">
                  <View className="flex-row items-center justify-between mb-2">
                    <Text className="font-ibm-bold text-xs text-slate-600">กุญแจ API</Text>
                    <Text className={`font-ibm-bold text-[10px] ${secret?.is_set ? 'text-emerald-600' : 'text-slate-400'}`}>
                      {secret?.is_set ? `ตั้งค่าแล้ว (...${secret.last4})` : 'ยังไม่ตั้งค่า'}
                    </Text>
                  </View>
                  <View className="flex-row" style={{ gap: 8 }}>
                    <TouchableOpacity onPress={() => openSecretModal(carrier.code)} className="flex-1 bg-[#6b9649] py-2.5 rounded-xl items-center">
                      <Text className="font-ibm-bold text-xs text-white">ตั้งค่ากุญแจ</Text>
                    </TouchableOpacity>
                    <TouchableOpacity onPress={() => openTestModal(carrier.code)} className="bg-blue-50 border border-blue-100 py-2.5 px-4 rounded-xl items-center justify-center">
                      <Text className="font-ibm-bold text-xs text-blue-600">ทดสอบ</Text>
                    </TouchableOpacity>
                    {secret?.is_set && (
                      <TouchableOpacity onPress={() => handleClearSecret(carrier.code)} className="bg-red-50 border border-red-100 py-2.5 px-4 rounded-xl items-center justify-center">
                        <Text className="font-ibm-bold text-xs text-red-500">ลบ</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                </View>
              )}
            </View>
          );
        })}
      </ScrollView>

      <Modal visible={secretModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">ตั้งค่ากุญแจ API</Text>
              <TouchableOpacity onPress={() => setSecretModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <TextInput
              value={secretInput}
              onChangeText={setSecretInput}
              placeholder="กรอก API key ใหม่"
              placeholderTextColor="#94a3b8"
              secureTextEntry
              autoCapitalize="none"
              className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800 mb-6"
            />
            <TouchableOpacity onPress={confirmSetSecret} className="bg-[#6b9649] py-4 rounded-xl items-center">
              <Text className="font-ibm-bold text-sm text-white">บันทึกกุญแจ</Text>
            </TouchableOpacity>
          </View>
        </View>
      </Modal>

      <Modal visible={testModalVisible} animationType="slide" transparent>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10">
            <View className="flex-row items-center justify-between mb-5">
              <Text className="font-ibm-bold text-base text-slate-800">ทดสอบการติดตามพัสดุ</Text>
              <TouchableOpacity onPress={() => setTestModalVisible(false)}>
                <FontAwesome name="times" size={18} color="#94a3b8" />
              </TouchableOpacity>
            </View>
            <TextInput
              value={testTrackingNo}
              onChangeText={setTestTrackingNo}
              placeholder="เช่น EX123456789TH"
              placeholderTextColor="#94a3b8"
              autoCapitalize="characters"
              className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800 mb-6"
            />
            <TouchableOpacity onPress={confirmTest} disabled={testing} className={`py-4 rounded-xl items-center ${testing ? 'bg-slate-300' : 'bg-[#6b9649]'}`}>
              {testing ? <ActivityIndicator color="white" /> : <Text className="font-ibm-bold text-sm text-white">ทดสอบ</Text>}
            </TouchableOpacity>
          </View>
        </View>
      </Modal>
    </View>
  );
}
