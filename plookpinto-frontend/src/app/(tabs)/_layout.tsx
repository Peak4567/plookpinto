import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Text, TextInput } from 'react-native';
import { SafeAreaProvider } from 'react-native-safe-area-context';
import { AppUpdateGate } from '../../components/AppUpdateGate';
import { AuthProvider } from '../../context/AuthContext';
import { CartProvider } from '../../context/CartContext';
import { InboxProvider } from '../../context/InboxContext';
import { ConsentGate } from '../../components/ConsentGate';
import { PushRegistrar } from '../../components/PushRegistrar';

SplashScreen.preventAutoHideAsync();

// 2. ใส่โค้ด "ท่าลัด" บังคับฟอนต์ตรงนี้ (วางไว้นอก Component)
(Text as any).defaultProps = (Text as any).defaultProps || {};
(Text as any).defaultProps.style = { fontFamily: 'Kanit-Regular' };

(TextInput as any).defaultProps = (TextInput as any).defaultProps || {};
(TextInput as any).defaultProps.style = { fontFamily: 'Kanit-Regular' };

export default function RootLayout() {
  const [fontsLoaded, error] = useFonts({
    'IBM-Regular': require('@expo-google-fonts/kanit/400Regular/Kanit_400Regular.ttf'),
    'IBM-Bold': require('@expo-google-fonts/kanit/700Bold/Kanit_700Bold.ttf'),
    'Kanit-Regular': require('@expo-google-fonts/kanit/400Regular/Kanit_400Regular.ttf'),
    'Kanit-Medium': require('@expo-google-fonts/kanit/500Medium/Kanit_500Medium.ttf'),
    'Kanit-Bold': require('@expo-google-fonts/kanit/700Bold/Kanit_700Bold.ttf'),
  });

  useEffect(() => {
    if (fontsLoaded || error) {
      SplashScreen.hideAsync();
    }
  }, [fontsLoaded, error]);

  if (!fontsLoaded && !error) {
    return null;
  }

  return (
    <SafeAreaProvider>
      <AuthProvider>
        <CartProvider>
          <AppUpdateGate>
            <ConsentGate>
              <InboxProvider>
                <PushRegistrar />
                <Stack screenOptions={{ headerShown: false }} />
              </InboxProvider>
            </ConsentGate>
          </AppUpdateGate>
        </CartProvider>
      </AuthProvider>
    </SafeAreaProvider>
  );
}