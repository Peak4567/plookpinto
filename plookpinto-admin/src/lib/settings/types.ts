export interface SystemVersionPolicy {
  latest_version: string;
  min_supported_version: string;
  maintenance_mode: boolean;
  terms_markdown: string;
  privacy_markdown: string;
}

export interface UserModerationItem {
  id: string;
  username: string;
  email: string;
  role: "buyer" | "farmer" | "driver";
  status: "active" | "suspended";
  created_at: string;
  order_count: number;
}

export interface AiSettings {
  provider: "google" | "openai";
  model: string;
  temperature: number;
  daily_quota_per_user: number;
  system_prompt: string;
  vault_api_key_masked: string;
}

export interface ReviewModerationItem {
  id: number;
  product_name: string;
  customer_name: string;
  rating: number;
  comment: string;
  is_hidden: boolean;
  created_at: string;
}

export function isVersionSupported(
  clientVersion: string,
  minVersion: string
): boolean {
  const parse = (v: string) => v.split(".").map((n) => parseInt(n, 10) || 0);
  const [cMaj, cMin, cPat] = parse(clientVersion);
  const [mMaj, mMin, mPat] = parse(minVersion);

  if (cMaj !== mMaj) return cMaj > mMaj;
  if (cMin !== mMin) return cMin > mMin;
  return cPat >= mPat;
}

export function validateVersionString(v: string): boolean {
  return /^\d+\.\d+\.\d+$/.test(v.trim());
}
