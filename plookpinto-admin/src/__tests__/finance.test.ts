import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  isTemperatureBreached,
  calculateNetProfit,
  generateAccountingCsv,
  type FinancialSummary,
  type PayoutBatch,
} from "../lib/finance/types.ts";

describe("Finance, Cold-Chain Telemetry & Payout Logic", () => {
  it("detects temperature breach when sensor reading is out of bounds", () => {
    // 4°C vehicle allows 1.0 to 5.0
    assert.equal(isTemperatureBreached("Cold-chain 4°C", 4.2), false);
    assert.equal(isTemperatureBreached("Cold-chain 4°C", 5.8), true);

    // 10°C vehicle allows 8.0 to 12.0
    assert.equal(isTemperatureBreached("Cold-chain 10°C", 11.6), false);
    assert.equal(isTemperatureBreached("Cold-chain 10°C", 12.5), true);

    // Ambient / Kerry has null temp and never breaches
    assert.equal(isTemperatureBreached("Kerry Express", null), false);
  });

  it("calculates platform net profit accurately", () => {
    const net = calculateNetProfit({
      gmv: 4892400,
      farmer_payouts: 4150000,
      cold_chain_cost: 286750,
      packaging_qc_cost: 64200,
    });
    assert.equal(net, 391450);
  });

  it("generates structured CSV containing financial ledger and batch lines", () => {
    const summary: FinancialSummary = {
      gmv: 4892400,
      farmer_payouts: 4150000,
      cold_chain_cost: 286750,
      packaging_qc_cost: 64200,
      platform_commission: 391392,
      commission_rate: "8%",
      net_profit: 391450,
    };

    const batches: PayoutBatch[] = [
      {
        id: "#44",
        cycle_name: "รอบ #44 · 30 ต.ค. 2026",
        farm_count: 58,
        total_amount: 1245000,
        status: "รออนุมัติ",
      },
    ];

    const csv = generateAccountingCsv(summary, batches);
    assert.match(csv, /Pinto Agri-Hub Accounting Summary/);
    assert.match(csv, /4892400/);
    assert.match(csv, /รอบ #44 · 30 ต.ค. 2026/);
    assert.match(csv, /รออนุมัติ/);
  });
});
