import { Redirect, Stack } from 'expo-router';
import React from 'react';
import { ActivityIndicator, View } from 'react-native';
import { useAuth } from '../../../context/AuthContext';

/** F.2: gate on `useAuth().profile.level === 'admin'` instead of the legacy `session.ts`
 * `fetchCurrentUserLevel()` check — `AuthContext` already re-validates on foreground (B.4), so a
 * suspended/demoted admin is kicked out without needing its own polling here. */
export default function AdminLayout() {
  const { status, profile } = useAuth();

  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  // status === 'loading', or status === 'signedIn' but `profile` hasn't landed yet (e.g. right
  // after `setSessionFromFlow`/`refreshProfile` kicks off): keep showing the spinner instead of
  // bouncing to /login — redirecting here on a momentarily-null profile would log an admin out
  // of their own session on every foreground refresh race.
  if (status === 'loading' || !profile) {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator color="#5b8c4d" size="large" />
      </View>
    );
  }

  if (profile.level !== 'admin') {
    return <Redirect href="/account" />;
  }

  return <Stack screenOptions={{ headerShown: false }} />;
}
