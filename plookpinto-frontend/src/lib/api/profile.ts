/**
 * Typed wrappers for the profile RPCs
 * (`supabase/migrations/20261020000000_profile_fields.sql` +
 *  `20261020000200_phone_step_up_purpose.sql`).
 *
 * The optional fields are not directly readable/writable by clients: `get_my_profile()`
 * returns them for the caller only, `update_my_profile_fields()` validates and saves them,
 * and `change_my_phone()` requires a fresh `phone_change` step-up (email OTP).
 */
import { callRpc } from './core';
import type { Profile, ProfileGender } from '../../types/api';

export interface ProfileFields {
  gender: ProfileGender | null;
  birth_date: string | null;
  bio: string | null;
}

/** Current user's profile (requires a 2FA-elevated session). */
export function getMyProfile(): Promise<Profile> {
  return callRpc<Profile>('get_my_profile');
}

/** Set (or clear, with null) gender / birth_date / bio for the caller. */
export function updateMyProfileFields(input: {
  gender: ProfileGender | null;
  birthDate: string | null;
  bio: string | null;
}): Promise<ProfileFields> {
  return callRpc<ProfileFields>('update_my_profile_fields', {
    p_gender: input.gender,
    p_birth_date: input.birthDate,
    p_bio: input.bio,
  });
}

/** Change the caller's phone after a `phone_change` step-up; returns the normalized number. */
export function changeMyPhone(phone: string): Promise<{ phone: string }> {
  return callRpc<{ phone: string }>('change_my_phone', { p_phone: phone });
}

/** Admin-only: set (or clear, with an empty string) another user's phone. */
export function adminSetUserPhone(userId: number, phone: string): Promise<{ id: number; phone: string | null }> {
  return callRpc<{ id: number; phone: string | null }>('admin_set_user_phone', {
    p_target_user_id: userId,
    p_phone: phone,
  });
}
