import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import { ActivityIndicator, Alert, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';
import {
  AI_EXTRA_PROMPT_MAX_CHARS,
  AI_KEY_PREFIX,
  AI_MODEL_ID_PATTERN,
  type AiSettings,
  adminClearAiApiKey,
  adminSetAiApiKey,
  adminUpdateAiSettings,
  getAiSettings,
} from '../../../../lib/api/ai';
import { toThaiMessage } from '../../../../lib/errors';
import { getPublicSettings } from '../../../../lib/settings';

/** Bounds mirror `admin_update_ai_settings` validation (supabase/migrations/20261018001200_ai_chat.sql). */
const LIMITS = {
  maxTokens: { min: 128, max: 4096, label: 'จำนวนโทเคนสูงสุดต่อคำตอบ' },
  dailyMessageLimit: { min: 1, max: 1000, label: 'โควตาข้อความต่อวัน / ผู้ใช้' },
  perMinuteLimit: { min: 1, max: 60, label: 'โควตาข้อความต่อนาที / ผู้ใช้' },
  historyMessages: { min: 0, max: 50, label: 'จำนวนข้อความย้อนหลังที่จำไว้' },
  temperature: { min: 0, max: 2, label: 'ความสร้างสรรค์ (temperature)' },
} as const;

const KEY_MIN_CHARS = 20;
const KEY_MAX_CHARS = 300;

interface FormState {
  enabled: boolean;
  modelId: string;
  maxTokens: string;
  dailyMessageLimit: string;
  perMinuteLimit: string;
  historyMessages: string;
  temperature: string;
  extraSystemPrompt: string;
}

function toForm(s: AiSettings): FormState {
  return {
    enabled: s.enabled,
    modelId: s.model_id ?? '',
    maxTokens: String(s.max_tokens),
    dailyMessageLimit: String(s.daily_message_limit),
    perMinuteLimit: String(s.per_minute_limit),
    historyMessages: String(s.history_messages),
    temperature: String(s.temperature),
    extraSystemPrompt: s.extra_system_prompt ?? '',
  };
}

/** Parses an integer/decimal field; returns null when out of range or not a number. */
function parseBounded(raw: string, min: number, max: number, integer: boolean): number | null {
  const trimmed = raw.trim();
  if (trimmed === '') return null;
  const n = Number(trimmed);
  if (!Number.isFinite(n) || n < min || n > max) return null;
  if (integer && !Number.isInteger(n)) return null;
  return n;
}

function Field({
  label,
  hint,
  value,
  onChangeText,
  keyboardType = 'number-pad',
  multiline = false,
}: {
  label: string;
  hint?: string;
  value: string;
  onChangeText: (v: string) => void;
  keyboardType?: 'number-pad' | 'decimal-pad' | 'default';
  multiline?: boolean;
}) {
  return (
    <View className="mb-4">
      <Text className="font-ibm-bold text-xs text-slate-600 mb-2 ml-1">{label}</Text>
      <TextInput
        value={value}
        onChangeText={onChangeText}
        keyboardType={keyboardType}
        multiline={multiline}
        textAlignVertical={multiline ? 'top' : 'center'}
        accessibilityLabel={label}
        className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800"
        style={multiline ? { minHeight: 100 } : undefined}
      />
      {hint && <Text className="font-ibm text-[10px] text-slate-400 mt-1 ml-1">{hint}</Text>}
    </View>
  );
}

/** Admin: ตั้งค่าผู้ช่วย AI (เปิด/ปิด, โมเดล OpenRouter, คีย์ (write-only), โควตา). */
export default function AdminAiSettingsScreen() {
  const router = useRouter();
  const [isFetching, setIsFetching] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [settings, setSettings] = useState<AiSettings | null>(null);
  const [form, setForm] = useState<FormState | null>(null);
  const [isSaving, setIsSaving] = useState(false);
  const saveSubmitRef = useRef(false);

  const [keyInput, setKeyInput] = useState('');
  const [isSavingKey, setIsSavingKey] = useState(false);
  const [isClearingKey, setIsClearingKey] = useState(false);
  const keySubmitRef = useRef(false);

  const applySettings = useCallback((s: AiSettings) => {
    setSettings(s);
    setForm(toForm(s));
  }, []);

  const fetchSettings = useCallback(async () => {
    setIsFetching(true);
    setLoadError(null);
    try {
      applySettings(await getAiSettings());
    } catch (err) {
      // Never fall back to defaults: saving them would overwrite the live configuration.
      setSettings(null);
      setForm(null);
      setLoadError(toThaiMessage(err));
    } finally {
      setIsFetching(false);
    }
  }, [applySettings]);

  useEffect(() => {
    fetchSettings();
  }, [fetchSettings]);

  const update = (patch: Partial<FormState>) => setForm((prev) => (prev ? { ...prev, ...patch } : prev));

  const handleSave = async () => {
    if (saveSubmitRef.current || !form || !settings) return;

    const modelId = form.modelId.trim();
    if (modelId !== '' && !AI_MODEL_ID_PATTERN.test(modelId)) {
      Alert.alert('ข้อผิดพลาด', 'รูปแบบโมเดลไม่ถูกต้อง (ตัวอย่าง: anthropic/claude-haiku-5-5)');
      return;
    }
    if (form.enabled && (modelId === '' || !settings.api_key_set)) {
      Alert.alert('ยังเปิดใช้งานไม่ได้', 'กรุณาตั้งค่าคีย์ OpenRouter และระบุโมเดลก่อนเปิดใช้งานผู้ช่วย AI');
      return;
    }

    const maxTokens = parseBounded(form.maxTokens, LIMITS.maxTokens.min, LIMITS.maxTokens.max, true);
    const daily = parseBounded(form.dailyMessageLimit, LIMITS.dailyMessageLimit.min, LIMITS.dailyMessageLimit.max, true);
    const perMinute = parseBounded(form.perMinuteLimit, LIMITS.perMinuteLimit.min, LIMITS.perMinuteLimit.max, true);
    const history = parseBounded(form.historyMessages, LIMITS.historyMessages.min, LIMITS.historyMessages.max, true);
    const temperature = parseBounded(form.temperature, LIMITS.temperature.min, LIMITS.temperature.max, false);
    const checks: [number | null, (typeof LIMITS)[keyof typeof LIMITS]][] = [
      [maxTokens, LIMITS.maxTokens],
      [daily, LIMITS.dailyMessageLimit],
      [perMinute, LIMITS.perMinuteLimit],
      [history, LIMITS.historyMessages],
      [temperature, LIMITS.temperature],
    ];
    const bad = checks.find(([value]) => value === null);
    if (bad) {
      const bounds = bad[1];
      Alert.alert('ข้อผิดพลาด', `กรุณากรอก "${bounds.label}" ให้ถูกต้อง (${bounds.min}-${bounds.max})`);
      return;
    }

    const extraPrompt = form.extraSystemPrompt.trim();
    if (extraPrompt.length > AI_EXTRA_PROMPT_MAX_CHARS) {
      Alert.alert('ข้อผิดพลาด', `พรอมป์เพิ่มเติมต้องไม่เกิน ${AI_EXTRA_PROMPT_MAX_CHARS} ตัวอักษร`);
      return;
    }

    saveSubmitRef.current = true;
    setIsSaving(true);
    try {
      const saved = await adminUpdateAiSettings({
        enabled: form.enabled,
        model_id: modelId,
        max_tokens: maxTokens,
        temperature: Math.round((temperature as number) * 100) / 100,
        daily_message_limit: daily,
        per_minute_limit: perMinute,
        history_messages: history,
        extra_system_prompt: extraPrompt,
      });
      applySettings(saved);
      // The buyer-side entry point reads ai_chat_enabled from the cached public settings.
      getPublicSettings({ force: true }).catch(() => undefined);
      Alert.alert('สำเร็จ', 'บันทึกการตั้งค่าผู้ช่วย AI เรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ผิดพลาด', `บันทึกการตั้งค่าไม่สำเร็จ: ${toThaiMessage(err)}`);
    } finally {
      saveSubmitRef.current = false;
      setIsSaving(false);
    }
  };

  const handleSaveKey = async () => {
    if (keySubmitRef.current) return;
    const key = keyInput.trim();
    if (!key.startsWith(AI_KEY_PREFIX) || key.length < KEY_MIN_CHARS || key.length > KEY_MAX_CHARS) {
      Alert.alert('ข้อผิดพลาด', `รูปแบบคีย์ไม่ถูกต้อง (ต้องขึ้นต้นด้วย ${AI_KEY_PREFIX})`);
      return;
    }
    keySubmitRef.current = true;
    setIsSavingKey(true);
    try {
      const res = await adminSetAiApiKey(key);
      setKeyInput('');
      setSettings((prev) => (prev ? { ...prev, api_key_set: res.api_key_set, api_key_hint: res.api_key_hint, ready: res.api_key_set && prev.model_id !== '' } : prev));
      Alert.alert('สำเร็จ', 'บันทึกคีย์ OpenRouter เรียบร้อยแล้ว');
    } catch (err) {
      Alert.alert('ผิดพลาด', toThaiMessage(err));
    } finally {
      keySubmitRef.current = false;
      setIsSavingKey(false);
    }
  };

  const confirmClearKey = () => {
    Alert.alert(
      'ลบคีย์ OpenRouter',
      'ผู้ช่วย AI จะใช้งานไม่ได้จนกว่าจะตั้งคีย์ใหม่ ต้องการลบหรือไม่?',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ลบคีย์',
          style: 'destructive',
          onPress: async () => {
            if (keySubmitRef.current) return;
            keySubmitRef.current = true;
            setIsClearingKey(true);
            try {
              const res = await adminClearAiApiKey();
              setSettings((prev) => (prev ? { ...prev, api_key_set: res.api_key_set, api_key_hint: res.api_key_hint, ready: false } : prev));
            } catch (err) {
              Alert.alert('ผิดพลาด', toThaiMessage(err));
            } finally {
              keySubmitRef.current = false;
              setIsClearingKey(false);
            }
          },
        },
      ]
    );
  };

  const header = (
    <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
      <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button" accessibilityLabel="กลับ">
        <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
        <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
      </TouchableOpacity>
      <View className="flex-row items-center">
        <FontAwesome name="comment-o" size={18} color="#5b8c4d" />
        <Text className="font-ibm-bold text-base text-slate-800 ml-2">ตั้งค่าผู้ช่วย AI</Text>
      </View>
      <View className="w-14" />
    </View>
  );

  if (isFetching) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      </View>
    );
  }

  if (loadError !== null || !form || !settings) {
    return (
      <View className="flex-1 bg-[#f1f5f9]">
        {header}
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-base text-slate-700 mt-4">โหลดการตั้งค่าไม่สำเร็จ</Text>
          <Text className="font-ibm text-xs text-slate-500 mt-2 text-center">{loadError}</Text>
          <Text className="font-ibm text-xs text-slate-400 mt-2 text-center">ยังไม่สามารถบันทึกได้จนกว่าจะโหลดค่าปัจจุบันสำเร็จ</Text>
          <TouchableOpacity onPress={fetchSettings} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5" accessibilityRole="button">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      </View>
    );
  }

  const readyNow = settings.api_key_set && form.modelId.trim() !== '';
  const notReadyReasons: string[] = [];
  if (!settings.api_key_set) notReadyReasons.push('ยังไม่ได้ตั้งค่าคีย์ OpenRouter');
  if (form.modelId.trim() === '') notReadyReasons.push('ยังไม่ได้ระบุโมเดล');

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {header}

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 60 }} keyboardShouldPersistTaps="handled" showsVerticalScrollIndicator={false}>
        {/* สถานะ */}
        <View className={`rounded-xl border p-3 mb-4 ${readyNow ? 'bg-emerald-50 border-emerald-200' : 'bg-amber-50 border-amber-100'}`}>
          <Text className={`font-ibm-bold text-xs ${readyNow ? 'text-emerald-700' : 'text-amber-700'}`}>
            {readyNow ? 'พร้อมใช้งาน (มีคีย์และโมเดลแล้ว)' : `ยังไม่พร้อมใช้งาน: ${notReadyReasons.join(' และ ')}`}
          </Text>
        </View>

        {/* เปิด/ปิด + โมเดล */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <View className="flex-row items-center justify-between pb-4 border-b border-slate-100">
            <View className="flex-1 pr-4">
              <Text className="font-ibm-bold text-sm text-slate-800">เปิดใช้งานผู้ช่วย AI</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">ควบคุมปุ่มผู้ช่วย AI ซื้อของสำหรับผู้ซื้อทั้งระบบ</Text>
            </View>
            <Switch
              trackColor={{ false: '#cbd5e1', true: '#86efac' }}
              thumbColor={form.enabled ? '#10b981' : '#f1f5f9'}
              onValueChange={(v) => update({ enabled: v })}
              value={form.enabled}
              accessibilityLabel="เปิดใช้งานผู้ช่วย AI"
            />
          </View>

          <View className="mt-4">
            <Field
              label="รหัสโมเดล (OpenRouter)"
              hint="รูปแบบ ผู้ให้บริการ/ชื่อโมเดล เช่น anthropic/claude-haiku-5-5 (เว้นว่างเพื่อยกเลิกการตั้งโมเดล)"
              value={form.modelId}
              onChangeText={(v) => update({ modelId: v })}
              keyboardType="default"
            />
            <Text className="font-ibm-bold text-[11px] text-slate-500 mb-2 ml-1">โมเดลที่แนะนำ</Text>
            <View className="flex-row flex-wrap" style={{ gap: 8 }}>
              {settings.suggested_models.map((id) => (
                <TouchableOpacity
                  key={id}
                  onPress={() => update({ modelId: id })}
                  accessibilityRole="button"
                  className={`py-2 px-3 rounded-full border ${form.modelId === id ? 'bg-emerald-50 border-emerald-400' : 'border-slate-200'}`}
                >
                  <Text className={`font-ibm-bold text-[11px] ${form.modelId === id ? 'text-emerald-600' : 'text-slate-500'}`}>{id}</Text>
                </TouchableOpacity>
              ))}
            </View>
          </View>
        </View>

        {/* คีย์ OpenRouter (write-only) */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800">คีย์ OpenRouter</Text>
          <Text className="font-ibm text-[10px] text-slate-400 mt-1 mb-3">
            เก็บไว้ฝั่งเซิร์ฟเวอร์ (Vault) ไม่สามารถดูค่าเต็มได้หลังบันทึก
          </Text>

          <View className="flex-row items-center bg-slate-50 border border-slate-200 rounded-xl px-3.5 py-3 mb-3">
            <FontAwesome name={settings.api_key_set ? 'lock' : 'unlock'} size={13} color={settings.api_key_set ? '#059669' : '#94a3b8'} />
            <Text className="font-ibm-bold text-xs text-slate-700 ml-2 flex-1">
              {settings.api_key_set ? `ตั้งค่าแล้ว: ${settings.api_key_hint ?? '••••'}` : 'ยังไม่ได้ตั้งค่า'}
            </Text>
          </View>

          <TextInput
            value={keyInput}
            onChangeText={setKeyInput}
            placeholder={settings.api_key_set ? 'ใส่คีย์ใหม่เพื่อเปลี่ยน' : 'sk-or-...'}
            placeholderTextColor="#a0aec0"
            secureTextEntry
            autoCapitalize="none"
            autoCorrect={false}
            maxLength={KEY_MAX_CHARS}
            accessibilityLabel="คีย์ OpenRouter"
            className="bg-slate-50 border border-slate-200 p-3.5 rounded-xl font-ibm text-sm text-slate-800"
          />

          <View className="flex-row mt-3" style={{ gap: 10 }}>
            <TouchableOpacity
              onPress={handleSaveKey}
              disabled={isSavingKey || !keyInput.trim()}
              accessibilityRole="button"
              className={`flex-1 py-3 rounded-xl items-center ${isSavingKey || !keyInput.trim() ? 'bg-slate-300' : 'bg-[#6b9649]'}`}
            >
              {isSavingKey ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-sm">บันทึกคีย์</Text>}
            </TouchableOpacity>
            {settings.api_key_set && (
              <TouchableOpacity
                onPress={confirmClearKey}
                disabled={isClearingKey}
                accessibilityRole="button"
                className="flex-1 py-3 rounded-xl items-center border border-red-200 bg-white"
              >
                {isClearingKey ? (
                  <ActivityIndicator color="#dc2626" />
                ) : (
                  <Text className="font-ibm-bold text-sm text-red-600">ลบคีย์</Text>
                )}
              </TouchableOpacity>
            )}
          </View>
        </View>

        {/* ขีดจำกัด */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-4">ขีดจำกัดการใช้งาน</Text>
          <Field label={LIMITS.dailyMessageLimit.label} value={form.dailyMessageLimit} onChangeText={(v) => update({ dailyMessageLimit: v })} />
          <Field label={LIMITS.perMinuteLimit.label} value={form.perMinuteLimit} onChangeText={(v) => update({ perMinuteLimit: v })} />
          <Field label={LIMITS.maxTokens.label} value={form.maxTokens} onChangeText={(v) => update({ maxTokens: v })} />
          <Field label={LIMITS.temperature.label} value={form.temperature} onChangeText={(v) => update({ temperature: v })} keyboardType="decimal-pad" />
          <Field label={LIMITS.historyMessages.label} value={form.historyMessages} onChangeText={(v) => update({ historyMessages: v })} />
        </View>

        {/* พรอมป์เพิ่มเติม */}
        <View className="bg-white rounded-xl border border-slate-200 p-4 mb-6">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-2">พรอมป์เพิ่มเติม (ไม่บังคับ)</Text>
          <Text className="font-ibm text-[10px] text-slate-400 mb-3">
            เพิ่มต่อจากพรอมป์หลักของระบบ (สูงสุด {AI_EXTRA_PROMPT_MAX_CHARS} ตัวอักษร) พรอมป์หลักยังคงจำกัดคำตอบให้เกี่ยวกับสินค้าและร้านค้า
          </Text>
          <Field
            label="ข้อความเพิ่มเติม"
            value={form.extraSystemPrompt}
            onChangeText={(v) => update({ extraSystemPrompt: v })}
            keyboardType="default"
            multiline
          />
        </View>

        <TouchableOpacity
          onPress={handleSave}
          disabled={isSaving}
          accessibilityRole="button"
          className={`p-4 rounded-xl items-center ${isSaving ? 'bg-slate-400' : 'bg-[#6b9649]'}`}
        >
          {isSaving ? <ActivityIndicator color="white" /> : <Text className="text-white font-ibm-bold text-base tracking-wider">บันทึกการตั้งค่า</Text>}
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
