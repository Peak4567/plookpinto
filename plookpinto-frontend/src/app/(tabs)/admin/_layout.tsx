import { Redirect, Stack } from 'expo-router';
import React from 'react';
import { ActivityIndicator, Text, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';

/**
 * Guards every screen under /admin. The level comes from the server-trusted profile
 * (`get_my_profile()` via AuthContext), never from a local cache, so a stale or tampered value
 * cannot grant access. Server RPCs re-check `app.require_admin()` as well.
 */
export default function AdminLayout() {
  const { status, profile, lastError, refreshProfile } = useAuth();

  if (status === 'loading') {
    if (lastError) {
      return (
        <View className="flex-1 items-center justify-center bg-white px-6">
          <Text className="font-ibm-bold text-slate-700 text-base text-center mb-4">
            ไม่สามารถตรวจสอบสิทธิ์ได้
          </Text>
          <TouchableOpacity
            onPress={() => refreshProfile()}
            className="bg-[#5b8c4d] rounded-xl px-6 py-2.5 active:bg-[#4a733e]"
          >
            <Text className="font-ibm-bold text-white">ลองอีกครั้ง</Text>
          </TouchableOpacity>
        </View>
      );
    }
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator color="#5b8c4d" size="large" />
      </View>
    );
  }

  if (status === 'signedOut' || !profile) {
    return <Redirect href="/login" />;
  }

  if (profile.level !== 'admin') {
    return <Redirect href="/account" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
