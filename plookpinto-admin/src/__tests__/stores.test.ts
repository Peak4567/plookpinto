import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  formatCommissionBadge,
  filterFarmStores,
  type FarmStore,
} from "../lib/stores/types.ts";

describe("Farm Store Management Logic", () => {
  const sampleStores: FarmStore[] = [
    {
      id: 1,
      name: "Aunt Pen Organic Farm",
      initials: "AP",
      location: "San Sai, Chiang Mai",
      product_count: 18,
      commission_rate: 8,
      is_fair_trade: true,
      certifications: ["Organic Thailand", "GAP"],
      status: "Open",
      avatar_bg: "bg-[#E8F5E9]",
      avatar_text: "text-[#1B5E20]",
    },
    {
      id: 2,
      name: "Mae Tha Community Enterprise",
      initials: "MT",
      location: "Mae Tha, Lamphun",
      product_count: 32,
      commission_rate: 7.5,
      is_fair_trade: false,
      certifications: ["PGS Organic", "FDA"],
      status: "Open",
      avatar_bg: "bg-[#FFF1C2]",
      avatar_text: "text-[#B45309]",
    },
    {
      id: 3,
      name: "Mongkol Strawberry Farm",
      initials: "MS",
      location: "Samoeng, Chiang Mai",
      product_count: 4,
      commission_rate: 10,
      is_fair_trade: false,
      certifications: ["GAP Certified"],
      status: "Paused",
      avatar_bg: "bg-[#F3F4F6]",
      avatar_text: "text-[#424242]",
    },
  ];

  it("formats fair-trade commission rates with badge label", () => {
    assert.equal(formatCommissionBadge(8, true), "8% (Fair-trade)");
    assert.equal(formatCommissionBadge(7.5, false), "7.5%");
    assert.equal(formatCommissionBadge(10), "10%");
  });

  it("filters farm stores by name and province location", () => {
    const byName = filterFarmStores(sampleStores, "Aunt Pen");
    assert.equal(byName.length, 1);
    assert.equal(byName[0].id, 1);

    const byLocation = filterFarmStores(sampleStores, "Chiang Mai");
    assert.equal(byLocation.length, 2);

    const byLamphun = filterFarmStores(sampleStores, "Lamphun");
    assert.equal(byLamphun.length, 1);
    assert.equal(byLamphun[0].id, 2);
  });

  it("filters farm stores by operating status", () => {
    const paused = filterFarmStores(sampleStores, undefined, "Paused");
    assert.equal(paused.length, 1);
    assert.equal(paused[0].id, 3);

    const active = filterFarmStores(sampleStores, undefined, "Open");
    assert.equal(active.length, 2);
  });
});
