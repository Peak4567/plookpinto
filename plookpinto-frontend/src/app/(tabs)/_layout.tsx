import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Text, TextInput } from 'react-native';
import { AppUpdateGate } from '../../components/AppUpdateGate';
import { ConsentGate } from '../../components/ConsentGate';
import { PushRegistrar } from '../../components/PushRegistrar';
import { AuthProvider } from '../../context/AuthContext';
import { CartProvider } from '../../context/CartContext';
import { InboxProvider } from '../../context/InboxContext';

SplashScreen.preventAutoHideAsync();

const TAB_ROOTS = ['home/index', 'manage-shop/index', 'chat/index', 'video/index', 'account/index'];

// 2. ใส่โค้ด "ท่าลัด" บังคับฟอนต์ตรงนี้ (วางไว้นอก Component)
(Text as any).defaultProps = (Text as any).defaultProps || {};
(Text as any).defaultProps.style = { fontFamily: 'IBM-Regular' };

(TextInput as any).defaultProps = (TextInput as any).defaultProps || {};
(TextInput as any).defaultProps.style = { fontFamily: 'IBM-Regular' };

export default function RootLayout() {
  const [fontsLoaded, error] = useFonts({
    'IBM-Regular': require('@expo-google-fonts/kanit/400Regular/Kanit_400Regular.ttf'),
    'IBM-Bold': require('@expo-google-fonts/kanit/700Bold/Kanit_700Bold.ttf'),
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
              <Stack screenOptions={{ headerShown: false }}>
                {/* Bottom-tab destinations cross-fade (native-driven, no JS cost); other screens keep the default slide. */}
                {TAB_ROOTS.map((name) => (
                  <Stack.Screen key={name} name={name} options={{ animation: 'fade', animationDuration: 200 }} />
                ))}
              </Stack>
            </InboxProvider>
          </ConsentGate>
        </AppUpdateGate>
      </CartProvider>
    </AuthProvider>
  );
}