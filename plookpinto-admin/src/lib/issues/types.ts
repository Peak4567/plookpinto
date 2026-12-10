export type IssueUrgency = "High" | "Medium" | "Low";
export type IssueStatus = "Open" | "In Progress" | "Resolved";

export interface IssueTicket {
  id: string;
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
    case "High":
      return { bg: "bg-[#FEECEB] text-[#D92D20] border-[#FECACA]", text: "High" };
    case "Medium":
      return { bg: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]", text: "Medium" };
    case "Low":
      return { bg: "bg-[#DBEAFE] text-[#1D4ED8] border-[#BFDBFE]", text: "Low" };
  }
}

export function getStatusBadgeClasses(status: IssueStatus): {
  bg: string;
  text: string;
} {
  switch (status) {
    case "Open":
      return { bg: "bg-[#FEECEB] text-[#D92D20] border-[#FECACA]", text: "Open" };
    case "In Progress":
      return { bg: "bg-[#FEF3C7] text-[#B45309] border-[#FDE68A]", text: "In Progress" };
    case "Resolved":
      return { bg: "bg-[#E8F5E9] text-[#1B5E20] border-[#C8E6C9]", text: "Resolved" };
  }
}
