import { Redirect, Stack } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { fetchCurrentUserLevel } from '../../../lib/session';

export default function AdminLayout() {
  const [checking, setChecking] = useState(true);
  const [hasError, setHasError] = useState(false);
  const [hasSession, setHasSession] = useState(false);
  const [level, setLevel] = useState<string | null>(null);

  const check = useCallback(async () => {
    setChecking(true);
    setHasError(false);
    const result = await fetchCurrentUserLevel();
    setHasSession(!!result.session);
    setLevel(result.level);
    setHasError(result.error);
    setChecking(false);
  }, []);

  useEffect(() => {
    check();
  }, [check]);

  if (checking) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator color="#5b8c4d" size="large" />
      </View>
    );
  }

  if (hasError) {
    return (
      <View className="flex-1 items-center justify-center bg-white px-6">
        <Text className="font-ibm-bold text-slate-700 text-base text-center mb-4">
          ไม่สามารถตรวจสอบสิทธิ์ได้
        </Text>
        <TouchableOpacity
          onPress={check}
          className="bg-[#5b8c4d] rounded-xl px-6 py-2.5 active:bg-[#4a733e]"
        >
          <Text className="font-ibm-bold text-white">ลองอีกครั้ง</Text>
        </TouchableOpacity>
      </View>
    );
  }

  if (!hasSession) {
    return <Redirect href="/login" />;
  }

  if (level !== 'admin') {
    return <Redirect href="/account" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
