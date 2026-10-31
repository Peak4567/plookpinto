export type IssueUrgency = "สูง" | "กลาง" | "ต่ำ";
export type IssueStatus = "เปิดอยู่" | "กำลังดำเนินการ" | "ปิดแล้ว";

export interface IssueTicket {
  id: string; // e.g. "#IS-2061"
  title: string;
  customer_name: string;
  farm_name: string;
  order_id: string;
  urgency: IssueUrgency;
  status: IssueStatus;
  created_at: string;
  evidence_images: string[];
  description: string;
  refund_amount?: number;
  resolution_note?: string;
}

export interface IssueKpi {
  open_count: number;
  in_progress_count: number;
  closed_this_month: number;
  avg_resolution_hours: number;
  satisfaction_score: number;
  satisfaction_delta: string;
}

export function filterIssues(
  issues: IssueTicket[],
  query: string,
  urgencyFilter?: IssueUrgency | "all",
  statusFilter?: IssueStatus | "all"
): IssueTicket[] {
  const q = query.trim().toLowerCase();
  return issues.filter((issue) => {
    const matchesQuery =
      !q ||
      issue.id.toLowerCase().includes(q) ||
      issue.title.toLowerCase().includes(q) ||
      issue.customer_name.toLowerCase().includes(q) ||
      issue.farm_name.toLowerCase().includes(q) ||
      issue.order_id.toLowerCase().includes(q);

    const matchesUrgency =
      !urgencyFilter || urgencyFilter === "all" || issue.urgency === urgencyFilter;

    const matchesStatus =
      !statusFilter || statusFilter === "all" || issue.status === statusFilter;

    return matchesQuery && matchesUrgency && matchesStatus;
  });
}

export function getUrgencyBadgeClasses(urgency: IssueUrgency): {
  bg: string;
  text: string;
} {
  switch (urgency) {
    case "สูง":
      return { bg: "bg-rose-50 text-rose-700 border-rose-200", text: "สูง" };
    case "กลาง":
      return { bg: "bg-amber-50 text-amber-700 border-amber-200", text: "กลาง" };
    case "ต่ำ":
      return { bg: "bg-blue-50 text-blue-700 border-blue-200", text: "ต่ำ" };
  }
}

export function getStatusBadgeClasses(status: IssueStatus): {
  bg: string;
  text: string;
} {
  switch (status) {
    case "เปิดอยู่":
      return { bg: "bg-rose-50 text-rose-700 border-rose-200", text: "เปิดอยู่" };
    case "กำลังดำเนินการ":
      return { bg: "bg-amber-50 text-amber-700 border-amber-200", text: "กำลังดำเนินการ" };
    case "ปิดแล้ว":
      return { bg: "bg-emerald-50 text-emerald-700 border-emerald-200", text: "ปิดแล้ว" };
  }
}
