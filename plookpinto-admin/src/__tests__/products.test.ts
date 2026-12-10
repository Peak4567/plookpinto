import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  calculateStockStatus,
  filterProduceItems,
  type ProduceItem,
} from "../lib/products/types.ts";

describe("Produce Catalog Logic", () => {
  const sampleItems: ProduceItem[] = [
    {
      id: 1,
      name: "Golden Nam Dok Mai Mango",
      sku: "SKU-MG-001",
      farm_name: "Aunt Pen Orchard",
      category: "Fruit",
      certification: "GAP",
      price_per_kg: 85,
      stock_quantity: 2400,
      stock_unit: "kg",
      storage_condition: "Cold-Chain 10°C",
      status: "Available",
    },
    {
      id: 2,
      name: "Organic Dinosaur Kale",
      sku: "SKU-VG-014",
      farm_name: "Doi Saket Collective",
      category: "Leafy Greens",
      certification: "Organic",
      price_per_kg: 220,
      stock_quantity: 350,
      stock_unit: "kg",
      storage_condition: "Cold-Chain 2–4°C",
      status: "Available",
    },
    {
      id: 3,
      name: "Japanese Crown Melon",
      sku: "SKU-FR-022",
      farm_name: "Suphanburi Smart Farm",
      category: "Fruit",
      certification: "GAP",
      price_per_kg: 160,
      stock_quantity: 15,
      stock_unit: "kg",
      storage_condition: "Cold-Chain 6°C",
      status: "Low Stock",
    },
    {
      id: 4,
      name: "Organic Hom Mali Rice",
      sku: "SKU-RC-003",
      farm_name: "Yasothon Organic Co-op",
      category: "Grains",
      certification: "Organic",
      price_per_kg: 58,
      stock_quantity: 18,
      stock_unit: "tons",
      storage_condition: "Dry Storage",
      status: "Available",
    },
  ];

  it("calculates correct stock status", () => {
    assert.equal(calculateStockStatus(15, 20), "Low Stock");
    assert.equal(calculateStockStatus(250, 20), "Available");
    assert.equal(calculateStockStatus(500, 20, true), "Pending QC");
  });

  it("filters produce items by search query across name, sku, and farm", () => {
    const byName = filterProduceItems(sampleItems, { query: "kale" });
    assert.equal(byName.length, 1);
    assert.equal(byName[0].id, 2);

    const bySku = filterProduceItems(sampleItems, { query: "SKU-MG" });
    assert.equal(bySku.length, 1);
    assert.equal(bySku[0].id, 1);

    const byFarm = filterProduceItems(sampleItems, { query: "Suphanburi" });
    assert.equal(byFarm.length, 1);
    assert.equal(byFarm[0].id, 3);
  });

  it("filters produce items by certification standard", () => {
    const organicOnly = filterProduceItems(sampleItems, { standard: "Organic" });
    assert.equal(organicOnly.length, 2);
    assert.ok(organicOnly.every((i) => i.certification === "Organic"));

    const gapOnly = filterProduceItems(sampleItems, { standard: "GAP" });
    assert.equal(gapOnly.length, 2);
    assert.ok(gapOnly.every((i) => i.certification === "GAP"));
  });

  it("filters produce items by storage condition", () => {
    const coldChain = filterProduceItems(sampleItems, { storage: "Cold-Chain 2–4°C" });
    assert.equal(coldChain.length, 1);
    assert.equal(coldChain[0].id, 2);
  });

  it("filters produce items by status", () => {
    const lowStock = filterProduceItems(sampleItems, { status: "Low Stock" });
    assert.equal(lowStock.length, 1);
    assert.equal(lowStock[0].id, 3);
  });
});
