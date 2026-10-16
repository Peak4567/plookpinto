import { Redirect, Stack } from 'expo-router';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';

/** Staff area is open to `staff` and `admin` levels (mirrors `admin/_layout.tsx`).
 * Server RPCs enforce the same rule (`app.require_staff()`); this guard only keeps the UI out of reach. */
export default function StaffLayout() {
  const { status, profile } = useAuth();

  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  // Keep the spinner while the profile is still loading instead of bouncing on a null profile.
  if (status === 'loading' || !profile) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator color="#5b8c4d" size="large" />
      </View>
    );
  }

  if (profile.level !== 'staff' && profile.level !== 'admin') {
    return <Redirect href="/account" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
