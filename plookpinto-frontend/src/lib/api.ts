import Constants from 'expo-constants';
import * as Device from 'expo-device';
import { Platform } from 'react-native';

/**
 * Resolves the backend API base URL automatically depending on the environment:
 * 1. Environment variable EXPO_PUBLIC_API_URL (if provided)
 * 2. Web browser -> http://localhost:8001/api
 * 3. iOS Simulator -> http://localhost:8001/api
 * 4. Android Emulator -> http://10.0.2.2:8001/api
 * 5. Physical Device (Expo Go over WiFi) -> automatically extracts host machine IP
 */
export function getApiBaseUrl(): string {
  // If explicitly overridden in .env (e.g. EXPO_PUBLIC_API_URL=http://192.168.1.50:8001/api)
  const envUrl = process.env.EXPO_PUBLIC_API_URL;
  if (envUrl && envUrl.trim().length > 0) {
    return envUrl.replace(/\/$/, '');
  }

  // Web Browser
  if (Platform.OS === 'web') {
    return 'http://localhost:8001/api';
  }

  // Physical Device (Expo Go via LAN QR code)
  if (Device.isDevice) {
    const hostUri = Constants.expoConfig?.hostUri;
    if (hostUri) {
      const hostIp = hostUri.split(':')[0];
      if (hostIp && hostIp !== 'localhost' && hostIp !== '127.0.0.1') {
        return `http://${hostIp}:8001/api`;
      }
    }
  }

  // Android Emulator
  if (Platform.OS === 'android') {
    return 'http://10.0.2.2:8001/api';
  }

  // iOS Simulator / default fallback
  return 'http://localhost:8001/api';
}

export const API_BASE_URL = getApiBaseUrl();

/**
 * Normalizes an uploaded file URL so that it displays correctly
 * regardless of whether the client is Web, iOS, Android, or a physical phone.
 * Replaces localhost/10.0.2.2 with the currently resolved backend host.
 */
export function normalizeAssetUrl(url: string | null | undefined): string {
  if (!url) return '';
  if (url.startsWith('data:') || url.startsWith('file://')) return url;

  // Extract base server origin (without /api)
  const serverOrigin = API_BASE_URL.replace(/\/api$/, '');

  // If URL contains old hardcoded emulator or localhost addresses, rewrite host
  if (url.includes('10.0.2.2:8001') || url.includes('localhost:8001') || url.includes('127.0.0.1:8001')) {
    return url
      .replace(/http:\/\/10\.0\.2\.2:8001/, serverOrigin)
      .replace(/http:\/\/localhost:8001/, serverOrigin)
      .replace(/http:\/\/127\.0\.0\.1:8001/, serverOrigin);
  }

  // If it's a relative path starting with /uploads
  if (url.startsWith('/uploads')) {
    return `${serverOrigin}${url}`;
  }

  return url;
}
