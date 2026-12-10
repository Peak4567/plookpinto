/**
 * Step-up hook (`src/hooks/useStepUp.tsx`).
 *
 * [OTP DISABLED TEMPORARILY]
 * Step-up OTP verification is temporarily disabled: `runWithStepUp` executes `action()` directly
 * and `modal` returns `null`. The original OTP step-up implementation is preserved in comments below.
 */
import { useCallback } from 'react';
import type { AuthStepUpPurpose } from '../types/api';

const STEP_UP_CANCELLED = 'STEP_UP_CANCELLED';

export function isStepUpCancelled(err: unknown): boolean {
  return err instanceof Error && err.message === STEP_UP_CANCELLED;
}

export function useStepUp() {
  const runWithStepUp = useCallback(async <T,>(action: () => Promise<T>, _purpose: AuthStepUpPurpose): Promise<T> => {
    return action();
  }, []);

  return { runWithStepUp, modal: null };
}

/* ============================================================================
 * [OTP DISABLED TEMPORARILY] Original Step-Up OTP Modal & Flow (preserved)
 * ============================================================================
import React, { useCallback, useState } from 'react';
import {
  ActivityIndicator,
  KeyboardAvoidingView,
  Modal,
  Platform,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { useAuth } from '../context/AuthContext';
import { authStepUpStart } from '../lib/api/auth';
import { runStepUp } from '../lib/authFlow';
import { isStepUpRequired, toThaiMessage } from '../lib/errors';
import type { AuthStepUpPurpose } from '../types/api';

interface PendingStepUp {
  challengeId: string;
  maskedEmail: string;
  resolve: () => void;
  reject: (err: Error) => void;
}

export function useStepUp() {
  const { profile, setAuthBindPending, refreshProfile } = useAuth();
  const [pending, setPending] = useState<PendingStepUp | null>(null);
  const [code, setCode] = useState('');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const runWithStepUp = useCallback(async <T,>(action: () => Promise<T>, purpose: AuthStepUpPurpose): Promise<T> => {
    try {
      return await action();
    } catch (err) {
      if (!isStepUpRequired(err)) throw err;
    }
    const start = await authStepUpStart({ purpose });
    await new Promise<void>((resolve, reject) => {
      setCode('');
      setError(null);
      setPending({ challengeId: start.challenge_id, maskedEmail: start.masked_email, resolve, reject });
    });
    return action();
  }, []);

  const cancel = () => {
    if (busy) return;
    pending?.reject(new Error(STEP_UP_CANCELLED));
    setPending(null);
    setError(null);
  };

  const submit = async () => {
    if (!pending || busy) return;
    const token = code.trim();
    if (token === '') {
      setError('กรุณากรอกรหัส OTP');
      return;
    }
    if (!profile?.email) {
      setError('ไม่พบอีเมลของบัญชี กรุณาเพิ่มอีเมลก่อนทำรายการนี้');
      return;
    }
    setBusy(true);
    setError(null);
    setAuthBindPending(true);
    let verified = false;
    try {
      await runStepUp({
        challengeId: pending.challengeId,
        email: profile.email,
        otp: token,
        onOtpVerified: () => {
          verified = true;
        },
      });
      const done = pending;
      setPending(null);
      done.resolve();
      void refreshProfile();
    } catch (err) {
      if (verified) {
        await refreshProfile();
        const failed = pending;
        setPending(null);
        failed.reject(err instanceof Error ? err : new Error(STEP_UP_CANCELLED));
      } else {
        setError(toThaiMessage(err));
      }
    } finally {
      setAuthBindPending(false);
      setBusy(false);
    }
  };

  const modal = (
    <Modal visible={pending !== null} transparent animationType="slide" onRequestClose={cancel}>
      <KeyboardAvoidingView behavior={Platform.OS === 'ios' ? 'padding' : undefined} className="flex-1 justify-end bg-black/40">
        <View className="bg-white rounded-t-3xl p-5 pb-8">
          <Text className="font-ibm-bold text-base text-slate-800 mb-1">ยืนยันตัวตนก่อนดำเนินการ</Text>
          <Text className="font-ibm text-xs text-slate-500 mb-3">
            เพื่อความปลอดภัย กรุณากรอกรหัส OTP ที่ส่งไปยัง {pending?.maskedEmail ?? 'อีเมลของคุณ'}
          </Text>
          <TextInput
            value={code}
            onChangeText={setCode}
            placeholder="รหัส OTP"
            placeholderTextColor="#a0aec0"
            keyboardType="number-pad"
            autoComplete="one-time-code"
            textContentType="oneTimeCode"
            maxLength={8}
            editable={!busy}
            className="border border-slate-200 rounded-xl px-3 py-2.5 font-ibm text-sm text-slate-800"
          />
          {error ? <Text className="font-ibm text-xs text-red-600 mt-2">{error}</Text> : null}
          <TouchableOpacity
            onPress={submit}
            disabled={busy}
            className={`mt-4 py-3.5 rounded-xl items-center ${busy ? 'bg-slate-300' : 'bg-[#5b8c4d]'}`}
          >
            {busy ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className="font-ibm-bold text-white text-sm">ยืนยัน</Text>
            )}
          </TouchableOpacity>
          <TouchableOpacity onPress={cancel} disabled={busy} className="mt-3 py-2 items-center">
            <Text className="font-ibm text-sm text-slate-500">ยกเลิก</Text>
          </TouchableOpacity>
        </View>
      </KeyboardAvoidingView>
    </Modal>
  );

  return { runWithStepUp, modal };
}
============================================================================ */
