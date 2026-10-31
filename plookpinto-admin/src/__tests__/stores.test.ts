import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { 
  formatCommissionBadge, 
  filterFarmStores, 
  type FarmStore 
} from "../lib/stores/types.ts";

describe("Farm Store Management Logic", () => {
  const sampleStores: FarmStore[] = [
    {
      id: 1,
      name: "สวนป้าเพ็ญ ออร์แกนิก",
      initials: "สว",
      location: "อ.สันทราย จ.เชียงใหม่",
      product_count: 18,
      commission_rate: 8,
      is_fair_trade: true,
      certifications: ["Organic Thailand", "GAP"],
      status: "เปิดจำหน่าย",
      avatar_bg: "bg-emerald-100",
      avatar_text: "text-emerald-800",
    },
    {
      id: 2,
      name: "วิสาหกิจชุมชนแม่ทา",
      initials: "วิ",
      location: "อ.แม่ทา จ.ลำพูน",
      product_count: 32,
      commission_rate: 7.5,
      is_fair_trade: false,
      certifications: ["PGS อินทรีย์", "อย."],
      status: "เปิดจำหน่าย",
      avatar_bg: "bg-amber-100",
      avatar_text: "text-amber-800",
    },
    {
      id: 3,
      name: "ไร่คุณมงคล สตรอว์เบอร์รี",
      initials: "ไร",
      location: "อ.สะเมิง จ.เชียงใหม่",
      product_count: 4,
      commission_rate: 10,
      is_fair_trade: false,
      certifications: ["มาตรฐาน GAP"],
      status: "พักสวนชั่วคราว (รอฤดู)",
      avatar_bg: "bg-slate-100",
      avatar_text: "text-slate-800",
    },
  ];

  it("formats fair-trade commission rates with badge label", () => {
    assert.equal(formatCommissionBadge(8, true), "8% (Fair-trade)");
    assert.equal(formatCommissionBadge(7.5, false), "7.5%");
    assert.equal(formatCommissionBadge(10), "10%");
  });

  it("filters farm stores by name and province location", () => {
    const byName = filterFarmStores(sampleStores, "ป้าเพ็ญ");
    assert.equal(byName.length, 1);
    assert.equal(byName[0].id, 1);

    const byLocation = filterFarmStores(sampleStores, "เชียงใหม่");
    assert.equal(byLocation.length, 2);

    const byLamphun = filterFarmStores(sampleStores, "ลำพูน");
    assert.equal(byLamphun.length, 1);
    assert.equal(byLamphun[0].id, 2);
  });

  it("filters farm stores by operating status", () => {
    const paused = filterFarmStores(sampleStores, undefined, "พักสวนชั่วคราว (รอฤดู)");
    assert.equal(paused.length, 1);
    assert.equal(paused[0].id, 3);

    const active = filterFarmStores(sampleStores, undefined, "เปิดจำหน่าย");
    assert.equal(active.length, 2);
  });
});
