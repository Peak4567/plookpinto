import { useFonts } from 'expo-font';
import { Stack } from 'expo-router';
import * as SplashScreen from 'expo-splash-screen';
import { useEffect } from 'react';
import { Text, TextInput } from 'react-native';

SplashScreen.preventAutoHideAsync();

// 2. ใส่โค้ด "ท่าลัด" บังคับฟอนต์ตรงนี้ (วางไว้นอก Component)
(Text as any).defaultProps = (Text as any).defaultProps || {};
(Text as any).defaultProps.style = { fontFamily: 'IBM-Regular' };

(TextInput as any).defaultProps = (TextInput as any).defaultProps || {};
(TextInput as any).defaultProps.style = { fontFamily: 'IBM-Regular' };

export default function RootLayout() {
  const [fontsLoaded, error] = useFonts({
    'IBM-Regular': require('../../../assets/fonts/IBMPlexSansThaiLooped-Regular.ttf'),
    'IBM-Bold': require('../../../assets/fonts/IBMPlexSansThaiLooped-Bold.ttf'),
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
    <Stack screenOptions={{ headerShown: false }}>
      <Stack.Screen name="(tabs)" />
    </Stack>
  );
}