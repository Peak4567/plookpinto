import { Redirect, Stack } from 'expo-router';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';

/** Mirrors `admin/_layout.tsx`: staff area is open to `staff` and `admin` levels (DESIGN-V3 A1, C.8).
 * Server RPCs enforce the same rule; this guard only keeps the UI out of reach for normal users. */
export default function StaffLayout() {
  const { status, profile } = useAuth();

  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  // Keep the spinner while the profile is still loading instead of bouncing to /login on a
  // momentarily-null profile (same reasoning as the admin guard).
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
