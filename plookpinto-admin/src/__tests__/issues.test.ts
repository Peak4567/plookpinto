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
    title: "Melon bruising exceeds 5% KRI limit",
    customer_name: "Rimping Hotel",
    farm_name: "Suphanburi Smart Farm",
    order_id: "ORD-2026-0901",
    urgency: "High",
    status: "Open",
    created_at: "2026-10-25 10:30",
    evidence_images: ["/refweb/#8 Issues.png"],
    description: "Surface bruising detected during transit.",
    refund_amount: 3200,
  },
  {
    id: "#IS-2058",
    title: "Cold-chain delivery delayed 6 hours",
    customer_name: "Tea Leaf Cafe",
    farm_name: "Aunt Pen Orchard",
    order_id: "ORD-2026-0899",
    urgency: "Medium",
    status: "In Progress",
    created_at: "2026-10-25 08:15",
    evidence_images: [],
    description: "Refrigerated truck arrived late.",
  },
  {
    id: "#IS-2049",
    title: "Delivery schedule reschedule request",
    customer_name: "Garden Kitchen Restaurant",
    farm_name: "Mongkol Berry Farm",
    order_id: "ORD-2026-0850",
    urgency: "Low",
    status: "Resolved",
    created_at: "2026-10-24 16:00",
    evidence_images: [],
    description: "Moved delivery from Saturday to Monday.",
  },
];

describe("Produce Claims & Customer Issues Logic", () => {
  it("filters tickets by search query across ticket ID, customer, farm, or title", () => {
    const byId = filterIssues(SAMPLE_ISSUES, "2061");
    assert.equal(byId.length, 1);
    assert.equal(byId[0].id, "#IS-2061");

    const byCustomer = filterIssues(SAMPLE_ISSUES, "rimping");
    assert.equal(byCustomer.length, 1);
    assert.equal(byCustomer[0].customer_name, "Rimping Hotel");

    const byFarm = filterIssues(SAMPLE_ISSUES, "aunt pen");
    assert.equal(byFarm.length, 1);
    assert.equal(byFarm[0].farm_name, "Aunt Pen Orchard");
  });

  it("filters tickets by urgency", () => {
    const highUrgency = filterIssues(SAMPLE_ISSUES, "", "High");
    assert.equal(highUrgency.length, 1);
    assert.equal(highUrgency[0].urgency, "High");

    const lowUrgency = filterIssues(SAMPLE_ISSUES, "", "Low");
    assert.equal(lowUrgency.length, 1);
    assert.equal(lowUrgency[0].urgency, "Low");
  });

  it("filters tickets by status", () => {
    const openTickets = filterIssues(SAMPLE_ISSUES, "", "all", "Open");
    assert.equal(openTickets.length, 1);
    assert.equal(openTickets[0].status, "Open");

    const resolvedTickets = filterIssues(SAMPLE_ISSUES, "", "all", "Resolved");
    assert.equal(resolvedTickets.length, 1);
    assert.equal(resolvedTickets[0].status, "Resolved");
  });

  it("correctly assigns badge color classes for urgency and status", () => {
    const highBadge = getUrgencyBadgeClasses("High");
    assert.match(highBadge.bg, /#FEECEB/);

    const resolvedBadge = getStatusBadgeClasses("Resolved");
    assert.match(resolvedBadge.bg, /#E8F5E9/);
  });
});
