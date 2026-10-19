import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Text, TextInput } from 'react-native';
import { AppUpdateGate } from '../../components/AppUpdateGate';
import { AuthProvider } from '../../context/AuthContext';
import { CartProvider } from '../../context/CartContext';
import { InboxProvider } from '../../context/InboxContext';
import { ConsentGate } from '../../components/ConsentGate';
import { PushRegistrar } from '../../components/PushRegistrar';

SplashScreen.preventAutoHideAsync();

// บังคับฟอนต์แบบ Shopee: บาง สะอาดตา สบายตา เอาความหนาเทอะทะออกทั้งหมด (Clean Modern Typography)
(Text as any).defaultProps = (Text as any).defaultProps || {};
(Text as any).defaultProps.style = { fontFamily: 'Kanit-Regular', fontWeight: '400' };

(TextInput as any).defaultProps = (TextInput as any).defaultProps || {};
(TextInput as any).defaultProps.style = { fontFamily: 'Kanit-Regular', fontWeight: '400' };

export default function RootLayout() {
  const [fontsLoaded, error] = useFonts({
    'Kanit-Light': require('@expo-google-fonts/kanit/300Light/Kanit_300Light.ttf'),
    'Kanit-Regular': require('@expo-google-fonts/kanit/400Regular/Kanit_400Regular.ttf'),
    'Kanit-Medium': require('@expo-google-fonts/kanit/500Medium/Kanit_500Medium.ttf'),
    // Aliases สำหรับโค้ดเก่า โดยลดระดับความหนาเป็น Regular/Light เพื่อความคลีนสบายตาแบบ Shopee
    'IBM-Regular': require('@expo-google-fonts/kanit/400Regular/Kanit_400Regular.ttf'),
    'IBM-Bold': require('@expo-google-fonts/kanit/400Regular/Kanit_400Regular.ttf'),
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
  );
}