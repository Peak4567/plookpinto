// _shared/slip/index.ts — Owner: BE-3 (supabase/DESIGN-V2.md §E.5)

import { easyslipProvider } from "./easyslip.ts";
import { slipokProvider } from "./slipok.ts";
import type { ReceiverMatchResult, ReceiverMatchSettings, SlipCheckResult, SlipProvider, SlipProviderName } from "./types.ts";

export type { ReceiverMatchResult, ReceiverMatchSettings, SlipCheckResult, SlipProvider, SlipProviderConfig, SlipProviderName, SlipVerifyInput } from "./types.ts";

export function getSlipProvider(name: SlipProviderName): SlipProvider {
  if (name === "slipok") return slipokProvider;
  if (name === "easyslip") return easyslipProvider;
  throw new Error(`slip: unknown provider "${name as string}"`);
}

const THAI_TITLES = /^(นาย|นาง|นางสาว|น\.ส\.|mr\.?|mrs\.?|ms\.?)\s*/i;

function normalizeName(name: string): string {
  return name.replace(THAI_TITLES, "").trim().toLowerCase();
}

function digitsOnly(value: string): string {
  return value.replace(/\D/g, "");
}

/**
 * Compares a provider's SlipCheckResult against the platform's configured
 * receiver (payment_settings) per DESIGN-V2.md §E.5 "Receiver match":
 *
 *   pass if any of:
 *     - provider proxy last 4 digits = last 4 of promptpay_proxy_value
 *     - account masked value ends with one of receiver_account_last4
 *     - (advisory only) receiver_name matches provider receiver name after
 *       stripping Thai/English titles, case-insensitive
 *
 * Returns:
 *   'match'    - proxy or account last-4 matched (name is never required for 'match')
 *   'mismatch' - proxy and/or account data was present but did not match (hard reject signal)
 *   'unknown'  - no usable proxy/account data from the provider to compare
 *                (caller should fall back to manual_review when
 *                 require_receiver_match is true; name-only mismatches also
 *                 resolve to 'unknown' here because name matching is
 *                 advisory per spec, never a hard reject by itself)
 */
export function matchReceiver(result: SlipCheckResult, settings: ReceiverMatchSettings): ReceiverMatchResult {
  const configuredLast4 = settings.promptpay_proxy_value ? digitsOnly(settings.promptpay_proxy_value).slice(-4) : null;
  const accountLast4List = (settings.receiver_account_last4 ?? []).map((v) => digitsOnly(v)).filter((v) => v.length > 0);

  let hadComparableData = false;

  if (configuredLast4 && result.receiverProxyMasked) {
    hadComparableData = true;
    const providerLast4 = digitsOnly(result.receiverProxyMasked).slice(-4);
    if (providerLast4.length === 4 && providerLast4 === configuredLast4) {
      return "match";
    }
  }

  if (accountLast4List.length > 0 && result.receiverAccountMasked) {
    hadComparableData = true;
    const providerAccountDigits = digitsOnly(result.receiverAccountMasked);
    if (providerAccountDigits.length >= 4) {
      const providerLast4 = providerAccountDigits.slice(-4);
      if (accountLast4List.includes(providerLast4)) {
        return "match";
      }
    }
  }

  if (hadComparableData) {
    return "mismatch";
  }

  // No proxy/account data to compare — name is advisory only, never upgrades
  // to a hard 'mismatch' by itself.
  if (settings.receiver_name && result.receiverName) {
    if (normalizeName(settings.receiver_name) === normalizeName(result.receiverName)) {
      return "unknown"; // still "unknown" for strict proxy/account purposes, caller may treat name-only match as pass if desired
    }
  }

  return "unknown";
}
