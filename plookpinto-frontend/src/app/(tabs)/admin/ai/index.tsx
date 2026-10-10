import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { getAiSettings, setAiChatEnabled, updateAiSettings } from '../../../../lib/api/admin';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';

const MODEL_OPTIONS = [
  { id: 'claude-haiku-5-5', label: 'Claude Haiku 5.5 (ประหยัดที่สุด, แนะนำ)' },
  { id: 'claude-sonnet-5-5', label: 'Claude Sonnet 5.5 (ฉลาดกว่า ค่าใช้จ่ายสูงกว่า)' },
];

const UNSET_MODEL_ID = 'SET_MODEL_ID';

export default function AdminAiSettingsScreen() {
  const router = useRouter();
  const [isFetching, setIsFetching] = useState(true);
  const [isSaving, setIsSaving] = useState(false);
  const [loadError, setLoadError] = useState<string | null>(null);
  const saveSubmitRef = useRef(false);

  const [enabled, setEnabled] = useState(false);
  const [modelId, setModelId] = useState('');
  const [maxTokens, setMaxTokens] = useState('1024');
  const [maxToolRounds, setMaxToolRounds] = useState('4');
  const [dailyMessageLimit, setDailyMessageLimit] = useState('30');
  const [perMinuteLimit, setPerMinuteLimit] = useState('5');
  const [historyMessages, setHistoryMessages] = useState('10');
  const [extraSystemPrompt, setExtraSystemPrompt] = useState('');

  const fetchSettings = useCallback(async () => {
    setIsFetching(true);
    setLoadError(null);
    try {
      const [settings, sysRes] = await Promise.all([
        getAiSettings(),
        supabase.from('system_settings').select('ai_chat_enabled').limit(1).maybeSingle(),
      ]);
      // A failed system_settings read must not be treated as "disabled" (saving would then turn it off).
      if (sysRes.error) throw new Error(sysRes.error.message);
      setModelId(settings.model_id);
      setMaxTokens(String(settings.max_tokens));
      setMaxToolRounds(String(settings.max_tool_rounds));
      setDailyMessageLimit(String(settings.daily_message_limit));
      setPerMinuteLimit(String(settings.per_minute_limit));
      setHistoryMessages(String(settings.history_messages));
      setExtraSystemPrompt(settings.extra_system_prompt ?? '');
      setEnabled(!!sysRes.data?.ai_chat_enabled);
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
    if (enabled && (!modelId.trim() || modelId.trim() === UNSET_MODEL_ID)) {
      Alert.alert('ข้อผิดพลาด', 'กรุณาเลือกโมเดล AI ก่อนเปิดใช้งาน');
      return;
    }
    // Bounds mirror the DB CHECK constraints in
    // supabase/migrations/20261010000800_ai_chat.sql (ai_settings table) exactly, so a value
    // that passes here can never be rejected by the database constraint.
    const numFields: [string, string, number, number][] = [
      [maxTokens, 'จำนวนโทเคนสูงสุด', 128, 4096],
      [maxToolRounds, 'จำนวนรอบเรียกเครื่องมือสูงสุด', 1, 8],
      [dailyMessageLimit, 'โควต้าข้อความต่อวัน', 1, 1000],
      [perMinuteLimit, 'โควต้าข้อความต่อนาที', 1, 60],
      [historyMessages, 'จำนวนข้อความย้อนหลังที่จำ', 0, 50],
    ];
    const parsed: number[] = [];
    for (const [value, label, min, max] of numFields) {
      const n = Number(value);
      if (!Number.isInteger(n) || n < min || n > max) {
        Alert.alert('ข้อผิดพลาด', `กรุณากรอก "${label}" ให้ถูกต้อง (${min}-${max})`);
        return;
      }
      parsed.push(n);
    }
    const [maxTokensNum, maxToolRoundsNum, dailyLimitNum, perMinuteNum, historyNum] = parsed;

    saveSubmitRef.current = true;
    setIsSaving(true);
    // Two independent writes (ai_settings row + system_settings.ai_chat_enabled) — report which
    // one failed instead of a single generic error, since one can succeed while the other fails.
    let settingsSaved = false;
    try {
      await updateAiSettings({
        model_id: modelId.trim(),
        max_tokens: maxTokensNum,
        max_tool_rounds: maxToolRoundsNum,
        daily_message_limit: dailyLimitNum,
        per_minute_limit: perMinuteNum,
        history_messages: historyNum,
        extra_system_prompt: extraSystemPrompt.trim(),
      });
      settingsSaved = true;
      await setAiChatEnabled(enabled);
      Alert.alert('สำเร็จ', 'บันทึกการตั้งค่าผู้ช่วย AI เรียบร้อยแล้ว');
    } catch (err) {
      const message = toThaiMessage(err);
      Alert.alert(
        'ข้อผิดพลาด',
        settingsSaved
          ? `บันทึกค่าโมเดล/ขีดจำกัดสำเร็จ แต่บันทึกสถานะเปิด/ปิดไม่สำเร็จ: ${message}`
          : `บันทึกค่าโมเดล/ขีดจำกัดไม่สำเร็จ (ยังไม่ได้บันทึกสถานะเปิด/ปิด): ${message}`
      );
    } finally {
      saveSubmitRef.current = false;
      setIsSaving(false);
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
          <Text className="font-ibm-bold text-base text-slate-800">ตั้งค่าผู้ช่วย AI</Text>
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
          <FontAwesome name="comment-o" size={18} color="#5b8c4d" />
          <Text className="font-ibm-bold text-base text-slate-800 ml-2">ตั้งค่าผู้ช่วย AI</Text>
        </View>
        <View className="w-14" />
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 60 }} showsVerticalScrollIndicator={false}>
        {modelId === UNSET_MODEL_ID && (
          <View className="mb-4 bg-amber-50 border border-amber-100 rounded-xl p-3">
            <Text className="font-ibm text-xs text-amber-700">
              ยังไม่ได้เลือกโมเดล AI — กรุณาเลือกโมเดลก่อนเปิดใช้งานผู้ช่วย AI
            </Text>
          </View>
        )}

        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดใช้งานผู้ช่วย AI</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ควบคุมการแสดงปุ่ม "ถามผู้ช่วย AI" ทั้งระบบ</Text>
            </View>
            <Switch trackColor={{ false: '#cbd5e1', true: '#86efac' }} thumbColor={enabled ? '#10b981' : '#f1f5f9'} onValueChange={setEnabled} value={enabled} />
          </View>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-2 mt-4 ml-1">โมเดล AI</Text>
          <View style={{ gap: 8 }}>
            {MODEL_OPTIONS.map((opt) => (
              <TouchableOpacity
                key={opt.id}
                onPress={() => setModelId(opt.id)}
                className={`py-3 px-4 rounded-xl border ${modelId === opt.id ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
              >
                <Text className={`font-ibm-bold text-xs ${modelId === opt.id ? 'text-emerald-600' : 'text-slate-500'}`}>{opt.label}</Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-3">ขีดจำกัดการใช้งาน</Text>

          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">โควต้าข้อความต่อวัน / ผู้ใช้</Text>
            <TextInput value={dailyMessageLimit} onChangeText={setDailyMessageLimit} keyboardType="number-pad" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">โควต้าข้อความต่อนาที / ผู้ใช้</Text>
            <TextInput value={perMinuteLimit} onChangeText={setPerMinuteLimit} keyboardType="number-pad" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำนวนโทเคนสูงสุดต่อคำตอบ</Text>
            <TextInput value={maxTokens} onChangeText={setMaxTokens} keyboardType="number-pad" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View className="mb-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำนวนรอบเรียกใช้เครื่องมือค้นหาสูงสุด</Text>
            <TextInput value={maxToolRounds} onChangeText={setMaxToolRounds} keyboardType="number-pad" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
          <View>
            <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">จำนวนข้อความย้อนหลังที่จำไว้ในบทสนทนา</Text>
            <TextInput value={historyMessages} onChangeText={setHistoryMessages} keyboardType="number-pad" className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800" />
          </View>
        </View>

        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-2">พรอมป์เพิ่มเติม (ไม่บังคับ)</Text>
          <Text className="font-ibm text-[10px] text-slate-400 mb-3">
            เพิ่มเติมต่อจากพรอมป์หลักของระบบ เช่น กำหนดน้ำเสียงเฉพาะของร้าน หรือข้อควรระวังเพิ่มเติม
          </Text>
          <TextInput
            value={extraSystemPrompt}
            onChangeText={setExtraSystemPrompt}
            multiline
            numberOfLines={4}
            textAlignVertical="top"
            className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800"
            style={{ minHeight: 100 }}
          />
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
