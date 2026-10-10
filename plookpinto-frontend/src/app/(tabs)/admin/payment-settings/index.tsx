import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  adminPaymentConfigGet,
  adminPaymentConfigSetSecret,
  adminPaymentConfigTestProvider,
  adminPaymentConfigUpdate,
} from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import type { PaymentSettings, SecretStatus } from '../../../../types/api';

type ProxyType = 'phone' | 'national_id' | 'ewallet';
type SlipProvider = 'none' | 'slipok' | 'easyslip';

const PROXY_LABELS: Record<ProxyType, string> = { phone: 'เบอร์โทรศัพท์', national_id: 'เลขบัตรประชาชน', ewallet: 'e-Wallet ID' };
const PROVIDER_LABELS: Record<SlipProvider, string> = { none: 'ตรวจสอบด้วยแอดมิน (manual)', slipok: 'SlipOK', easyslip: 'EasySlip' };

export default function AdminPaymentSettingsScreen() {
  const router = useRouter();
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saveSubmitRef = useRef(false);

  const [promptpayEnabled, setPromptpayEnabled] = useState(false);
  const [proxyType, setProxyType] = useState<ProxyType>('phone');
  const [proxyValue, setProxyValue] = useState('');
  const [receiverName, setReceiverName] = useState('');
  const [receiverLast4, setReceiverLast4] = useState('');
  const [slipProvider, setSlipProvider] = useState<SlipProvider>('none');
  const [slipokBranchId, setSlipokBranchId] = useState('');
  const [requireReceiverMatch, setRequireReceiverMatch] = useState(true);
  const [maxSlipAttempts, setMaxSlipAttempts] = useState('5');

  const [secrets, setSecrets] = useState<{ slipok: SecretStatus; easyslip: SecretStatus }>({
    slipok: { is_set: false, last4: null },
    easyslip: { is_set: false, last4: null },
  });
  const [slipokInput, setSlipokInput] = useState('');
  const [easyslipInput, setEasyslipInput] = useState('');
  const [testingProvider, setTestingProvider] = useState<SlipProvider | null>(null);

  const applySettings = (settings: PaymentSettings) => {
    setPromptpayEnabled(settings.promptpay_enabled);
    setProxyType(settings.promptpay_proxy_type ?? 'phone');
    setProxyValue(settings.promptpay_proxy_value ?? '');
    setReceiverName(settings.receiver_name ?? '');
    setReceiverLast4((settings.receiver_account_last4 ?? []).join(', '));
    setSlipProvider(settings.slip_provider);
    setSlipokBranchId(settings.slipok_branch_id ?? '');
    setRequireReceiverMatch(settings.require_receiver_match);
    setMaxSlipAttempts(String(settings.max_slip_attempts));
  };

  const fetchSettings = useCallback(async () => {
    setIsFetching(true);
    setLoadError(null);
    try {
      const { settings, secrets: secretStatus } = await adminPaymentConfigGet();
      applySettings(settings);
      setSecrets(secretStatus);
    } catch (err) {
      // Never fall back to the hard-coded defaults here: saving them would overwrite live config.
      setLoadError(toThaiMessage(err));
    } finally {
      setIsFetching(false);
    }
  }, []);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const handleSave = async () => {
    if (saveSubmitRef.current || loadError !== null) return;
    if (promptpayEnabled && !proxyValue.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกค่าพร้อมเพย์ (เบอร์โทร/เลขบัตร/e-Wallet) ก่อนเปิดใช้งาน');
      return;
    }
    const maxAttempts = Number(maxSlipAttempts);
    if (!Number.isInteger(maxAttempts) || maxAttempts < 1) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกจำนวนครั้งสูงสุดที่ส่งสลิปได้ให้ถูกต้อง');
      return;
    }

    saveSubmitRef.current = true;
    setIsSaving(true);
    // PromptPay proxy fields are only sent when a value is entered: the server requires type and
    // value together, so omitting both lets the admin save other settings while PromptPay is off.
    const proxyValueTrimmed = proxyValue.trim();
    const proxyFields = proxyValueTrimmed ? { promptpay_proxy_type: proxyType, promptpay_proxy_value: proxyValueTrimmed } : {};

    try {
      const { settings } = await adminPaymentConfigUpdate({
        promptpay_enabled: promptpayEnabled,
        ...proxyFields,
        receiver_name: receiverName.trim() || null,
        receiver_account_last4: receiverLast4
          .split(',')
          .map((s) => s.trim())
          .filter(Boolean),
        slip_provider: slipProvider,
        slipok_branch_id: slipokBranchId.trim() || null,
        require_receiver_match: requireReceiverMatch,
        max_slip_attempts: maxAttempts,
      });
      applySettings(settings);
      Alert.alert('สำเร็จ', 'บันทึกการตั้งค่าการชำระเงินเรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      saveSubmitRef.current = false;
      setIsSaving(false);
    }
  };

  const handleSetSecret = async (name: 'slipok' | 'easyslip') => {
    const value = name === 'slipok' ? slipokInput : easyslipInput;
    if (!value.trim()) {
      Alert.alert('ข้อผิดพลาด', 'กรุณากรอกค่า API key ก่อนบันทึก');
      return;
    }
    try {
      const status = await adminPaymentConfigSetSecret({ name, value: value.trim() });
      setSecrets((prev) => ({ ...prev, [name]: status }));
      if (name === 'slipok') setSlipokInput('');
      else setEasyslipInput('');
      Alert.alert('สำเร็จ', 'บันทึกกุญแจ API เรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    }
  };

  const handleClearSecret = (name: 'slipok' | 'easyslip') => {
    Alert.alert('ลบกุญแจ API', `ต้องการลบกุญแจ API ของ ${PROVIDER_LABELS[name]} หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const status = await adminPaymentConfigSetSecret({ name, value: '' });
            setSecrets((prev) => ({ ...prev, [name]: status }));
          } catch (err) {
            Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
          }
        },
      },
    ]);
  };

  const handleTestProvider = async (provider: 'slipok' | 'easyslip') => {
    setTestingProvider(provider);
    try {
      const result = await adminPaymentConfigTestProvider({ provider });
      // The server only checks that a key is stored; it does not call the provider.
      if (result.ok) {
        Alert.alert('บันทึกคีย์แล้ว (ยังไม่ได้ทดสอบกับผู้ให้บริการจริง)', result.message_th);
      } else {
        Alert.alert('ยังไม่พร้อมใช้งาน', result.message_th);
      }
    } catch (err) {
      Alert.alert('ข้อผิดพลาด', toThaiMessage(err));
    } finally {
      setTestingProvider(null);
    }
  };

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9] items-center justify-center">
        <ActivityIndicator size="large" color="#5b8c4d" />
      </View>
    );
  }

  if (loadError !== null) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
          <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
          <Text className="font-ibm-bold text-base text-slate-800">ตั้งค่าการชำระเงิน</Text>
          <View className="w-14" />
        </View>
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดการตั้งค่าไม่สำเร็จ</Text>
          <Text className="font-ibm text-xs text-slate-500 mt-2 text-center">{loadError}</Text>
          <Text className="font-ibm text-xs text-slate-400 mt-2 text-center">
            ยังไม่สามารถบันทึกได้จนกว่าจะโหลดค่าปัจจุบันสำเร็จ
          </Text>
          <TouchableOpacity onPress={fetchSettings} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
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
          <FontAwesome name="qrcode" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">ตั้งค่าการชำระเงิน</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดใช้งานพร้อมเพย์</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ให้ผู้ซื้อชำระเงินผ่าน QR พร้อมเพย์</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={promptpayEnabled ? '#10b981' : '#f1f5f9'} onValueChange={setPromptpayEnabled} value={promptpayEnabled} />
          </View>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-2 mt-4 ml-1">ประเภทผู้รับเงิน</Text>
          <View className="flex-row mb-4" style={{ gap: 8 }}>
            {(['phone', 'national_id', 'ewallet'] as ProxyType[]).map((t) => (
              <TouchableOpacity
                key={t}
                onPress={() => setProxyType(t)}
                className={`flex-1 py-3 rounded-xl border items-center ${proxyType === t ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-[11px] ${proxyType === t ? 'text-emerald-600' : 'text-slate-500'}`}>{PROXY_LABELS[t]}</Text>
              </TouchableOpacity>
            ))}
          </View>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ค่าพร้อมเพย์ ({PROXY_LABELS[proxyType]})</Text>
          <TextInput
            value={proxyValue}
            onChangeText={setProxyValue}
            keyboardType="number-pad"
            placeholder={proxyType === 'phone' ? '0812345678' : proxyType === 'national_id' ? '13 หลัก' : '15 หลัก'}
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800 mb-4"
          />

          <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">ชื่อผู้รับเงิน (แสดงให้ผู้ซื้อเห็น)</Text>
          <TextInput
            value={receiverName}
            onChangeText={setReceiverName}
            placeholder="เช่น บจก. พลุกพินโต"
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800 mb-4"
          />

          <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">เลขบัญชี 4 ตัวท้าย (คั่นด้วยจุลภาคได้หลายบัญชี)</Text>
          <TextInput
            value={receiverLast4}
            onChangeText={setReceiverLast4}
            placeholder="เช่น 1234, 5678"
            placeholderTextColor="#94a3b8"
            className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800"
          />
        </View>

        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-3">ผู้ให้บริการตรวจสอบสลิป</Text>
          <View className="flex-row mb-4" style={{ gap: 8 }}>
            {(['none', 'slipok', 'easyslip'] as SlipProvider[]).map((p) => (
              <TouchableOpacity
                key={p}
                onPress={() => setSlipProvider(p)}
                className={`flex-1 py-3 rounded-xl border items-center ${slipProvider === p ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-[11px] text-center ${slipProvider === p ? 'text-emerald-600' : 'text-slate-500'}`}>{PROVIDER_LABELS[p]}</Text>
              </TouchableOpacity>
            ))}
          </View>

          {slipProvider === 'slipok' && (
            <View className="mb-4">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">SlipOK Branch ID</Text>
              <TextInput
                value={slipokBranchId}
                onChangeText={setSlipokBranchId}
                placeholderTextColor="#94a3b8"
                className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800"
              />
            </View>
          )}

          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">ต้องตรวจสอบผู้รับเงินตรงกัน</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ปิดไว้จะยอมรับสลิปแม้ชื่อผู้รับไม่ตรงทั้งหมด (เสี่ยงกว่า)</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={requireReceiverMatch ? '#10b981' : '#f1f5f9'} onValueChange={setRequireReceiverMatch} value={requireReceiverMatch} />
          </View>

          <View className="mt-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำนวนครั้งสูงสุดที่ส่งสลิปตรวจสอบได้ต่อคำสั่งซื้อ</Text>
            <TextInput
              value={maxSlipAttempts}
              onChangeText={setMaxSlipAttempts}
              keyboardType="number-pad"
              className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800"
            />
          </View>
        </View>

        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-1">กุญแจ API (เก็บเป็นความลับ)</Text>
          <Text className="font-ibm text-[10px] text-slate-400 mb-4">
            ระบบจะไม่แสดงค่ากุญแจที่บันทึกไว้แล้ว เห็นเพียงว่า "ตั้งค่าแล้ว" และเลข 4 ตัวท้ายเท่านั้น
          </Text>

          {(['slipok', 'easyslip'] as const).map((name) => (
            <View key={name} className="mb-5 pb-5 border-b border-slate-100 last:border-b-0 last:pb-0 last:mb-0">
              <View className="flex-row items-center justify-between mb-2">
                <Text className="font-ibm-bold text-xs text-slate-700">{PROVIDER_LABELS[name]}</Text>
                <Text className={`font-ibm-bold text-[10px] ${secrets[name].is_set ? 'text-emerald-600' : 'text-slate-400'}`}>
                  {secrets[name].is_set ? `ตั้งค่าแล้ว (...${secrets[name].last4})` : 'ยังไม่ตั้งค่า'}
                </Text>
              </View>
              <TextInput
                value={name === 'slipok' ? slipokInput : easyslipInput}
                onChangeText={name === 'slipok' ? setSlipokInput : setEasyslipInput}
                placeholder="กรอก API key ใหม่เพื่อบันทึก/แทนที่"
                placeholderTextColor="#94a3b8"
                secureTextEntry
                autoCapitalize="none"
                className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800 mb-2"
              />
              <View className="flex-row" style={{ gap: 8 }}>
                <TouchableOpacity onPress={() => handleSetSecret(name)} className="flex-1 bg-[#6b9649] py-2.5 rounded-xl items-center">
                  <Text className="font-ibm-bold text-xs text-white">บันทึกกุญแจ</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={() => handleTestProvider(name)}
                  disabled={testingProvider === name || !secrets[name].is_set}
                  className="bg-blue-50 border border-blue-100 py-2.5 px-4 rounded-xl items-center justify-center"
                >
                  {testingProvider === name ? <ActivityIndicator size="small" color="#2563eb" /> : (
                    <Text className="font-ibm-bold text-xs text-blue-600">ทดสอบ</Text>
                  )}
                </TouchableOpacity>
                {secrets[name].is_set && (
                  <TouchableOpacity onPress={() => handleClearSecret(name)} className="bg-red-50 border border-red-100 py-2.5 px-4 rounded-xl items-center justify-center">
                    <Text className="font-ibm-bold text-xs text-red-500">ลบ</Text>
                  </TouchableOpacity>
                )}
              </View>
            </View>
          ))}
        </View>

        <TouchableOpacity
          onPress={handleSave}
          disabled={isSaving}
          className={`p-4 rounded-xl items-center ${isSaving ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
        >
          {isSaving ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-base tracking-wider">บันทึกการตั้งค่า</Text>}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
