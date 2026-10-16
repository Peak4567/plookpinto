/**
 * Admin announcements (supabase/DESIGN-NOTIFICATIONS.md F). Compose an announcement for an
 * audience (all / buyers / sellers / staff / admins / hand-picked users), optionally with an
 * in-app link and a push, then review history and retract (soft-delete) an announcement.
 */
import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Switch,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import {
  adminDeleteAnnouncement,
  adminListAnnouncements,
  adminSearchUsersForAnnouncement,
  adminSendAnnouncement,
  type AdminAnnouncementItem,
  type AdminUserSearchHit,
  type AnnouncementAudience,
} from '../../../../lib/api/inbox';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { ANNOUNCEMENT_ROUTE_PRESETS } from '../../../../lib/routes';

const TITLE_MAX = 100;
const BODY_MAX = 1000;
const USERS_MAX = 500;
const HISTORY_PAGE = 50;
const SEARCH_MIN = 2;
const DATE_RE = /^\d{4}-\d{2}-\d{2}$/;

const AUDIENCES: { key: AnnouncementAudience; label: string }[] = [
  { key: 'all', label: 'ทุกคน' },
  { key: 'buyers', label: 'ผู้ซื้อ' },
  { key: 'sellers', label: 'ร้านค้า' },
  { key: 'staff', label: 'ทีมงาน' },
  { key: 'admins', label: 'แอดมิน' },
  { key: 'users', label: 'เลือกผู้ใช้' },
];

const AUDIENCE_LABEL: Record<AnnouncementAudience, string> = {
  all: 'ทุกคน',
  buyers: 'ผู้ซื้อ',
  sellers: 'ร้านค้า',
  staff: 'ทีมงาน',
  admins: 'แอดมิน',
  users: 'เลือกผู้ใช้',
};

/** "ไม่มีลิงก์" (null) followed by every whitelisted preset. */
const ROUTE_CHOICES: { label: string; route: string | null }[] = [
  { label: 'ไม่มีลิงก์', route: null },
  ...ANNOUNCEMENT_ROUTE_PRESETS,
];

const LEVEL_LABEL: Record<AdminUserSearchHit['level'], string> = {
  user: 'ผู้ซื้อ',
  staff: 'ทีมงาน',
  admin: 'แอดมิน',
};

/** "YYYY-MM-DD" → ISO at end of that day (local time). Empty → no expiry. */
function parseExpiry(input: string): { ok: true; iso: string | null } | { ok: false; reason: string } {
  const s = input.trim();
  if (s === '') return { ok: true, iso: null };
  if (!DATE_RE.test(s)) return { ok: false, reason: 'รูปแบบวันหมดอายุต้องเป็น YYYY-MM-DD' };
  const [y, m, d] = s.split('-').map(Number);
  const date = new Date(y, m - 1, d, 23, 59, 59, 999);
  if (date.getFullYear() !== y || date.getMonth() !== m - 1 || date.getDate() !== d) {
    return { ok: false, reason: 'วันหมดอายุไม่ถูกต้อง' };
  }
  if (date.getTime() <= Date.now()) return { ok: false, reason: 'วันหมดอายุต้องเป็นวันในอนาคต' };
  return { ok: true, iso: date.toISOString() };
}

function routeLabel(route: string | null): string {
  if (!route) return 'ไม่มีลิงก์';
  return ANNOUNCEMENT_ROUTE_PRESETS.find((p) => p.route === route)?.label ?? route;
}

/** Appends `next` to `prev`, skipping ids already present. */
function mergeById(prev: AdminAnnouncementItem[], next: AdminAnnouncementItem[]): AdminAnnouncementItem[] {
  const seen = new Set(prev.map((i) => i.id));
  return [...prev, ...next.filter((i) => !seen.has(i.id))];
}

export default function AdminNotificationsScreen() {
  const router = useRouter();

  // ─── Compose form ───
  const [audience, setAudience] = useState<AnnouncementAudience>('all');
  const [userQuery, setUserQuery] = useState('');
  const [userHits, setUserHits] = useState<AdminUserSearchHit[]>([]);
  const [searchingUsers, setSearchingUsers] = useState(false);
  const [selectedUsers, setSelectedUsers] = useState<AdminUserSearchHit[]>([]);
  const [title, setTitle] = useState('');
  const [body, setBody] = useState('');
  const [route, setRoute] = useState<string | null>(null);
  const [sendPush, setSendPush] = useState(true);
  const [expiryInput, setExpiryInput] = useState('');
  const [sending, setSending] = useState(false);
  const sendingRef = useRef(false);

  // ─── History ───
  const [history, setHistory] = useState<AdminAnnouncementItem[]>([]);
  const [historyLoading, setHistoryLoading] = useState(true);
  const [historyLoadingMore, setHistoryLoadingMore] = useState(false);
  const [historyHasMore, setHistoryHasMore] = useState(false);
  const [historyError, setHistoryError] = useState<string | null>(null);
  const historyReqRef = useRef(0);
  const [deleteBusyId, setDeleteBusyId] = useState<number | null>(null);
  const deletingRef = useRef(false);

  // Debounced, latest-only user search (only for the 'users' audience).
  useEffect(() => {
    const q = userQuery.trim();
    if (audience !== 'users' || q.length < SEARCH_MIN) {
      setUserHits([]);
      setSearchingUsers(false);
      return;
    }
    let cancelled = false;
    setSearchingUsers(true);
    const timer = setTimeout(() => {
      adminSearchUsersForAnnouncement(q, 20)
        .then((hits) => {
          if (!cancelled) setUserHits(hits);
        })
        .catch(() => {
          if (!cancelled) setUserHits([]);
        })
        .finally(() => {
          if (!cancelled) setSearchingUsers(false);
        });
    }, 300);
    return () => {
      cancelled = true;
      clearTimeout(timer);
    };
  }, [userQuery, audience]);

  const loadHistory = async (offset: number) => {
    const reqId = ++historyReqRef.current;
    const isFirst = offset === 0;
    if (isFirst) {
      setHistoryLoading(true);
      setHistoryError(null);
    } else {
      setHistoryLoadingMore(true);
    }
    try {
      const res = await adminListAnnouncements({ p_limit: HISTORY_PAGE, p_offset: offset });
      if (reqId !== historyReqRef.current) return;
      setHistory((prev) => (isFirst ? res.items : mergeById(prev, res.items)));
      setHistoryHasMore(res.items.length === HISTORY_PAGE);
    } catch (err) {
      if (reqId !== historyReqRef.current) return;
      if (isFirst) setHistoryError(toThaiMessage(err));
    } finally {
      if (reqId === historyReqRef.current) {
        setHistoryLoading(false);
        setHistoryLoadingMore(false);
      }
    }
  };

  useEffect(() => {
    void loadHistory(0);
    return () => {
      historyReqRef.current += 1;
    };
  }, []);

  const addUser = (hit: AdminUserSearchHit) => {
    setSelectedUsers((prev) => {
      if (prev.some((u) => u.id === hit.id)) return prev;
      if (prev.length >= USERS_MAX) {
        Alert.alert('เลือกได้สูงสุด', `เลือกผู้รับได้ไม่เกิน ${USERS_MAX} คนต่อการส่งหนึ่งครั้ง`);
        return prev;
      }
      return [...prev, hit];
    });
  };

  const removeUser = (id: number) => {
    setSelectedUsers((prev) => prev.filter((u) => u.id !== id));
  };

  const resetForm = () => {
    setTitle('');
    setBody('');
    setRoute(null);
    setExpiryInput('');
    setSelectedUsers([]);
    setUserQuery('');
    setUserHits([]);
  };

  const validateAndConfirm = () => {
    if (sendingRef.current) return;
    const titleTrim = title.trim();
    const bodyTrim = body.trim();
    if (titleTrim.length < 1 || titleTrim.length > TITLE_MAX) {
      Alert.alert('ข้อมูลไม่ครบ', `กรุณากรอกหัวข้อ (1–${TITLE_MAX} ตัวอักษร)`);
      return;
    }
    if (bodyTrim.length < 1 || bodyTrim.length > BODY_MAX) {
      Alert.alert('ข้อมูลไม่ครบ', `กรุณากรอกเนื้อหา (1–${BODY_MAX} ตัวอักษร)`);
      return;
    }
    if (audience === 'users' && selectedUsers.length === 0) {
      Alert.alert('ข้อมูลไม่ครบ', 'กรุณาเลือกผู้รับอย่างน้อย 1 คน');
      return;
    }
    const expiry = parseExpiry(expiryInput);
    if (!expiry.ok) {
      Alert.alert('ข้อมูลไม่ถูกต้อง', expiry.reason);
      return;
    }

    const recipients = audience === 'users' ? `${selectedUsers.length} คนที่เลือก` : 'ตามกลุ่มที่เลือก';
    Alert.alert(
      'ยืนยันการส่งประกาศ',
      `กลุ่มผู้รับ: ${AUDIENCE_LABEL[audience]}\nจำนวนผู้รับ: ${recipients}\nลิงก์: ${routeLabel(route)}\nส่ง push: ${
        sendPush ? 'ใช่' : 'ไม่'
      }\n\nประกาศที่ส่งแล้วจะเพิ่มในกล่องข้อความของผู้รับทันที`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'ส่งประกาศ', onPress: () => void doSend(expiry.iso) },
      ]
    );
  };

  const doSend = async (expiresAt: string | null) => {
    if (sendingRef.current) return;
    sendingRef.current = true;
    setSending(true);
    try {
      const res = await adminSendAnnouncement({
        p_audience: audience,
        p_user_ids: audience === 'users' ? selectedUsers.map((u) => u.id) : null,
        p_title: title.trim(),
        p_body: body.trim(),
        p_route: route,
        p_send_push: sendPush,
        p_expires_at: expiresAt,
      });
      const pushLine = sendPush ? `\nส่ง push แล้ว ${res.push_enqueued} รายการ` : '';
      Alert.alert('ส่งประกาศแล้ว', `ผู้รับโดยประมาณ ${res.recipients_estimate} คน${pushLine}`);
      resetForm();
      void loadHistory(0);
    } catch (err) {
      Alert.alert('ส่งประกาศไม่สำเร็จ', toThaiMessage(err));
    } finally {
      sendingRef.current = false;
      setSending(false);
    }
  };

  const confirmDelete = (item: AdminAnnouncementItem) => {
    if (deletingRef.current) return;
    Alert.alert(
      'ลบประกาศ',
      `ต้องการลบประกาศ "${item.title}" ใช่หรือไม่?\nผู้รับจะไม่เห็นประกาศนี้ในกล่องข้อความอีก`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        { text: 'ลบประกาศ', style: 'destructive', onPress: () => void doDelete(item.id) },
      ]
    );
  };

  const doDelete = async (id: number) => {
    if (deletingRef.current) return;
    deletingRef.current = true;
    setDeleteBusyId(id);
    try {
      await adminDeleteAnnouncement(id);
      const deletedAt = new Date().toISOString();
      setHistory((prev) => prev.map((i) => (i.id === id ? { ...i, deleted_at: deletedAt } : i)));
    } catch (err) {
      Alert.alert('ลบไม่สำเร็จ', toThaiMessage(err));
    } finally {
      deletingRef.current = false;
      setDeleteBusyId(null);
    }
  };

  const now = Date.now();
  const titleTrim = title.trim();
  const previewRoute = route ? ANNOUNCEMENT_ROUTE_PRESETS.find((p) => p.route === route) : undefined;
  const pendingUserHits = userHits.filter((h) => !selectedUsers.some((u) => u.id === h.id));

  const renderHistoryItem = (item: AdminAnnouncementItem) => {
    const deleted = item.deleted_at !== null;
    const expired = !deleted && item.expires_at !== null && Date.parse(item.expires_at) <= now;
    const status = deleted
      ? { label: 'ถูกลบแล้ว', bg: 'bg-slate-100', text: 'text-slate-500' }
      : expired
        ? { label: 'หมดอายุ', bg: 'bg-amber-50', text: 'text-amber-700' }
        : { label: 'ใช้งานอยู่', bg: 'bg-emerald-50', text: 'text-emerald-700' };
    const busy = deleteBusyId === item.id;
    return (
      <View key={item.id} className="bg-white rounded-xl p-4 mb-3 border border-slate-200">
        <View className="flex-row items-center justify-between mb-1.5">
          <View className={`rounded-full px-2.5 py-1 ${status.bg}`}>
            <Text className={`font-ibm-bold text-[10px] ${status.text}`}>{status.label}</Text>
          </View>
          <Text className="font-ibm text-[10px] text-slate-400">{formatDateTime(item.created_at)}</Text>
        </View>
        <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={2}>
          {item.title}
        </Text>
        <Text className="font-ibm text-xs text-slate-500 mt-0.5" numberOfLines={2}>
          {item.body}
        </Text>
        <Text className="font-ibm text-[10px] text-slate-400 mt-2">
          กลุ่ม: {AUDIENCE_LABEL[item.audience] ?? item.audience} · ลิงก์: {routeLabel(item.route)}
          {item.created_by_name ? ` · โดย ${item.created_by_name}` : ''}
        </Text>
        <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">
          อ่านแล้ว {item.read_count} / {item.recipients_estimate} ผู้รับ
          {item.expires_at ? ` · หมดอายุ ${formatDateTime(item.expires_at)}` : ''}
        </Text>

        {!deleted ? (
          <TouchableOpacity
            onPress={() => confirmDelete(item)}
            disabled={busy || deleteBusyId !== null}
            accessibilityRole="button"
            style={busy || deleteBusyId !== null ? { opacity: 0.5 } : undefined}
            className="self-start flex-row items-center border border-red-300 rounded-lg px-3 py-1.5 mt-3"
          >
            {busy ? (
              <ActivityIndicator size="small" color="#dc2626" />
            ) : (
              <>
                <FontAwesome name="trash-o" size={11} color="#dc2626" />
                <Text className="font-ibm-bold text-xs text-red-600 ml-1.5">ลบประกาศ</Text>
              </>
            )}
          </TouchableOpacity>
        ) : null}
      </View>
    );
  };

  return (
    <View className="flex-1 bg-[#f1f5f9]">
      {/* Header */}
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center" accessibilityRole="button">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <Text className="font-ibm-bold text-base text-slate-800">ส่งประกาศ</Text>
        <View className="w-14" />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ padding: 16, paddingBottom: 48 }}
        keyboardShouldPersistTaps="handled"
        showsVerticalScrollIndicator={false}
      >
        {/* ─── ฟอร์มส่งประกาศ ─── */}
        <View className="bg-white rounded-2xl p-4 border border-slate-200">
          <Text className="font-ibm-bold text-sm text-slate-800 mb-3">ประกาศใหม่</Text>

          <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">กลุ่มผู้รับ</Text>
          <View className="flex-row flex-wrap" style={{ gap: 8 }}>
            {AUDIENCES.map((a) => {
              const active = audience === a.key;
              return (
                <TouchableOpacity
                  key={a.key}
                  onPress={() => setAudience(a.key)}
                  disabled={sending}
                  accessibilityRole="button"
                  accessibilityState={{ selected: active }}
                  className={`px-3 py-2 rounded-full border ${
                    active ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-300'
                  }`}
                >
                  <Text className={`font-ibm-bold text-xs ${active ? 'text-white' : 'text-slate-600'}`}>{a.label}</Text>
                </TouchableOpacity>
              );
            })}
          </View>

          {audience === 'users' ? (
            <View className="mt-4">
              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">
                ค้นหาผู้ใช้ ({selectedUsers.length}/{USERS_MAX} คนที่เลือก)
              </Text>
              {selectedUsers.length > 0 ? (
                <View className="flex-row flex-wrap mb-2" style={{ gap: 6 }}>
                  {selectedUsers.map((u) => (
                    <TouchableOpacity
                      key={u.id}
                      onPress={() => removeUser(u.id)}
                      disabled={sending}
                      accessibilityRole="button"
                      accessibilityLabel={`นำ ${u.username} ออก`}
                      className="flex-row items-center bg-emerald-50 border border-emerald-200 rounded-full px-3 py-1.5"
                    >
                      <Text className="font-ibm-bold text-xs text-emerald-700">@{u.username}</Text>
                      <FontAwesome name="times" size={10} color="#047857" style={{ marginLeft: 6 }} />
                    </TouchableOpacity>
                  ))}
                </View>
              ) : null}
              <TextInput
                value={userQuery}
                onChangeText={setUserQuery}
                placeholder="พิมพ์ชื่อหรือชื่อผู้ใช้อย่างน้อย 2 ตัวอักษร"
                placeholderTextColor="#94a3b8"
                accessibilityLabel="ค้นหาผู้ใช้"
                editable={!sending}
                autoCapitalize="none"
                className="font-ibm text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
              />
              {searchingUsers ? (
                <View className="py-2 items-center">
                  <ActivityIndicator size="small" color="#5b8c4d" />
                </View>
              ) : null}
              {!searchingUsers && userQuery.trim().length >= SEARCH_MIN && pendingUserHits.length === 0 ? (
                <Text className="font-ibm text-xs text-slate-400 mt-2">ไม่พบผู้ใช้ที่ตรงกับคำค้น</Text>
              ) : null}
              {pendingUserHits.map((h) => (
                <TouchableOpacity
                  key={h.id}
                  onPress={() => addUser(h)}
                  disabled={sending}
                  accessibilityRole="button"
                  accessibilityLabel={`เพิ่ม ${h.username}`}
                  className="flex-row items-center justify-between py-2.5 border-b border-slate-100"
                >
                  <View className="flex-1 pr-2">
                    <Text className="font-ibm-bold text-sm text-slate-800" numberOfLines={1}>
                      {h.display_name ?? h.username}
                    </Text>
                    <Text className="font-ibm text-[10px] text-slate-400" numberOfLines={1}>
                      @{h.username} · {LEVEL_LABEL[h.level] ?? h.level}
                    </Text>
                  </View>
                  <FontAwesome name="plus-circle" size={18} color="#5b8c4d" />
                </TouchableOpacity>
              ))}
            </View>
          ) : null}

          {/* หัวข้อ */}
          <View className="mt-4">
            <View className="flex-row items-center justify-between mb-1.5">
              <Text className="font-ibm-bold text-xs text-slate-600">หัวข้อ</Text>
              <Text className="font-ibm text-[10px] text-slate-400">
                {title.length}/{TITLE_MAX}
              </Text>
            </View>
            <TextInput
              value={title}
              onChangeText={setTitle}
              maxLength={TITLE_MAX}
              editable={!sending}
              placeholder="เช่น ปิดรับสินค้าวันหยุดชดเชย"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="หัวข้อประกาศ"
              className="font-ibm text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
            />
          </View>

          {/* เนื้อหา */}
          <View className="mt-4">
            <View className="flex-row items-center justify-between mb-1.5">
              <Text className="font-ibm-bold text-xs text-slate-600">เนื้อหา</Text>
              <Text className="font-ibm text-[10px] text-slate-400">
                {body.length}/{BODY_MAX}
              </Text>
            </View>
            <TextInput
              value={body}
              onChangeText={setBody}
              maxLength={BODY_MAX}
              multiline
              editable={!sending}
              placeholder="รายละเอียดของประกาศ"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="เนื้อหาประกาศ"
              className="font-ibm text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
              style={{ minHeight: 100, textAlignVertical: 'top' }}
            />
          </View>

          {/* ลิงก์ */}
          <View className="mt-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ลิงก์เมื่อกดแจ้งเตือน (ไม่บังคับ)</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ gap: 8 }}>
              {ROUTE_CHOICES.map((p) => {
                const active = route === p.route;
                return (
                  <TouchableOpacity
                    key={p.route ?? 'none'}
                    onPress={() => setRoute(p.route)}
                    disabled={sending}
                    accessibilityRole="button"
                    accessibilityState={{ selected: active }}
                    className={`px-3 py-2 rounded-full border ${
                      active ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-300'
                    }`}
                  >
                    <Text className={`font-ibm-bold text-xs ${active ? 'text-white' : 'text-slate-600'}`}>{p.label}</Text>
                  </TouchableOpacity>
                );
              })}
            </ScrollView>
          </View>

          {/* push */}
          <View className="flex-row items-center justify-between mt-4">
            <View className="flex-1 pr-3">
              <Text className="font-ibm-bold text-xs text-slate-700">ส่งแจ้งเตือนเด้ง (push) ด้วย</Text>
              <Text className="font-ibm text-[10px] text-slate-400 mt-0.5">
                ผู้ใช้ที่เปิดการแจ้งเตือนบนมือถือจะได้รับทันที
              </Text>
            </View>
            <Switch
              value={sendPush}
              onValueChange={setSendPush}
              disabled={sending}
              accessibilityLabel="ส่งแจ้งเตือนเด้งด้วย"
              trackColor={{ false: '#cbd5e1', true: '#86b87a' }}
              thumbColor={sendPush ? '#5b8c4d' : '#f8fafc'}
            />
          </View>

          {/* วันหมดอายุ */}
          <View className="mt-4">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">วันหมดอายุ (YYYY-MM-DD, เว้นว่างได้)</Text>
            <TextInput
              value={expiryInput}
              onChangeText={setExpiryInput}
              editable={!sending}
              placeholder="ไม่หมดอายุ"
              placeholderTextColor="#94a3b8"
              accessibilityLabel="วันหมดอายุประกาศ"
              autoCapitalize="none"
              className="font-ibm text-sm text-slate-800 bg-slate-50 border border-slate-200 rounded-xl px-3 py-2.5"
            />
          </View>

          {/* ตัวอย่าง */}
          <View className="mt-5">
            <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ตัวอย่างที่ผู้ใช้จะเห็น</Text>
            <View className="flex-row bg-[#f8f9fa] rounded-xl p-3 border border-slate-200">
              <View style={{ backgroundColor: '#0ea5e915' }} className="w-11 h-11 rounded-xl items-center justify-center mt-0.5">
                <FontAwesome name="bullhorn" size={18} color="#0ea5e9" />
              </View>
              <View className="flex-1 ml-3">
                <Text className="text-[10px] font-ibm-bold uppercase tracking-wider text-sky-500 mb-1">ประกาศ</Text>
                <Text className="text-sm font-ibm-bold text-slate-800" numberOfLines={2}>
                  {titleTrim || 'หัวข้อประกาศ'}
                </Text>
                <Text className="text-xs text-slate-500 font-ibm leading-4 mt-0.5" numberOfLines={2}>
                  {body.trim() || 'เนื้อหาประกาศจะแสดงที่นี่'}
                </Text>
                {previewRoute ? (
                  <Text className="text-[10px] font-ibm-bold text-[#5b8c4d] mt-1.5">ไปที่: {previewRoute.label}</Text>
                ) : null}
              </View>
            </View>
          </View>

          <TouchableOpacity
            onPress={validateAndConfirm}
            disabled={sending}
            accessibilityRole="button"
            accessibilityState={{ disabled: sending }}
            style={sending ? { opacity: 0.6 } : undefined}
            className="mt-5 py-3.5 rounded-xl bg-[#5b8c4d] items-center"
          >
            {sending ? (
              <ActivityIndicator size="small" color="#fff" />
            ) : (
              <Text className="font-ibm-bold text-sm text-white">ส่งประกาศ</Text>
            )}
          </TouchableOpacity>
        </View>

        {/* ─── ประวัติการส่ง ─── */}
        <Text className="font-ibm-bold text-sm text-slate-800 mt-6 mb-3">ประวัติประกาศ</Text>

        {historyLoading && history.length === 0 ? (
          <View className="py-10 items-center">
            <ActivityIndicator size="small" color="#5b8c4d" />
          </View>
        ) : historyError && history.length === 0 ? (
          <View className="py-10 items-center">
            <Text className="font-ibm text-sm text-slate-600 text-center">{historyError}</Text>
            <TouchableOpacity
              onPress={() => void loadHistory(0)}
              accessibilityRole="button"
              className="mt-3 px-5 py-2.5 rounded-xl bg-[#5b8c4d]"
            >
              <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
            </TouchableOpacity>
          </View>
        ) : history.length === 0 ? (
          <View className="py-10 items-center">
            <Text className="font-ibm text-sm text-slate-400">ยังไม่มีประกาศ</Text>
          </View>
        ) : (
          <>
            {history.map(renderHistoryItem)}
            {historyHasMore ? (
              <TouchableOpacity
                onPress={() => void loadHistory(history.length)}
                disabled={historyLoadingMore}
                accessibilityRole="button"
                className="self-center py-3 px-5"
              >
                {historyLoadingMore ? (
                  <ActivityIndicator size="small" color="#5b8c4d" />
                ) : (
                  <Text className="font-ibm-bold text-xs text-[#5b8c4d]">โหลดเพิ่มเติม</Text>
                )}
              </TouchableOpacity>
            ) : null}
          </>
        )}
      </ScrollView>
    </View>
  );
}
