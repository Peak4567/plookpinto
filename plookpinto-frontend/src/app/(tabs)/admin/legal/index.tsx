import { FontAwesome } from '@expo/vector-icons';
import * as DocumentPicker from 'expo-document-picker';
import * as FileSystem from 'expo-file-system/legacy';
import { useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Modal,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { MarkdownView } from '../../../../components/MarkdownView';
import {
  adminListLegalVersions,
  adminPublishLegalDocument,
  getCurrentLegalDocuments,
  type LegalDocType,
  type LegalVersionRow,
} from '../../../../lib/api/legal';
import { toThaiMessage } from '../../../../lib/errors';
import { formatThaiDateShort, LEGAL_DOC_LABEL } from '../../../../lib/labels';

const DOC_TYPES: LegalDocType[] = ['terms', 'privacy', 'seller_mou'];
const MAX_BYTES = 204800; // 200 KB (DESIGN-V3 A.2)
const MIN_CONTENT_CHARS = 20;
const ALLOWED_EXT = ['.md', '.markdown', '.txt'];
/** Placeholder text shipped by the migration until the admin uploads the real MOU. */
const TEST_PLACEHOLDER = 'ค่าทดสอบ';

interface Draft {
  docType: LegalDocType;
  fileName: string;
  sizeBytes: number;
  text: string;
  title: string;
  lineCount: number;
}

/** Strips a leading BOM and normalises line endings (the server normalises again). */
function normaliseText(raw: string): string {
  return raw.replace(/^﻿/, '').replace(/\r\n?/g, '\n');
}

function firstHeading(text: string): string | null {
  const match = /^#\s+(.+)$/m.exec(text);
  return match ? match[1].trim().slice(0, 200) : null;
}

function fileBaseName(name: string): string {
  return name.replace(/\.(md|markdown|txt)$/i, '').slice(0, 200);
}

export default function AdminLegalScreen() {
  const router = useRouter();

  const [versions, setVersions] = useState<Record<LegalDocType, LegalVersionRow[]>>({
    terms: [],
    privacy: [],
    seller_mou: [],
  });
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);
  const [mouContent, setMouContent] = useState<string | null>(null);

  const [busyType, setBusyType] = useState<LegalDocType | null>(null);
  const [draft, setDraft] = useState<Draft | null>(null);
  const [publishing, setPublishing] = useState(false);

  const [historyType, setHistoryType] = useState<LegalDocType | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [terms, privacy, mou, currentMou] = await Promise.all([
        adminListLegalVersions({ p_doc_type: 'terms' }),
        adminListLegalVersions({ p_doc_type: 'privacy' }),
        adminListLegalVersions({ p_doc_type: 'seller_mou' }),
        getCurrentLegalDocuments({ p_doc_types: ['seller_mou'] }),
      ]);
      setVersions({ terms, privacy, seller_mou: mou });
      setMouContent(currentMou[0]?.content_md ?? null);
    } catch (err) {
      setLoadError(toThaiMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const currentOf = (type: LegalDocType): LegalVersionRow | null =>
    versions[type].find((v) => v.is_current) ?? null;

  // ---- Upload flow: pick -> validate -> read -> preview -> confirm -> publish (DESIGN-V3 E.4) ----
  const pickFile = async (docType: LegalDocType) => {
    if (busyType) return;
    setBusyType(docType);
    try {
      const result = await DocumentPicker.getDocumentAsync({
        type: ['text/markdown', 'text/plain', '*/*'],
        copyToCacheDirectory: true,
        multiple: false,
      });
      if (result.canceled || !result.assets?.[0]) return;

      const asset = result.assets[0];
      const lower = asset.name.toLowerCase();
      if (!ALLOWED_EXT.some((ext) => lower.endsWith(ext))) {
        Alert.alert('ไฟล์ไม่รองรับ', 'รองรับเฉพาะไฟล์ .md');
        return;
      }
      if (typeof asset.size === 'number' && asset.size > MAX_BYTES) {
        Alert.alert('ไฟล์ใหญ่เกินไป', 'ไฟล์ใหญ่เกิน 200 KB');
        return;
      }

      const raw = await FileSystem.readAsStringAsync(asset.uri);
      if (raw.includes('�')) {
        Alert.alert('อ่านไฟล์ไม่สำเร็จ', 'ไฟล์ต้องเป็นข้อความ UTF-8 เท่านั้น');
        return;
      }
      const text = normaliseText(raw);
      if (text.trim().length < MIN_CONTENT_CHARS) {
        Alert.alert('เนื้อหาสั้นเกินไป', `เนื้อหาต้องมีอย่างน้อย ${MIN_CONTENT_CHARS} ตัวอักษร`);
        return;
      }

      setDraft({
        docType,
        fileName: asset.name,
        sizeBytes: typeof asset.size === 'number' ? asset.size : new Blob([text]).size,
        text,
        title: firstHeading(text) ?? fileBaseName(asset.name),
        lineCount: text.split('\n').length,
      });
    } catch (err) {
      Alert.alert('อ่านไฟล์ไม่สำเร็จ', toThaiMessage(err));
    } finally {
      setBusyType(null);
    }
  };

  const confirmPublish = () => {
    if (!draft || publishing) return;
    const title = draft.title.trim();
    if (title.length < 3 || title.length > 200) {
      Alert.alert('แจ้งเตือน', 'ชื่อเอกสารต้องมี 3-200 ตัวอักษร');
      return;
    }
    if (draft.sizeBytes > MAX_BYTES) {
      Alert.alert('ไฟล์ใหญ่เกินไป', 'ไฟล์ใหญ่เกิน 200 KB');
      return;
    }
    const nextVersion = (currentOf(draft.docType)?.version ?? 0) + 1;
    Alert.alert(
      'เผยแพร่เอกสาร',
      `เผยแพร่เป็นเวอร์ชัน ${nextVersion} ใช่หรือไม่ ย้อนกลับไม่ได้`,
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'เผยแพร่',
          style: 'destructive',
          onPress: async () => {
            setPublishing(true);
            try {
              const out = await adminPublishLegalDocument({
                p_doc_type: draft.docType,
                p_title: title,
                p_content_md: draft.text,
              });
              setDraft(null);
              Alert.alert('สำเร็จ', `เผยแพร่ ${LEGAL_DOC_LABEL[draft.docType]} เวอร์ชัน ${out.version} แล้ว`);
              await load();
            } catch (err) {
              Alert.alert('ผิดพลาด', toThaiMessage(err));
            } finally {
              setPublishing(false);
            }
          },
        },
      ]
    );
  };

  const mouIsPlaceholder = mouContent !== null && mouContent.includes(TEST_PLACEHOLDER);

  const renderCard = (type: LegalDocType) => {
    const current = currentOf(type);
    const isBusy = busyType === type;
    return (
      <View key={type} className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
        <View className="p-4">
          <Text className="font-ibm-bold text-base text-slate-800">{LEGAL_DOC_LABEL[type]}</Text>
          {current ? (
            <Text className="font-ibm text-xs text-slate-500 mt-1">
              เวอร์ชันปัจจุบัน {current.version} · เผยแพร่ {formatThaiDateShort(current.published_at)}
            </Text>
          ) : (
            <Text className="font-ibm text-xs text-slate-400 mt-1">ยังไม่มีเอกสาร</Text>
          )}

          {type === 'seller_mou' && mouIsPlaceholder && (
            <View className="bg-amber-50 border border-amber-200 rounded-lg px-3 py-2 mt-3 flex-row items-center">
              <FontAwesome name="exclamation-triangle" size={14} color="#d97706" />
              <Text className="font-ibm-bold text-[11px] text-amber-700 ml-2 flex-1">
                เอกสารปัจจุบันเป็น "{TEST_PLACEHOLDER}" กรุณาอัปโหลดไฟล์ MOU จริง
              </Text>
            </View>
          )}

          {type === 'terms' || type === 'privacy' ? (
            <Text className="font-ibm text-[10px] text-slate-400 mt-2">
              เมื่อเผยแพร่ ผู้ใช้ทุกคนต้องกดยอมรับเอกสารใหม่
            </Text>
          ) : null}
        </View>

        <View className="flex-row border-t border-slate-100">
          <TouchableOpacity
            onPress={() => router.push(`/legal/${type}` as Href)}
            className="flex-1 py-3 items-center border-r border-slate-100 active:bg-slate-50"
          >
            <Text className="font-ibm-bold text-[11px] text-slate-600">ดูฉบับปัจจุบัน</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => setHistoryType(type)}
            className="flex-1 py-3 items-center border-r border-slate-100 active:bg-slate-50"
          >
            <Text className="font-ibm-bold text-[11px] text-slate-600">ประวัติเวอร์ชัน</Text>
          </TouchableOpacity>
          <TouchableOpacity
            onPress={() => pickFile(type)}
            disabled={isBusy || busyType !== null}
            className="flex-1 py-3 items-center active:bg-slate-50"
          >
            {isBusy ? (
              <ActivityIndicator size="small" color="#5b8c4d" />
            ) : (
              <Text className="font-ibm-bold text-[11px] text-[#5b8c4d]">อัปโหลดไฟล์ .md</Text>
            )}
          </TouchableOpacity>
        </View>
      </View>
    );
  };

  const historyRows = historyType ? versions[historyType] : [];

  return (
    <View className="flex-1 bg-[#f8fafc]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-sm text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="flex-row items-center">
          <FontAwesome name="file-text-o" size={16} color="#5b8c4d" />
          <Text className="font-ibm-bold text-lg text-slate-800 ml-2">ข้อกำหนด & นโยบาย</Text>
        </View>
        <View style={{ width: 60 }} />
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : loadError ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="font-ibm-bold text-sm text-slate-700 mt-4 text-center">{loadError}</Text>
          <TouchableOpacity onPress={load} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5">
            <Text className="font-ibm-bold text-sm text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {DOC_TYPES.map(renderCard)}
        </ScrollView>
      )}

      {/* Version history */}
      <Modal visible={historyType !== null} animationType="slide" transparent onRequestClose={() => setHistoryType(null)}>
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-xl px-5 pt-6 pb-10" style={{ maxHeight: '80%' }}>
            <View className="flex-row items-center justify-between mb-3">
              <Text className="font-ibm-bold text-base text-slate-800">
                ประวัติเวอร์ชัน{historyType ? `: ${LEGAL_DOC_LABEL[historyType]}` : ''}
              </Text>
              <TouchableOpacity onPress={() => setHistoryType(null)} className="p-2">
                <FontAwesome name="times" size={18} color="#64748b" />
              </TouchableOpacity>
            </View>
            <ScrollView showsVerticalScrollIndicator={false}>
              {historyRows.length === 0 ? (
                <Text className="font-ibm text-xs text-slate-400 py-6 text-center">ยังไม่มีเวอร์ชัน</Text>
              ) : (
                historyRows.map((row) => (
                  <TouchableOpacity
                    key={row.version}
                    onPress={() => {
                      const type = historyType;
                      setHistoryType(null);
                      if (type) router.push(`/legal/${type}?version=${row.version}` as Href);
                    }}
                    className="flex-row items-center justify-between py-3 border-b border-slate-100 active:bg-slate-50"
                  >
                    <View className="flex-1 pr-3">
                      <Text className="font-ibm-bold text-xs text-slate-800">
                        เวอร์ชัน {row.version} · {row.title}
                      </Text>
                      <Text className="font-ibm text-[10px] text-slate-500 mt-0.5">
                        เผยแพร่ {formatThaiDateShort(row.published_at)}
                        {row.published_by ? ` โดย ${row.published_by.username}` : ''}
                      </Text>
                    </View>
                    {row.is_current ? (
                      <View className="bg-emerald-50 rounded-full px-2 py-0.5">
                        <Text className="font-ibm-bold text-[10px] text-emerald-700">ปัจจุบัน</Text>
                      </View>
                    ) : (
                      <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
                    )}
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>
          </View>
        </View>
      </Modal>

      {/* Preview + confirm publish */}
      <Modal visible={draft !== null} animationType="slide" onRequestClose={() => !publishing && setDraft(null)}>
        {draft && (
          <View className="flex-1 bg-[#f8fafc]">
            <View className="bg-white px-4 pt-14 pb-4 border-b border-slate-100">
              <Text className="font-ibm-bold text-lg text-slate-800">ตรวจสอบก่อนเผยแพร่</Text>
              <Text className="font-ibm text-xs text-slate-500 mt-1">{LEGAL_DOC_LABEL[draft.docType]}</Text>
            </View>

            <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
              <Text className="font-ibm-bold text-xs text-slate-600 mb-1.5">ชื่อเอกสาร</Text>
              <View className="bg-white rounded-xl border border-slate-200 px-3">
                <TextInput
                  className="font-ibm-bold text-sm text-slate-800 h-11"
                  value={draft.title}
                  onChangeText={(t) => setDraft((d) => (d ? { ...d, title: t.slice(0, 200) } : d))}
                  editable={!publishing}
                  maxLength={200}
                />
              </View>

              <View className="bg-white rounded-xl border border-slate-200 p-3 mt-3">
                <Text className="font-ibm text-xs text-slate-600">ไฟล์: {draft.fileName}</Text>
                <Text className="font-ibm text-xs text-slate-600 mt-1">
                  ขนาด {(draft.sizeBytes / 1024).toFixed(1)} KB · {draft.lineCount} บรรทัด
                </Text>
              </View>

              {(draft.docType === 'terms' || draft.docType === 'privacy') && (
                <View className="bg-amber-50 border border-amber-200 rounded-xl p-3 mt-3">
                  <Text className="font-ibm-bold text-xs text-amber-700">
                    เมื่อเผยแพร่ ผู้ใช้ทุกคนต้องกดยอมรับเอกสารใหม่
                  </Text>
                </View>
              )}

              <View className="bg-white rounded-xl border border-slate-200 p-4 mt-3">
                <MarkdownView source={draft.text} />
              </View>

              <View className="flex-row mt-5" style={{ gap: 10 }}>
                <TouchableOpacity
                  onPress={() => setDraft(null)}
                  disabled={publishing}
                  className="flex-1 border border-slate-300 rounded-xl py-3.5 items-center justify-center"
                >
                  <Text className="font-ibm-bold text-sm text-slate-700">เลือกไฟล์ใหม่</Text>
                </TouchableOpacity>
                <TouchableOpacity
                  onPress={confirmPublish}
                  disabled={publishing}
                  className={`flex-1 rounded-xl py-3.5 items-center justify-center ${
                    publishing ? 'bg-slate-300' : 'bg-[#6b9649] active:bg-[#587d3c]'
                  }`}
                >
                  {publishing ? (
                    <ActivityIndicator size="small" color="#ffffff" />
                  ) : (
                    <Text className="font-ibm-bold text-sm text-white">เผยแพร่เวอร์ชันใหม่</Text>
                  )}
                </TouchableOpacity>
              </View>
            </ScrollView>
          </View>
        )}
      </Modal>
    </View>
  );
}
