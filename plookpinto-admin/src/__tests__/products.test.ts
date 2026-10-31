import { describe, it } from "node:test";
import assert from "node:assert/strict";
import { 
  calculateStockStatus, 
  filterProduceItems, 
  type ProduceItem 
} from "../lib/products/types.ts";

describe("Produce Catalog Logic", () => {
  const sampleItems: ProduceItem[] = [
    {
      id: 1,
      name: "มะม่วงน้ำดอกไม้สีทอง",
      sku: "SKU-MG-001",
      farm_name: "สวนป้าเพ็ญ",
      category: "ผลไม้",
      certification: "GAP",
      price_per_kg: 85,
      stock_quantity: 2400,
      stock_unit: "กก.",
      storage_condition: "ห้องเย็น 10°C",
      status: "พร้อมจำหน่าย",
    },
    {
      id: 2,
      name: "ผักเคลไดโนเสาร์",
      sku: "SKU-VG-014",
      farm_name: "วิสาหกิจดอยสะเก็ด",
      category: "ผักใบ",
      certification: "Organic",
      price_per_kg: 220,
      stock_quantity: 350,
      stock_unit: "กก.",
      storage_condition: "ห้องเย็น 2-4°C",
      status: "พร้อมจำหน่าย",
    },
    {
      id: 3,
      name: "เมลอนญี่ปุ่น",
      sku: "SKU-FR-022",
      farm_name: "สมาร์ทฟาร์ม สุพรรณบุรี",
      category: "ผลไม้",
      certification: "GAP",
      price_per_kg: 160,
      stock_quantity: 15,
      stock_unit: "กก.",
      storage_condition: "ห้องเย็น 6°C",
      status: "สต็อกใกล้หมด",
    },
    {
      id: 4,
      name: "ข้าวหอมมะลิอินทรีย์",
      sku: "SKU-RC-003",
      farm_name: "กลุ่มนาอินทรีย์ยโสธร",
      category: "ธัญพืช",
      certification: "Organic",
      price_per_kg: 58,
      stock_quantity: 18,
      stock_unit: "ตัน",
      storage_condition: "คลังแห้ง",
      status: "พร้อมจำหน่าย",
    },
  ];

  it("calculates correct stock status", () => {
    assert.equal(calculateStockStatus(15, 20), "สต็อกใกล้หมด");
    assert.equal(calculateStockStatus(250, 20), "พร้อมจำหน่าย");
    assert.equal(calculateStockStatus(500, 20, true), "รอตรวจสอบคุณภาพ");
  });

  it("filters produce items by search query across name, sku, and farm", () => {
    // By name
    const byName = filterProduceItems(sampleItems, { query: "ผักเคล" });
    assert.equal(byName.length, 1);
    assert.equal(byName[0].id, 2);

    // By SKU
    const bySku = filterProduceItems(sampleItems, { query: "SKU-MG" });
    assert.equal(bySku.length, 1);
    assert.equal(bySku[0].id, 1);

    // By Farm
    const byFarm = filterProduceItems(sampleItems, { query: "สุพรรณบุรี" });
    assert.equal(byFarm.length, 1);
    assert.equal(byFarm[0].id, 3);
  });

  it("filters produce items by certification standard", () => {
    const organicOnly = filterProduceItems(sampleItems, { standard: "Organic" });
    assert.equal(organicOnly.length, 2);
    assert.ok(organicOnly.every(i => i.certification === "Organic"));

    const gapOnly = filterProduceItems(sampleItems, { standard: "GAP" });
    assert.equal(gapOnly.length, 2);
    assert.ok(gapOnly.every(i => i.certification === "GAP"));
  });

  it("filters produce items by storage condition", () => {
    const coldChain = filterProduceItems(sampleItems, { storage: "ห้องเย็น 2-4°C" });
    assert.equal(coldChain.length, 1);
    assert.equal(coldChain[0].id, 2);
  });

  it("filters produce items by status", () => {
    const lowStock = filterProduceItems(sampleItems, { status: "สต็อกใกล้หมด" });
    assert.equal(lowStock.length, 1);
    assert.equal(lowStock[0].id, 3);
  });
});
