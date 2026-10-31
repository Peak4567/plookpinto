import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  type OrderRecord,
  filterOrders,
  getOrderStatusBadge,
} from "../lib/orders/types.ts";

const SAMPLE_ORDERS: OrderRecord[] = [
  {
    id: 1,
    order_no: "ORD-2026-0901",
    customer_name: "โรงแรมริมปิง",
    customer_phone: "081-444-5555",
    farm_name: "สมาร์ทฟาร์ม สุพรรณบุรี",
    farm_province: "สุพรรณบุรี",
    items: [
      {
        id: 101,
        product_name: "เมลอนฮิโกะญี่ปุ่น",
        quantity: 50,
        unit: "กก.",
        price_per_unit: 180,
        total_price: 9000,
      },
    ],
    total_amount: 9000,
    status: "pending_payment",
    delivery_method: "delivery",
    delivery_address: "โรงแรมริมปิง อ.เมือง จ.เชียงใหม่",
    created_at: "2026-10-25 09:30",
  },
  {
    id: 2,
    order_no: "ORD-2026-0899",
    customer_name: "คาเฟ่ใบชา",
    customer_phone: "089-111-2222",
    farm_name: "สวนป้าเพ็ญ",
    farm_province: "เชียงใหม่",
    items: [
      {
        id: 102,
        product_name: "มะม่วงน้ำดอกไม้สีทอง",
        quantity: 100,
        unit: "กก.",
        price_per_unit: 85,
        total_price: 8500,
      },
    ],
    total_amount: 8500,
    status: "shipped",
    delivery_method: "pickup",
    delivery_address: "Hub บางนา ช่องรับมอบ 3",
    created_at: "2026-10-25 08:00",
    waybill_no: "WB-26-104882",
  },
  {
    id: 3,
    order_no: "ORD-2026-0850",
    customer_name: "ร้านอาหารครัวบ้านสวน",
    customer_phone: "082-333-7777",
    farm_name: "ไร่คุณมงคล",
    farm_province: "เชียงใหม่",
    items: [
      {
        id: 103,
        product_name: "สตรอว์เบอร์รี พันธุ์ 80",
        quantity: 20,
        unit: "กก.",
        price_per_unit: 250,
        total_price: 5000,
      },
    ],
    total_amount: 5000,
    status: "completed",
    delivery_method: "delivery",
    delivery_address: "อารีย์สัมพันธ์ ซอย 2 พญาไท กทม.",
    created_at: "2026-10-24 14:00",
  },
];

describe("Orders Management Logic", () => {
  it("filters orders by search query across order number, customer, farm, or item name", () => {
    const byOrderNo = filterOrders(SAMPLE_ORDERS, "0901");
    assert.equal(byOrderNo.length, 1);
    assert.equal(byOrderNo[0].order_no, "ORD-2026-0901");

    const byCustomer = filterOrders(SAMPLE_ORDERS, "ริมปิง");
    assert.equal(byCustomer.length, 1);
    assert.equal(byCustomer[0].customer_name, "โรงแรมริมปิง");

    const byItem = filterOrders(SAMPLE_ORDERS, "สตรอว์เบอร์รี");
    assert.equal(byItem.length, 1);
    assert.equal(byItem[0].order_no, "ORD-2026-0850");
  });

  it("filters orders by status correctly", () => {
    const pending = filterOrders(SAMPLE_ORDERS, "", "pending_payment");
    assert.equal(pending.length, 1);
    assert.equal(pending[0].status, "pending_payment");

    const completed = filterOrders(SAMPLE_ORDERS, "", "completed");
    assert.equal(completed.length, 1);
    assert.equal(completed[0].status, "completed");

    const all = filterOrders(SAMPLE_ORDERS, "", "all");
    assert.equal(all.length, 3);
  });

  it("returns appropriate badge styling and label for each order status", () => {
    const pendingBadge = getOrderStatusBadge("pending_payment");
    assert.equal(pendingBadge.label, "รอตรวจสลิป / ชำระ");
    assert.match(pendingBadge.bg, /rose/);

    const shippedBadge = getOrderStatusBadge("shipped");
    assert.equal(shippedBadge.label, "กำลังจัดส่งรถเย็น");
    assert.match(shippedBadge.bg, /blue/);

    const completedBadge = getOrderStatusBadge("completed");
    assert.equal(completedBadge.label, "ส่งมอบสำเร็จ");
    assert.match(completedBadge.bg, /emerald/);
  });
});
