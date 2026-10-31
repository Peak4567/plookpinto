import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  type KriRuleset,
  DEFAULT_KRI_RULESET,
  validateKriRules,
} from "../lib/kri/types.ts";

describe("KRI Thresholds & Receiving Rules Logic", () => {
  it("validates the standard default KRI ruleset successfully", () => {
    const res = validateKriRules(DEFAULT_KRI_RULESET);
    assert.equal(res.valid, true);
    assert.equal(res.errors.length, 0);
  });

  it("rejects invalid cold chain temperature ranges", () => {
    const invalidColdChain: KriRuleset = {
      ...DEFAULT_KRI_RULESET,
      coldChain: {
        ...DEFAULT_KRI_RULESET.coldChain,
        leafy_temp_min: 5,
        leafy_temp_max: 2, // min > max
      },
    };
    const res = validateKriRules(invalidColdChain);
    assert.equal(res.valid, false);
    assert.match(res.errors[0], /อุณหภูมิผักใบขั้นต่ำต้องน้อยกว่า/);
  });

  it("rejects unrealistic Brix and bruise parameters", () => {
    const invalidQuality: KriRuleset = {
      ...DEFAULT_KRI_RULESET,
      freshness: {
        ...DEFAULT_KRI_RULESET.freshness,
        min_brix: -1,
        max_bruise_percent: 105,
      },
    };
    const res = validateKriRules(invalidQuality);
    assert.equal(res.valid, false);
    assert.equal(res.errors.length, 2);
  });

  it("rejects negative or excessive farm penalties", () => {
    const invalidPolicy: KriRuleset = {
      ...DEFAULT_KRI_RULESET,
      returnPolicy: {
        ...DEFAULT_KRI_RULESET.returnPolicy,
        farm_penalty_percent: 60, // exceeds 50%
      },
    };
    const res = validateKriRules(invalidPolicy);
    assert.equal(res.valid, false);
    assert.match(res.errors[0], /ค่าปรับฟาร์มต้องอยู่ระหว่าง/);
  });
});
