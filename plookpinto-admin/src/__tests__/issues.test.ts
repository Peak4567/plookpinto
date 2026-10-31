import { describe, it } from "node:test";
import assert from "node:assert/strict";
import {
  type IssueTicket,
  filterIssues,
  getUrgencyBadgeClasses,
  getStatusBadgeClasses,
} from "../lib/issues/types.ts";

const SAMPLE_ISSUES: IssueTicket[] = [
  {
    id: "#IS-2061",
    title: "เมลอนมีรอยช้ำเกินเกณฑ์ 5%",
    customer_name: "โรงแรมริมปิง",
    farm_name: "สมาร์ทฟาร์ม สุพรรณบุรี",
    order_id: "ORD-2026-0901",
    urgency: "สูง",
    status: "เปิดอยู่",
    created_at: "2026-10-25 10:30",
    evidence_images: ["/refweb/#8 Issues.png"],
    description: "พบรอยช้ำที่เปลือกเมลอนจากการขนส่ง ไม่สามารถนำขึ้นไลน์บุฟเฟต์ได้",
    refund_amount: 3200,
  },
  {
    id: "#IS-2058",
    title: "จัดส่งล่าช้ากว่ากำหนด 6 ชม.",
    customer_name: "คาเฟ่ใบชา",
    farm_name: "สวนป้าเพ็ญ",
    order_id: "ORD-2026-0899",
    urgency: "กลาง",
    status: "กำลังดำเนินการ",
    created_at: "2026-10-25 08:15",
    evidence_images: [],
    description: "รถห้องเย็นล่าช้า ทำให้ร้านเปิดบริการช้ากว่าปกติ",
  },
  {
    id: "#IS-2049",
    title: "ขอเปลี่ยนรอบจัดส่ง",
    customer_name: "ร้านอาหารครัวบ้านสวน",
    farm_name: "ไร่คุณมงคล",
    order_id: "ORD-2026-0850",
    urgency: "ต่ำ",
    status: "ปิดแล้ว",
    created_at: "2026-10-24 16:00",
    evidence_images: [],
    description: "ขอเลื่อนวันส่งจากวันเสาร์เป็นวันจันทร์",
  },
];

describe("Produce Claims & Customer Issues Logic", () => {
  it("filters tickets by search query across ticket ID, customer, farm, or title", () => {
    const byId = filterIssues(SAMPLE_ISSUES, "2061");
    assert.equal(byId.length, 1);
    assert.equal(byId[0].id, "#IS-2061");

    const byCustomer = filterIssues(SAMPLE_ISSUES, "ริมปิง");
    assert.equal(byCustomer.length, 1);
    assert.equal(byCustomer[0].customer_name, "โรงแรมริมปิง");

    const byFarm = filterIssues(SAMPLE_ISSUES, "ป้าเพ็ญ");
    assert.equal(byFarm.length, 1);
    assert.equal(byFarm[0].farm_name, "สวนป้าเพ็ญ");
  });

  it("filters tickets by urgency", () => {
    const highUrgency = filterIssues(SAMPLE_ISSUES, "", "สูง");
    assert.equal(highUrgency.length, 1);
    assert.equal(highUrgency[0].urgency, "สูง");

    const lowUrgency = filterIssues(SAMPLE_ISSUES, "", "ต่ำ");
    assert.equal(lowUrgency.length, 1);
    assert.equal(lowUrgency[0].urgency, "ต่ำ");
  });

  it("filters tickets by status", () => {
    const openTickets = filterIssues(SAMPLE_ISSUES, "", "all", "เปิดอยู่");
    assert.equal(openTickets.length, 1);
    assert.equal(openTickets[0].status, "เปิดอยู่");

    const closedTickets = filterIssues(SAMPLE_ISSUES, "", "all", "ปิดแล้ว");
    assert.equal(closedTickets.length, 1);
    assert.equal(closedTickets[0].status, "ปิดแล้ว");
  });

  it("correctly assigns badge color classes for urgency and status", () => {
    const highBadge = getUrgencyBadgeClasses("สูง");
    assert.match(highBadge.bg, /rose/);

    const closedBadge = getStatusBadgeClasses("ปิดแล้ว");
    assert.match(closedBadge.bg, /emerald/);
  });
});
