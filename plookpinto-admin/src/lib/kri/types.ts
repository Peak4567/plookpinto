export interface ColdChainRules {
  leafy_temp_min: number;
  leafy_temp_max: number;
  tropical_temp_min: number;
  tropical_temp_max: number;
  alert_duration_minutes: number;
}

export interface FreshnessRules {
  min_brix: number;
  max_bruise_percent: number;
  max_harvest_age_hours: number;
}

export interface ReturnPolicyRules {
  claim_window_hours: number;
  compensation_trigger: string;
  farm_penalty_percent: number;
}

export interface KriRuleset {
  coldChain: ColdChainRules;
  freshness: FreshnessRules;
  returnPolicy: ReturnPolicyRules;
}

export const DEFAULT_KRI_RULESET: KriRuleset = {
  coldChain: {
    leafy_temp_min: 2,
    leafy_temp_max: 4,
    tropical_temp_min: 10,
    tropical_temp_max: 13,
    alert_duration_minutes: 15,
  },
  freshness: {
    min_brix: 12.0,
    max_bruise_percent: 5,
    max_harvest_age_hours: 48,
  },
  returnPolicy: {
    claim_window_hours: 24,
    compensation_trigger: "QC Failure",
    farm_penalty_percent: 3,
  },
};

export function validateKriRules(rules: KriRuleset): {
  valid: boolean;
  errors: string[];
} {
  const errors: string[] = [];

  if (rules.coldChain.leafy_temp_min >= rules.coldChain.leafy_temp_max) {
    errors.push("Leafy greens minimum temperature must be lower than maximum temperature.");
  }
  if (rules.coldChain.tropical_temp_min >= rules.coldChain.tropical_temp_max) {
    errors.push("Tropical fruit minimum temperature must be lower than maximum temperature.");
  }
  if (rules.coldChain.alert_duration_minutes <= 0) {
    errors.push("Alert duration must be greater than 0 minutes.");
  }
  if (rules.freshness.min_brix < 0 || rules.freshness.min_brix > 35) {
    errors.push("Minimum Brix sweetness must be between 0 and 35.");
  }
  if (rules.freshness.max_bruise_percent < 0 || rules.freshness.max_bruise_percent > 100) {
    errors.push("Maximum bruise tolerance must be between 0% and 100%.");
  }
  if (rules.freshness.max_harvest_age_hours <= 0) {
    errors.push("Maximum harvest age must be greater than 0 hours.");
  }
  if (rules.returnPolicy.claim_window_hours <= 0) {
    errors.push("Claim window must be greater than 0 hours.");
  }
  if (
    rules.returnPolicy.farm_penalty_percent < 0 ||
    rules.returnPolicy.farm_penalty_percent > 50
  ) {
    errors.push("Farm penalty rate must be between 0% and 50%.");
  }

  return { valid: errors.length === 0, errors };
}
