"use client";

import { useState, useEffect, useRef } from "react";
import {
  Search,
  Send,
  Paperclip,
  CheckCheck,
  Store,
  MapPin,
  Package,
  Phone,
  Sparkles,
  Image as ImageIcon,
} from "lucide-react";
import {
  type ChatConversation,
  type ChatMessage,
  QUICK_REPLIES,
} from "@/lib/chat/types";
import {
  getConversations,
  getMessages,
  sendChatMessage,
} from "@/app/actions/chat";

export default function StoreChatPage() {
  const [conversations, setConversations] = useState<ChatConversation[]>([]);
  const [activeConvId, setActiveConvId] = useState<number>(1);
  const [messages, setMessages] = useState<ChatMessage[]>([]);
  const [inputMessage, setInputMessage] = useState("");
  const [searchQuery, setSearchQuery] = useState("");
  const [loading, setLoading] = useState(true);
  const [sending, setSending] = useState(false);
  const messagesEndRef = useRef<HTMLDivElement>(null);

  useEffect(() => {
    async function loadInitial() {
      setLoading(true);
      const convRes = await getConversations();
      if (convRes.data) {
        setConversations(convRes.data);
        if (convRes.data.length > 0) {
          setActiveConvId(convRes.data[0].id);
          const msgRes = await getMessages(convRes.data[0].id);
          if (msgRes.data) setMessages(msgRes.data);
        }
      }
      setLoading(false);
    }
    loadInitial();
  }, []);

  const activeConv = conversations.find((c) => c.id === activeConvId);

  const handleSelectConv = async (convId: number) => {
    setActiveConvId(convId);
    const res = await getMessages(convId);
    if (res.data) setMessages(res.data);
    // Mark as read locally
    setConversations((prev) =>
      prev.map((c) => (c.id === convId ? { ...c, unread_count: 0 } : c))
    );
  };

  const handleSend = async (contentToSend?: string) => {
    const text = (contentToSend || inputMessage).trim();
    if (!text || sending) return;

    setSending(true);
    setInputMessage("");

    // Optimistic update
    const optimisticMsg: ChatMessage = {
      id: `temp-${Date.now()}`,
      conversation_id: activeConvId,
      sender_type: "admin",
      sender_name: "Admin ปลูกปิ่นโต",
      content: text,
      created_at: new Date().toLocaleTimeString("th-TH", {
        hour: "2-digit",
        minute: "2-digit",
      }) + " น.",
    };
    setMessages((prev) => [...prev, optimisticMsg]);

    const res = await sendChatMessage(activeConvId, text);
    if (res.data) {
      setMessages((prev) =>
        prev.map((m) => (m.id === optimisticMsg.id ? res.data : m))
      );
      // Update last message in conversation list
      setConversations((prev) =>
        prev.map((c) =>
          c.id === activeConvId
            ? { ...c, last_message: text, last_time: "เมื่อสักครู่" }
            : c
        )
      );
    }
    setSending(false);
  };

  useEffect(() => {
    messagesEndRef.current?.scrollIntoView({ behavior: "smooth" });
  }, [messages]);

  const filteredConversations = conversations.filter(
    (c) =>
      c.farm_name.toLowerCase().includes(searchQuery.toLowerCase()) ||
      c.location.toLowerCase().includes(searchQuery.toLowerCase())
  );

  return (
    <div className="flex h-[calc(100vh-6rem)] bg-white dark:bg-[#191919] border border-slate-200 dark:border-[#2A2A2A] rounded-2xl overflow-hidden shadow-none">
      {/* LEFT PANE: Conversation List */}
      <div className="w-80 md:w-96 border-r border-slate-200 dark:border-[#2A2A2A] bg-white dark:bg-[#151515] flex flex-col shrink-0 shadow-none">
        <div className="p-4 border-b border-slate-200 dark:border-[#2A2A2A]">
          <div className="flex items-center justify-between mb-3">
            <h1 className="text-lg font-bold text-slate-900 dark:text-white flex items-center gap-2">
              <Store className="w-5 h-5 text-emerald-600 dark:text-emerald-400" />
              แชทร้านค้าเกษตรกร
            </h1>
            <span className="text-xs bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 font-semibold px-2 py-0.5 rounded-full border border-emerald-200 dark:border-emerald-800 shadow-none">
              {conversations.reduce((acc, c) => acc + c.unread_count, 0)} ข้อความใหม่
            </span>
          </div>

          <div className="relative">
            <Search className="w-4 h-4 text-slate-400 absolute left-3 top-1/2 -translate-y-1/2" />
            <input
              type="text"
              placeholder="ค้นหาชื่อร้านค้า, จังหวัด..."
              value={searchQuery}
              onChange={(e) => setSearchQuery(e.target.value)}
              className="w-full pl-9 pr-3 py-2 text-sm bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 shadow-none transition-all"
            />
          </div>
        </div>

        <div className="flex-1 overflow-y-auto divide-y divide-slate-100 dark:divide-white/[0.06]">
          {loading ? (
            <div className="p-8 text-center text-slate-400 text-sm">กำลังโหลดบทสนทนา...</div>
          ) : filteredConversations.length === 0 ? (
            <div className="p-8 text-center text-slate-400 text-sm">ไม่พบร้านค้าที่ค้นหา</div>
          ) : (
            filteredConversations.map((conv) => {
              const isSelected = conv.id === activeConvId;
              return (
                <button
                  key={conv.id}
                  onClick={() => handleSelectConv(conv.id)}
                  className={`w-full text-left p-4 hover:bg-slate-50 dark:hover:bg-[#303030]/60 transition-colors flex items-start gap-3 relative cursor-pointer ${
                    isSelected ? "bg-emerald-50/60 dark:bg-[#202020] border-l-4 border-emerald-500" : ""
                  }`}
                >
                  <div
                    className={`w-11 h-11 rounded-full ${conv.avatar_bg} ${conv.avatar_text} font-bold flex items-center justify-center shrink-0 text-sm shadow-none`}
                  >
                    {conv.initials}
                  </div>
                  <div className="flex-1 min-w-0">
                    <div className="flex items-center justify-between mb-0.5">
                      <span className="text-sm font-bold text-slate-900 dark:text-white truncate">
                        {conv.farm_name}
                      </span>
                      <span className="text-[11px] text-slate-400 dark:text-slate-500 shrink-0">
                        {conv.last_time}
                      </span>
                    </div>
                    <div className="flex items-center gap-1.5 text-xs text-slate-500 dark:text-slate-400 mb-1">
                      <MapPin className="w-3 h-3 text-slate-400" />
                      <span>{conv.location}</span>
                      <span>•</span>
                      <Package className="w-3 h-3 text-slate-400" />
                      <span>{conv.product_count} รายการ</span>
                    </div>
                    <p className="text-xs text-slate-600 dark:text-slate-300 truncate">{conv.last_message}</p>
                  </div>
                  {conv.unread_count > 0 && (
                    <span className="w-5 h-5 bg-emerald-600 text-white rounded-full text-[11px] font-bold flex items-center justify-center shrink-0 mt-1 shadow-none">
                      {conv.unread_count}
                    </span>
                  )}
                </button>
              );
            })
          )}
        </div>
      </div>

      {/* RIGHT PANE: Chat Thread */}
      <div className="flex-1 flex flex-col bg-slate-50 dark:bg-[#101010]">
        {activeConv ? (
          <>
            {/* Thread Header */}
            <div className="p-4 bg-white dark:bg-[#151515] border-b border-slate-200 dark:border-[#2A2A2A] flex items-center justify-between shrink-0 shadow-none">
              <div className="flex items-center gap-3">
                <div
                  className={`w-10 h-10 rounded-full ${activeConv.avatar_bg} ${activeConv.avatar_text} font-bold flex items-center justify-center text-sm shadow-none`}
                >
                  {activeConv.initials}
                </div>
                <div>
                  <div className="flex items-center gap-2">
                    <h2 className="text-base font-bold text-slate-900 dark:text-white">
                      {activeConv.farm_name}
                    </h2>
                    <span className="inline-flex items-center gap-1 text-[11px] font-semibold bg-emerald-100 dark:bg-emerald-950/60 text-emerald-800 dark:text-emerald-300 border border-emerald-200 dark:border-emerald-800 px-2 py-0.5 rounded-full shadow-none">
                      <span className="w-1.5 h-1.5 rounded-full bg-emerald-500 animate-pulse"></span>
                      กำลังออนไลน์
                    </span>
                  </div>
                  <div className="flex items-center gap-2 text-xs text-slate-500 dark:text-slate-400 mt-0.5">
                    <span>{activeConv.location}</span>
                    <span>•</span>
                    <span>มีสินค้าวางจำหน่าย {activeConv.product_count} ชนิด</span>
                  </div>
                </div>
              </div>

              <div className="flex items-center gap-2">
                <button
                  type="button"
                  onClick={() => alert(`โทรติดต่อร้านค้า: 081-999-4211`)}
                  className="px-3 py-1.5 text-xs font-medium text-slate-600 dark:text-slate-300 bg-slate-100 dark:bg-[#202020] hover:bg-slate-200 dark:hover:bg-[#303030] border border-transparent dark:border-white/[0.06] rounded-xl flex items-center gap-1.5 transition-colors cursor-pointer shadow-none"
                >
                  <Phone className="w-3.5 h-3.5 text-slate-500 dark:text-slate-400" />
                  โทรติดต่อ
                </button>
              </div>
            </div>

            {/* Messages Scroll Area */}
            <div className="flex-1 overflow-y-auto p-4 space-y-4">
              <div className="text-center my-2">
                <span className="text-[11px] bg-slate-200/80 dark:bg-[#202020] text-slate-600 dark:text-slate-300 border border-transparent dark:border-white/[0.06] px-3 py-1 rounded-full font-medium shadow-none">
                  เริ่มการสนทนาที่เข้ารหัสและบันทึกในระบบ Pinto Agri-Hub
                </span>
              </div>

              {messages.map((msg) => {
                const isAdmin = msg.sender_type === "admin";
                return (
                  <div
                    key={msg.id}
                    className={`flex flex-col ${isAdmin ? "items-end" : "items-start"}`}
                  >
                    <div className="flex items-center gap-1.5 mb-1 px-1">
                      <span className="text-[11px] font-medium text-slate-500 dark:text-slate-400">
                        {msg.sender_name}
                      </span>
                      <span className="text-[10px] text-slate-400 dark:text-slate-500">{msg.created_at}</span>
                    </div>

                    <div
                      className={`max-w-[75%] rounded-2xl px-4 py-2.5 text-sm leading-relaxed shadow-none ${
                        isAdmin
                          ? "bg-[#00875a] text-white rounded-tr-none"
                          : "bg-white dark:bg-[#191919] text-slate-900 dark:text-white border border-slate-200/80 dark:border-[#2A2A2A] rounded-tl-none"
                      }`}
                    >
                      <p className="whitespace-pre-wrap">{msg.content}</p>
                      {msg.image_url && (
                        <div className="mt-2 rounded-lg overflow-hidden border border-emerald-700">
                          <img
                            src={msg.image_url}
                            alt="ภาพแนบ"
                            className="max-h-60 object-cover w-full"
                          />
                        </div>
                      )}
                    </div>
                  </div>
                );
              })}
              <div ref={messagesEndRef} />
            </div>

            {/* Quick Replies Bar */}
            <div className="px-4 py-2 bg-white dark:bg-[#151515] border-t border-slate-200/80 dark:border-[#2A2A2A] flex items-center gap-2 overflow-x-auto shrink-0 scrollbar-none shadow-none">
              <div className="flex items-center gap-1 text-xs font-semibold text-emerald-800 dark:text-emerald-400 shrink-0">
                <Sparkles className="w-3.5 h-3.5 text-emerald-600 dark:text-emerald-400" />
                <span>คำตอบด่วน:</span>
              </div>
              {QUICK_REPLIES.map((reply, i) => (
                <button
                  key={i}
                  type="button"
                  onClick={() => handleSend(reply)}
                  className="px-2.5 py-1 text-xs font-medium bg-emerald-50 dark:bg-emerald-950/60 text-emerald-700 dark:text-emerald-400 hover:bg-emerald-100 dark:hover:bg-emerald-900/40 rounded-full border border-emerald-200/80 dark:border-emerald-800 whitespace-nowrap transition-colors cursor-pointer shadow-none"
                >
                  {reply}
                </button>
              ))}
            </div>

            {/* Input Bar */}
            <div className="p-4 bg-white dark:bg-[#151515] border-t border-slate-200 dark:border-[#2A2A2A] shrink-0 shadow-none">
              <form
                onSubmit={(e) => {
                  e.preventDefault();
                  handleSend();
                }}
                className="flex items-center gap-2"
              >
                <button
                  type="button"
                  onClick={() => alert("ระบบรองรับอัปโหลดภาพหลักฐานการเกษตรผ่าน Supabase Storage")}
                  className="p-2.5 text-slate-500 hover:text-emerald-600 hover:bg-slate-100 dark:hover:bg-[#202020] rounded-xl transition-colors shrink-0 cursor-pointer shadow-none"
                  title="แนบรูปภาพหรือเอกสาร"
                >
                  <Paperclip className="w-5 h-5" />
                </button>

                <input
                  type="text"
                  placeholder="พิมพ์ข้อความตอบกลับร้านค้า หรือเลือกคำตอบด่วนด้านบน..."
                  value={inputMessage}
                  onChange={(e) => setInputMessage(e.target.value)}
                  className="flex-1 px-4 py-2.5 text-sm bg-slate-50 dark:bg-[#202020] border border-slate-200 dark:border-[#2A2A2A] rounded-xl focus:outline-none focus:border-slate-400 dark:focus:border-slate-500 text-slate-900 dark:text-white placeholder:text-slate-400 dark:placeholder:text-slate-500 transition-all shadow-none"
                />

                <button
                  type="submit"
                  disabled={!inputMessage.trim() || sending}
                  className="px-4 py-2.5 bg-[#00875a] hover:bg-emerald-700 text-white rounded-xl font-medium text-sm flex items-center gap-1.5 transition-colors disabled:opacity-50 disabled:cursor-not-allowed shadow-none shrink-0 cursor-pointer"
                >
                  <Send className="w-4 h-4" />
                  <span>ส่ง</span>
                </button>
              </form>
            </div>
          </>
        ) : (
          <div className="flex-1 flex items-center justify-center text-slate-400 dark:text-slate-500 text-sm">
            เลือกร้านค้าทางด้านซ้ายเพื่อเปิดบทสนทนา
          </div>
        )}
      </div>
    </div>
  );
}

