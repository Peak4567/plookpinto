"use client";

import React, { useState, useEffect, useCallback, useRef } from "react";
import {
  MessageSquare,
  Send,
  RefreshCw,
  Search,
  MapPin,
  Package,
  Loader2,
  AlertCircle,
  X,
} from "lucide-react";
import {
  getConversations,
  getMessages,
  sendChatMessage,
} from "@/app/actions/chat";
import {
  type ChatConversation,
  type ChatMessage,
  QUICK_REPLIES,
} from "@/lib/chat/types";

export default function StoreChatPage() {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConv, setActiveConv] = useState<ChatConversation | null>(null);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [search, setSearch] = useState("");
  const [draft, setDraft] = useState("");
  const [loadingConvs, setLoadingConvs] = useState(true);
  const [loadingMsgs, setLoadingMsgs] = useState(false);
  const [sending, setSending] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const endRef = useRef<HTMLDivElement | null>(null);

  const loadConversations = useCallback(async () => {
    setLoadingConvs(true);
    const res = await getConversations();
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setConversations(res.data);
      setActiveConv((prev) => {
        if (!prev) return res.data[0] || null;
        return res.data.find((c) => c.id === prev.id) || res.data[0] || null;
      });
    }
    setLoadingConvs(false);
  }, []);

  const loadMessages = useCallback(async (convId: number) => {
    setLoadingMsgs(true);
    const res = await getMessages(convId);
    if (res.error) {
      setErrorMsg(res.error);
    } else {
      setMessages(res.data);
    }
    setLoadingMsgs(false);
  }, []);

  useEffect(() => {
    loadConversations();
  }, [loadConversations]);

  useEffect(() => {
    if (activeConv) {
      loadMessages(activeConv.id);
    } else {
      setMessages([]);
    }
  }, [activeConv, loadMessages]);

  useEffect(() => {
    endRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const handleSend = async (textToSend?: string) => {
    const content = (textToSend ?? draft).trim();
    if (!activeConv || !content) return;
    setSending(true);
    setErrorMsg(null);
    const res = await sendChatMessage(activeConv.id, content);
    setSending(false);

    if (res.error) {
      setErrorMsg(res.error);
      return;
    }

    setMessages((prev) => [...prev, res.data]);
    if (!textToSend) setDraft("");
    setConversations((prev) =>
      prev.map((c) =>
        c.id === activeConv.id
          ? { ...c, last_message: content, last_time: res.data.created_at, unread_count: 0 }
          : c
      )
    );
  };

  const filtered = conversations.filter((c) => {
    const q = search.trim().toLowerCase();
    return (
      !q ||
      c.farm_name.toLowerCase().includes(q) ||
      c.location.toLowerCase().includes(q) ||
      c.last_message.toLowerCase().includes(q)
    );
  });

  return (
    <div className="space-y-5">
      <div className="flex flex-col sm:flex-row sm:items-center sm:justify-between gap-3">
        <div>
          <h1 className="text-2xl font-bold text-[#1F1F1F] tracking-tight">
            Store & Farmer Chat
          </h1>
          <p className="text-sm text-[#666666] mt-0.5">
            Direct messaging channel with partner farms for Shop Review, logistics, and order support.
          </p>
        </div>
        <button
          onClick={loadConversations}
          disabled={loadingConvs}
          className="inline-flex items-center gap-2 px-4 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm font-medium text-[#1F1F1F] hover:bg-[#F2FBF3] transition-colors"
        >
          <RefreshCw className={`w-4 h-4 text-[#2E7D32] ${loadingConvs ? "animate-spin" : ""}`} />
          Refresh Inbox
        </button>
      </div>

      {errorMsg && (
        <div className="flex items-center justify-between px-4 py-3 rounded-xl bg-[#FEECEB] border border-[#FECACA] text-[#D92D20] text-sm font-medium">
          <div className="flex items-center gap-2">
            <AlertCircle className="w-4 h-4" />
            <span>{errorMsg}</span>
          </div>
          <button onClick={() => setErrorMsg(null)}>
            <X className="w-4 h-4" />
          </button>
        </div>
      )}

      <div className="bg-white rounded-2xl border border-[#E5EAE5] shadow-xs overflow-hidden grid grid-cols-1 lg:grid-cols-12 min-h-[600px]">
        {/* Left Sidebar: Conversations */}
        <div className="lg:col-span-4 border-r border-[#E5EAE5] flex flex-col">
          <div className="p-3.5 border-b border-[#E5EAE5] bg-[#FAFCFA]">
            <div className="relative">
              <Search className="w-4 h-4 text-[#9E9E9E] absolute left-3 top-1/2 -translate-y-1/2" />
              <input
                type="text"
                value={search}
                onChange={(e) => setSearch(e.target.value)}
                placeholder="Search farms or messages..."
                className="w-full pl-9 pr-3 py-2 rounded-xl bg-white border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:border-[#2E7D32]"
              />
            </div>
          </div>

          <div className="divide-y divide-[#EEEEEE] overflow-y-auto flex-1 max-h-[540px]">
            {loadingConvs ? (
              <div className="p-10 text-center text-sm text-[#666666]">
                <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                Loading conversations...
              </div>
            ) : filtered.length === 0 ? (
              <div className="p-10 text-center text-sm text-[#666666]">
                No store conversations found.
              </div>
            ) : (
              filtered.map((conv) => {
                const isSelected = activeConv?.id === conv.id;
                return (
                  <button
                    key={conv.id}
                    onClick={() => setActiveConv(conv)}
                    className={`w-full text-left p-4 flex items-start gap-3 transition-colors ${
                      isSelected
                        ? "bg-[#F2FBF3] border-l-4 border-l-[#2E7D32]"
                        : "hover:bg-[#FAFCFA]"
                    }`}
                  >
                    <div
                      className={`w-10 h-10 rounded-full ${conv.avatar_bg} ${conv.avatar_text} flex items-center justify-center font-bold text-xs shrink-0`}
                    >
                      {conv.initials}
                    </div>
                    <div className="min-w-0 flex-1">
                      <div className="flex items-center justify-between gap-2">
                        <p className="text-sm font-semibold text-[#1F1F1F] truncate">
                          {conv.farm_name}
                        </p>
                        <span className="text-[11px] text-[#666666] shrink-0">
                          {conv.last_time}
                        </span>
                      </div>
                      <p className="text-xs text-[#666666] truncate mt-0.5">{conv.last_message}</p>
                      <div className="flex items-center justify-between mt-1.5">
                        <span className="text-[11px] text-[#9E9E9E]">{conv.location}</span>
                        {conv.unread_count > 0 && (
                          <span className="px-1.5 py-0.5 rounded-full bg-[#2E7D32] text-white text-[10px] font-bold">
                            {conv.unread_count}
                          </span>
                        )}
                      </div>
                    </div>
                  </button>
                );
              })
            )}
          </div>
        </div>

        {/* Right Pane: Active Thread */}
        <div className="lg:col-span-8 flex flex-col bg-[#F9FBF9]">
          {activeConv ? (
            <>
              {/* Thread Header */}
              <div className="px-6 py-4 bg-white border-b border-[#E5EAE5] flex items-center justify-between">
                <div className="flex items-center gap-3">
                  <div
                    className={`w-10 h-10 rounded-full ${activeConv.avatar_bg} ${activeConv.avatar_text} flex items-center justify-center font-bold text-xs`}
                  >
                    {activeConv.initials}
                  </div>
                  <div>
                    <h2 className="text-base font-bold text-[#1F1F1F]">{activeConv.farm_name}</h2>
                    <div className="flex items-center gap-3 text-xs text-[#666666] mt-0.5">
                      <span className="inline-flex items-center gap-1">
                        <MapPin className="w-3.5 h-3.5 text-[#2E7D32]" />
                        {activeConv.location}
                      </span>
                      <span className="inline-flex items-center gap-1">
                        <Package className="w-3.5 h-3.5 text-[#2E7D32]" />
                        {activeConv.product_count} listed items
                      </span>
                    </div>
                  </div>
                </div>
                <span className="px-2.5 py-1 rounded-full text-xs font-semibold bg-[#E8F5E9] text-[#1B5E20] border border-[#C8E6C9]">
                  Live Thread #{activeConv.id}
                </span>
              </div>

              {/* Messages Feed */}
              <div className="flex-1 p-6 space-y-4 overflow-y-auto max-h-[390px]">
                {loadingMsgs ? (
                  <div className="py-12 text-center text-sm text-[#666666]">
                    <Loader2 className="w-5 h-5 animate-spin mx-auto mb-2 text-[#2E7D32]" />
                    Loading messages...
                  </div>
                ) : messages.length === 0 ? (
                  <div className="py-12 text-center text-sm text-[#666666]">
                    No messages in this conversation yet. Send a greeting below.
                  </div>
                ) : (
                  messages.map((msg) => {
                    const isAdmin = msg.sender_type === "admin";
                    return (
                      <div
                        key={msg.id}
                        className={`flex flex-col ${isAdmin ? "items-end" : "items-start"}`}
                      >
                        <div
                          className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm shadow-xs ${
                            isAdmin
                              ? "bg-[#2E7D32] text-white rounded-br-sm"
                              : "bg-white text-[#1F1F1F] border border-[#E5EAE5] rounded-bl-sm"
                          }`}
                        >
                          <p className="whitespace-pre-wrap leading-relaxed">{msg.content}</p>
                        </div>
                        <span className="text-[11px] text-[#9E9E9E] mt-1 px-1">
                          {msg.sender_name} · {msg.created_at}
                        </span>
                      </div>
                    );
                  })
                )}
                <div ref={endRef} />
              </div>

              {/* Quick Replies + Composer */}
              <div className="p-4 bg-white border-t border-[#E5EAE5] space-y-3">
                <div className="flex items-center gap-2 flex-wrap">
                  {QUICK_REPLIES.map((qr, i) => (
                    <button
                      key={i}
                      onClick={() => handleSend(qr)}
                      disabled={sending}
                      className="px-3 py-1 rounded-full bg-[#F2FBF3] hover:bg-[#E8F5E9] border border-[#C8E6C9] text-xs font-medium text-[#1B5E20] transition-colors"
                    >
                      {qr}
                    </button>
                  ))}
                </div>
                <form
                  onSubmit={(e) => {
                    e.preventDefault();
                    handleSend();
                  }}
                  className="flex items-center gap-2.5"
                >
                  <input
                    type="text"
                    value={draft}
                    onChange={(e) => setDraft(e.target.value)}
                    placeholder={`Message ${activeConv.farm_name}...`}
                    className="flex-1 px-4 py-2.5 rounded-xl bg-[#F6F6F6] border border-[#E5EAE5] text-sm text-[#1F1F1F] placeholder:text-[#9E9E9E] focus:outline-none focus:bg-white focus:border-[#2E7D32]"
                  />
                  <button
                    type="submit"
                    disabled={sending || !draft.trim()}
                    className="inline-flex items-center gap-2 px-5 py-2.5 rounded-xl bg-[#2E7D32] hover:bg-[#1B5E20] text-white text-sm font-semibold transition-colors disabled:opacity-50"
                  >
                    {sending ? (
                      <Loader2 className="w-4 h-4 animate-spin" />
                    ) : (
                      <Send className="w-4 h-4" />
                    )}
                    Send
                  </button>
                </form>
              </div>
            </>
          ) : (
            <div className="flex-1 flex flex-col items-center justify-center p-12 text-center">
              <div className="w-14 h-14 rounded-2xl bg-[#E8F5E9] flex items-center justify-center mb-3">
                <MessageSquare className="w-7 h-7 text-[#2E7D32]" />
              </div>
              <p className="text-base font-bold text-[#1F1F1F]">Select a Store Conversation</p>
              <p className="text-sm text-[#666666] mt-1">
                Choose a farm thread on the left to inspect messages and reply in real time.
              </p>
            </div>
          )}
        </div>
      </div>
    </div>
  );
}
