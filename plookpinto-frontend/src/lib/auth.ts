import { API_BASE_URL } from './api';
import { supabase } from './supabase';

export interface AuthUser {
  id: number;
  username: string;
  level: string;
  email?: string | null;
  first_name?: string | null;
  last_name?: string | null;
  avatar_url?: string | null;
}

export interface LoginResult {
  user: AuthUser;
  source: 'backend' | 'supabase';
}

export interface RegisterResult {
  user: AuthUser;
  source: 'backend' | 'supabase';
}

/**
 * Log in a user.
 * Tries the Express backend API first. If unreachable (e.g. backend server offline),
 * falls back to Supabase stored procedure `login_user`.
 */
export async function loginUser(account: string, password: string): Promise<LoginResult> {
  const cleanAccount = account.trim();

  // 1. Try Backend API
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(`${API_BASE_URL}/login`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanAccount, password }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const data = await res.json().catch(() => null);

    if (res.ok && data?.success && data?.user) {
      return { user: data.user, source: 'backend' };
    }

    // If backend replied with 400 Bad Request (wrong credentials / not found), throw the backend's error message
    if (res.status === 400 || res.status === 404 || res.status === 401) {
      throw new Error(data?.error || data?.message || 'ชื่อผู้ใช้หรือรหัสผ่านไม่ถูกต้อง');
    }
  } catch (err: any) {
    // If it was an explicit auth rejection from backend, don't fall back to Supabase
    if (err.message && !err.message.includes('abort') && !err.message.includes('Network') && !err.message.includes('fetch')) {
      throw err;
    }
    // Otherwise it was a network failure (backend unreachable), continue to Supabase fallback
    console.log('⚠️ Backend API login unreachable, attempting Supabase fallback...');
  }

  // 2. Supabase Fallback
  const { data: user, error } = await supabase.rpc('login_user', {
    p_username: cleanAccount,
    p_password: password,
  });

  if (error) {
    throw new Error(error.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์หลังบ้านได้');
  }

  if (!user) {
    throw new Error('ไม่พบข้อมูลผู้ใช้ในระบบ');
  }

  return { user, source: 'supabase' };
}

/**
 * Register a new user.
 * Tries the Express backend API first, then falls back to Supabase `register_user`.
 */
export async function registerUser(username: string, password: string): Promise<RegisterResult> {
  const cleanUsername = username.trim();

  // 1. Try Backend API
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(`${API_BASE_URL}/register`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanUsername, password }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const data = await res.json().catch(() => null);

    if (res.ok && data?.success && data?.user) {
      return { user: data.user, source: 'backend' };
    }

    if (res.status === 400 || res.status === 409) {
      throw new Error(data?.error || data?.message || 'ชื่อบัญชีนี้ถูกใช้งานไปแล้ว');
    }
  } catch (err: any) {
    if (err.message && !err.message.includes('abort') && !err.message.includes('Network') && !err.message.includes('fetch')) {
      throw err;
    }
    console.log('⚠️ Backend API register unreachable, attempting Supabase fallback...');
  }

  // 2. Supabase Fallback
  const { data: user, error } = await supabase.rpc('register_user', {
    p_username: cleanUsername,
    p_password: password,
  });

  if (error) {
    throw new Error(error.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์หลังบ้านได้');
  }

  return { user: user || { id: 0, username: cleanUsername, level: 'user' }, source: 'supabase' };
}

/**
 * Request a temporary password reset.
 * Tries the Express backend API first, then falls back to Supabase `forgot_password_reset`.
 */
export async function resetPasswordUser(username: string): Promise<{ temporaryPassword: string }> {
  const cleanUsername = username.trim();

  // 1. Try Backend API
  try {
    const controller = new AbortController();
    const timeoutId = setTimeout(() => controller.abort(), 4000);

    const res = await fetch(`${API_BASE_URL}/forgot-password`, {
      method: 'POST',
      headers: { 'Content-Type': 'application/json' },
      body: JSON.stringify({ username: cleanUsername }),
      signal: controller.signal,
    });
    clearTimeout(timeoutId);

    const data = await res.json().catch(() => null);

    if (res.ok && data?.success && data?.temporaryPassword) {
      return { temporaryPassword: data.temporaryPassword };
    }

    if (res.status === 400 || res.status === 404) {
      throw new Error(data?.error || data?.message || 'ไม่พบชื่อบัญชีผู้ใช้นี้ในระบบ');
    }
  } catch (err: any) {
    if (err.message && !err.message.includes('abort') && !err.message.includes('Network') && !err.message.includes('fetch')) {
      throw err;
    }
    console.log('⚠️ Backend API forgot-password unreachable, attempting Supabase fallback...');
  }

  // 2. Supabase Fallback
  const { data, error } = await supabase.rpc('forgot_password_reset', {
    p_username: cleanUsername,
  });

  if (error) {
    throw new Error(error.message || 'ไม่สามารถเชื่อมต่อเซิร์ฟเวอร์หลังบ้านได้');
  }

  return { temporaryPassword: data?.temporaryPassword };
}
