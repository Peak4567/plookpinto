"use client";

import React, { useState, useEffect, useCallback } from "react";
import {
  AlertTriangle,
  Search,
  RefreshCw,
  Clock,
  CheckCircle2,
  AlertCircle,
  Star,
  Loader2,
  X,
  MessageSquareText,
} from "lucide-react";
import {
  getIssues,
  getIssueKpis,
  resolveIssueAction,
} from "@/app/actions/issues";
import {
  type IssueTicket,
  type IssueKpi,
  type IssueStatus,
  type IssueUrgency,
  filterIssues,
  getUrgencyBadgeClasses,
  getStatusBadgeClasses,
} from "@/lib/issues/types";

export default function IssuesPage() {
  const [issues, setIssues] = useState<IssueTicket[]>([]);
  const [kpi, setKpi] = useState<IssueKpi>({
    open_count: 0,
    in_progress_count: 0,
    closed_this_month: 0,
    avg_resolution_hours: 0,
    satisfaction_score: 5.0,
    satisfaction_delta: "+0.0",
  });
  const [loading, setLoading] = useState(true);
  const [query, setQuery] = useState("");
  const [urgencyFilter, setUrgencyFilter] = useState<IssueUrgency | "all">("all");
  const [statusFilter, setStatusFilter] = useState<IssueStatus | "all">("all");
  const [selected, setSelected] = useState<IssueTicket | null>(null);
  const [newStatus, setNewStatus] = useState<IssueStatus>("In Progress");
  const [note, setNote] = useState("");
  const [saving, setSaving] = useState(false);
  const [toast, setToast] = useState<{ type: "success" | "error"; text: string } | null>(
    null
  );

  const loadData = useCallback(async () => {
    setLoading(true);
    const [issRes, kpiRes] = await Promise.all([getIssues(), getIssueKpis()]);
    if (issRes.error) {
      setToast({ type: "error", text: issRes.error });
    } else {
      setIssues(issRes.data);
    }
    if (!kpiRes.error) {
      setKpi(kpiRes.data);
    }
    setLoading(false);
  }, []);

  useEffect(() => {
    loadData();
  }, [loadData]);

  const openModal = (ticket: IssueTicket) => {
    setSelected(ticket);
    setNewStatus(ticket.status);
    setNote(ticket.resolution_note || "");
  };

  const handleSave = async () => {
    if (!selected) return;
    setSaving(true);
    setToast(null);
    const res = await resolveIssueAction(selected.id, newStatus, note.trim());
    setSaving(false);

    if (!res.success) {
      setToast({ type: "error", text: res.error || "Failed to update issue claim." });
      return;
    }

    setToast({
      type: "success",
      text: `Ticket ${selected.id} updated to ${newStatus}.`,
    });
    setSelected(null);
    await loadData();
  };

  const filtered = filterIssues(issues, query, urgencyFilter, statusFilter);

  return (
    <div className="space-y-6">
      {/* Header */}
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Issue Claims & Dispute Resolution
          </h1>
          <p className="text-sm text-[#666666] mt-0.5">
            Review buyer produce quality claims, delivery tickets, and record resolution outcomes.
          </p>
        </div>
        <button
          onClick={loadData}
          disabled={loading}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#1F1F1F] hover:bg-[#F2FBF3] transition-colors"
        >
          <RefreshCw className={`w-4 h-4 text-[#2E7D32] ${loading ? "animate-spin" : ""}`} />
          Refresh Tickets
        </button>
      </div>

      {toast && (
        <div
          className={`flex items-center justify-between px-4 py-3 rounded-xl border text-sm font-medium ${
            toast.type === "success"
              ? "bg-[#E8F5E9] border-[#C8E6C9] text-[#1B5E20]"
              : "bg-[#FEECEB] border-[#FECACA] text-[#D92D20]"
          }`}
        >
          <div className="flex items-center gap-2">
            {toast.type === "success" ? (
              <CheckCircle2 className="w-4 h-4" />
            ) : (
              <AlertCircle className="w-4 h-4" />
            )}
            <span>{toast.text}</span>
          </div>
          <button onClick={() => setToast(null)} className="opacity-70 hover:opacity-100">
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      {/* KPIs */}
      <div className="grid grid-cols-1 sm:grid-cols-2 lg:grid-cols-4 gap-4">
        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Open Claims
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#FFDCE7] flex items-center justify-center">
              <AlertTriangle className="w-4 h-4 text-[#D92D20]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpi.open_count}</p>
          <p className="text-xs text-[#666666] mt-1">Awaiting admin triage</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              In Progress
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#FFF1C2] flex items-center justify-center">
              <Clock className="w-4 h-4 text-[#B45309]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpi.in_progress_count}</p>
          <p className="text-xs text-[#666666] mt-1">Under investigation with farm</p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Resolved Tickets
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#DDF3D9] flex items-center justify-center">
              <CheckCircle2 className="w-4 h-4 text-[#2E7D32]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">{kpi.closed_this_month}</p>
          <p className="text-xs text-[#666666] mt-1">
            Avg resolution: {kpi.avg_resolution_hours}h
          </p>
        </div>

        <div className="bg-white rounded-2xl border border-[#E5EAE5] p-5 shadow-xs">
          <div className="flex items-center justify-between">
            <span className="text-xs font-semibold uppercase tracking-wider text-[#666666]">
              Resolution CSAT
            </span>
            <div className="w-9 h-9 rounded-xl bg-[#DBEAFE] flex items-center justify-center">
              <Star className="w-4 h-4 text-[#1D4ED8]" />
            </div>
          </div>
          <p className="text-2xl font-bold text-[#1F1F1F] mt-3">
            {kpi.satisfaction_score.toFixed(1)} / 5.0
          </p>
          <p className="text-xs text-[#2E7D32] font-medium mt-1">
            {kpi.satisfaction_delta} vs last period
          </p>
        </div>
      </div>

      {/* Filters & Table */}
      <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden">
        <div className="p-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex flex-col md:flex-row gap-3 md:items-center md:justify-between">
          <div className="relative flex-1 max-w-md">
            <Search className="w-4 h-4 text-[#9E9E9E] absolute left-3.5 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              value={query}
              onChange={(e) => setQuery(e.target.value)}
              placeholder="Search ticket #, subject, customer, or order..."
              className="w-full pl-10 pr-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#2E7D32]"
            />
          </div>

          <div className="flex items-center gap-2 flex-wrap">
            <select
              value={urgencyFilter}
              onChange={(e) => setUrgencyFilter(e.target.value as IssueUrgency | "all")}
              className="px-3 py-2 rounded-xl bg-white border border-[#E5EAE5] text-xs font-medium text-[#424242] focus:outline-none focus:border-[#2E7D32]"
            >
              <option value="all">All Urgency</option>
              <option value="High">High</option>
              <option value="Medium">Medium</option>
              <option value="Low">Low</option>
            </select>

            <select
              value={statusFilter}
              onChange={(e) => setStatusFilter(e.target.value as IssueStatus | "all")}
              className="px-3 py-2 rounded-xl bg-white border border-[#E5EAE5] text-xs font-medium text-[#424242] focus:outline-none focus:border-[#2E7D32]"
            >
              <option value="all">All Statuses</option>
              <option value="Open">Open</option>
              <option value="In Progress">In Progress</option>
              <option value="Resolved">Resolved</option>
            </select>
          </div>
        </div>

        <div className="overflow-x-auto">
          <table className="w-full text-left border-collapse">
            <thead>
              <tr className="border-b border-[#E5EAE5] bg-[#F9FBF9] text-[11px] font-semibold uppercase tracking-wider text-[#666666]">
                <th className="py-3.5 px-5">Ticket ID</th>
                <th className="py-3.5 px-5">Subject</th>
                <th className="py-3.5 px-5">Customer</th>
                <th className="py-3.5 px-5">Order Ref</th>
                <th className="py-3.5 px-5">Urgency</th>
                <th className="py-3.5 px-5">Status</th>
                <th className="py-3.5 px-5 text-right">Action</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-[#EEEEEE] text-sm">
              {loading ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#666666]">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                    Loading issue claims...
                  </td>
                </tr>
              ) : filtered.length === 0 ? (
                <tr>
                  <td colSpan={7} className="py-12 text-center text-[#666666]">
                    No issue tickets match your current filters.
                  </td>
                </tr>
              ) : (
                filtered.map((ticket) => {
                  const urg = getUrgencyBadgeClasses(ticket.urgency);
                  const st = getStatusBadgeClasses(ticket.status);
                  return (
                    <tr
                      key={ticket.id}
                      onClick={() => openModal(ticket)}
                      className="hover:bg-[#F6FAF6] transition-colors cursor-pointer"
                    >
                      <td className="py-3.5 px-5 font-semibold text-[#1F1F1F]">{ticket.id}</td>
                      <td className="py-3.5 px-5">
                        <p className="font-medium text-[#1F1F1F]">{ticket.title}</p>
                        <p className="text-xs text-[#666666] truncate max-w-xs">
                          {ticket.description || "No details"}
                        </p>
                      </td>
                      <td className="py-3.5 px-5 text-[#424242]">{ticket.customer_name}</td>
                      <td className="py-3.5 px-5 font-mono text-xs text-[#666666]">
                        {ticket.order_id}
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${urg.bg}`}
                        >
                          {urg.text}
                        </span>
                      </td>
                      <td className="py-3.5 px-5">
                        <span
                          className={`inline-flex px-2.5 py-0.5 rounded-full text-xs font-semibold border ${st.bg}`}
                        >
                          {st.text}
                        </span>
                      </td>
                      <td className="py-3.5 px-5 text-right">
                        <button
                          onClick={(e) => {
                            e.stopPropagation();
                            openModal(ticket);
                          }}
                          className="inline-flex items-center gap-1.5 px-3 py-1.5 rounded-lg bg-[#E8F5E9] hover:bg-[#DDF3D9] text-[#1B5E20] text-xs font-semibold transition-colors"
                        >
                          <MessageSquareText className="w-3.5 h-3.5" />
                          Resolve
                        </button>
                      </td>
                    </tr>
                  );
                })
              )}
            </tbody>
          </table>
        </div>
      </div>

      {/* Resolution Modal */}
      {selected && (
        <div className="fixed inset-0 z-50 flex items-center justify-center bg-black/30 backdrop-blur-[2px] p-4">
          <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xl max-w-lg w-full overflow-hidden">
            <div className="px-6 py-4 border-b border-[#E5EAE5] bg-[#FAFCFA] flex items-center justify-between">
              <div>
                <h2 className="text-lg font-bold text-[#1F1F1F]">{selected.id}</h2>
                <p className="text-xs text-[#666666]">
                  Submitted by {selected.customer_name} · {selected.created_at}
                </p>
              </div>
              <button
                onClick={() => setSelected(null)}
                className="p-1.5 rounded-lg text-[#666666] hover:bg-[#EEEEEE]"
              >
                <X className="w-5 h-5" />
              </button>
            </div>

            <div className="p-6 space-y-4">
              <div className="p-4 rounded-xl bg-[#F9FBF9] border border-[#E5EAE5]">
                <p className="text-sm font-semibold text-[#1F1F1F]">{selected.title}</p>
                <p className="text-sm text-[#424242] mt-1 whitespace-pre-wrap">
                  {selected.description || "No additional claim description provided."}
                </p>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#666666] mb-1.5">
                  Ticket Status
                </label>
                <select
                  value={newStatus}
                  onChange={(e) => setNewStatus(e.target.value as IssueStatus)}
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] focus:outline-none focus:border-[#2E7D32]"
                >
                  <option value="Open">Open</option>
                  <option value="In Progress">In Progress</option>
                  <option value="Resolved">Resolved</option>
                </select>
              </div>

              <div>
                <label className="block text-xs font-semibold uppercase tracking-wider text-[#666666] mb-1.5">
                  Admin Resolution Note
                </label>
                <textarea
                  rows={3}
                  value={note}
                  onChange={(e) => setNote(e.target.value)}
                  placeholder="Document investigation findings, refund actions, or farm follow-up..."
                  className="w-full px-3.5 py-2.5 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#2E7D32]"
                />
              </div>
            </div>

            <div className="px-6 py-4 bg-[#FAFCFA] border-t border-[#E5EAE5] flex justify-end gap-3">
              <button
                onClick={() => setSelected(null)}
                className="px-4 py-2 rounded-xl border border-[#E5EAE5] bg-white text-sm font-medium text-[#424242] hover:bg-[#F6F6F6]"
              >
                Cancel
              </button>
              <button
                onClick={handleSave}
                disabled={saving}
                className="inline-flex items-center gap-2 px-5 py-2 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold disabled:opacity-60"
              >
                {saving && <Loader2 className="w-4 h-4 animate-spin" />}
                Save Resolution
              </button>
            </div>
          </div>
        </div>
      )}
    </div>
  );
}
