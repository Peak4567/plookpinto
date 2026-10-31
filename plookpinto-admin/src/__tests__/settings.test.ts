import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isVersionSupported,
  validateVersionString,
} from "../lib/settings/types.ts";

describe("System Settings & Version Policy Logic", () => {
  it("validates semantic version strings accurately", () => {
    assert.equal(validateVersionString("1.4.0"), true);
    assert.equal(validateVersionString("2.0.1"), true);
    assert.equal(validateVersionString("1.4"), false);
    assert.equal(validateVersionString("v1.4.0"), false);
    assert.equal(validateVersionString("beta"), false);
  });

  it("checks client version against minimum supported version", () => {
    // Current min supported: 1.2.0
    assert.equal(isVersionSupported("1.4.0", "1.2.0"), true);
    assert.equal(isVersionSupported("1.2.0", "1.2.0"), true);
    assert.equal(isVersionSupported("1.1.9", "1.2.0"), false);
    assert.equal(isVersionSupported("0.9.5", "1.2.0"), false);
    assert.equal(isVersionSupported("2.0.0", "1.2.0"), true);
  });
});
