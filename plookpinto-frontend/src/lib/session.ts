import * as SecureStore from 'expo-secure-store';
import { clearPersistedCart } from '../context/CartContext';
import { supabase } from './supabase';

export type Session = { userId: string; username: string; userLevel: string | null };

export const SESSION_KEYS = ['userToken', 'username', 'userId', 'userLevel'] as const;

export async function getSession(): Promise<Session | null> {
  const [userId, username, userLevel] = await Promise.all([
    SecureStore.getItemAsync('userId'),
    SecureStore.getItemAsync('username'),
    SecureStore.getItemAsync('userLevel'),
  ]);

  if (!userId || !username) return null;

  return { userId, username, userLevel: userLevel ?? null };
}

export async function saveSession(user: {
  id: number | string;
  username: string;
  level?: string | null;
}): Promise<void> {
  await SecureStore.setItemAsync('userToken', 'isLoggedIn_True');
  await SecureStore.setItemAsync('username', user.username);
  await SecureStore.setItemAsync('userId', String(user.id));
  if (user.level) {
    await SecureStore.setItemAsync('userLevel', user.level);
  }
}

export async function setSessionLevel(level: string): Promise<void> {
  await SecureStore.setItemAsync('userLevel', level);
}

export async function clearSession(): Promise<void> {
  for (const key of SESSION_KEYS) {
    try {
      await SecureStore.deleteItemAsync(key);
    } catch {
      // ignore - continue clearing other keys
    }
  }

  try {
    await clearPersistedCart();
  } catch {
    // ignore
  }
}

export async function fetchCurrentUserLevel(): Promise<{
  session: Session | null;
  level: string | null;
  error: boolean;
}> {
  const session = await getSession();
  if (!session) return { session: null, level: null, error: false };

  const { data, error } = await supabase
    .from('users')
    .select('level')
    .eq('id', Number(session.userId))
    .maybeSingle();

  if (error) return { session, level: null, error: true };
  if (!data) return { session, level: null, error: false };

  await setSessionLevel(data.level);
  return { session, level: data.level, error: false };
}
