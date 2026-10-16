import { FontAwesome } from '@expo/vector-icons';
import { useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  ScrollView,
  Text,
  TextInput,
  TouchableOpacity,
  View,
} from 'react-native';
import { ApiError } from '../../../lib/api/core';
import {
  cancelAccountDeletionRequest,
  getMyDeletionRequest,
  requestAccountDeletion,
  type DeletionRequest,
} from '../../../lib/api/deletion';
import {
  getCurrentLegalDocuments,
  getMyConsents,
  LEGAL_DOC_LABEL,
  type LegalDocument,
  type MyConsents,
} from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { formatThaiDateShort } from '../../../lib/format';

const REASON_MAX = 500;

interface PrivacyData {
  docs: LegalDocument[];
  consents: MyConsents;
  request: DeletionRequest | null;
}

export default function PrivacyScreen() {
  const router = useRouter();
  const [data, setData] = useState<PrivacyData | null>(null);
  const [loading, setLoading] = useState(true);
  const [loadError, setLoadError] = useState<string | null>(null);

  const [showReasonForm, setShowReasonForm] = useState(false);
  const [reason, setReason] = useState('');
  const [submitting, setSubmitting] = useState(false);
  const [blockedDetail, setBlockedDetail] = useState<string | null>(null);

  const load = useCallback(async () => {
    setLoading(true);
    setLoadError(null);
    try {
      const [docs, consents, request] = await Promise.all([
        getCurrentLegalDocuments({ p_doc_types: ['terms', 'privacy'] }),
        getMyConsents(),
        getMyDeletionRequest(),
      ]);
      setData({ docs, consents, request });
    } catch (err) {
      setLoadError(toThaiMessage(err));
    } finally {
      setLoading(false);
    }
  }, []);

  useEffect(() => {
    load();
  }, [load]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/account/settings' as Href);
  };

  const request = data?.request ?? null;
  const canRequest = !request || request.status === 'rejected' || request.status === 'cancelled';

  const doSubmitDeletion = async () => {
    if (submitting) return;
    setSubmitting(true);
    setBlockedDetail(null);
    try {
      const trimmed = reason.trim();
      const result = await requestAccountDeletion({ p_reason: trimmed ? trimmed : null });
      setShowReasonForm(false);
      setReason('');
      const notes = result.warnings?.length ? `\n\n${result.warnings.join('\n')}` : '';
      Alert.alert('ส่งคำขอแล้ว', `ทีมงานจะตรวจสอบคำขอของคุณก่อนดำเนินการลบข้อมูล${notes}`);
      await load();
    } catch (err) {
      if (err instanceof ApiError && err.code === 'DELETION_BLOCKED') {
        setBlockedDetail(err.details ?? toThaiMessage(err));
      } else if (err instanceof ApiError && err.code === 'DELETION_PENDING') {
        setShowReasonForm(false);
        await load();
      } else {
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleStartDeletion = () => {
    Alert.alert(
      'ขอลบบัญชี',
      'ข้อมูลส่วนบุคคลของคุณจะถูกลบหรือทำให้ไม่สามารถระบุตัวตนได้หลังผู้ดูแลระบบอนุมัติคำขอ ประวัติคำสั่งซื้อและการเงินที่กฎหมายกำหนดจะถูกเก็บโดยไม่ระบุตัวตน\n\nคุณต้องการขอลบบัญชีใช่หรือไม่?',
      [
        { text: 'ยกเลิก', style: 'cancel' },
        {
          text: 'ดำเนินการต่อ',
          style: 'destructive',
          onPress: () => {
            setBlockedDetail(null);
            setShowReasonForm(true);
          },
        },
      ]
    );
  };

  const handleCancelRequest = () => {
    Alert.alert('ยกเลิกคำขอลบบัญชี', 'ต้องการยกเลิกคำขอลบบัญชีที่รอตรวจสอบอยู่หรือไม่?', [
      { text: 'ไม่ยกเลิก', style: 'cancel' },
      {
        text: 'ยกเลิกคำขอ',
        onPress: async () => {
          try {
            await cancelAccountDeletionRequest();
            await load();
          } catch (err) {
            Alert.alert('ผิดพลาด', toThaiMessage(err));
          }
        },
      },
    ]);
  };

  const renderDeletionStatus = (req: DeletionRequest) => {
    if (req.status === 'pending') {
      return (
        <View className="bg-amber-50 border border-amber-200 rounded-xl p-3 mb-3">
          <View className="flex-row items-center">
            <FontAwesome name="clock-o" size={16} color="#d97706" />
            <Text className="text-xs font-ibm-bold text-amber-700 ml-2">รอตรวจสอบ</Text>
          </View>
          <Text className="text-[11px] font-ibm text-amber-700 mt-1">
            ส่งคำขอเมื่อ {formatThaiDateShort(req.requested_at)}
          </Text>
          <TouchableOpacity onPress={handleCancelRequest} className="self-start mt-3 bg-white border border-amber-300 rounded-lg px-4 py-2">
            <Text className="text-xs font-ibm-bold text-amber-700">ยกเลิกคำขอ</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (req.status === 'approved') {
      return (
        <View className="bg-slate-100 border border-slate-200 rounded-xl p-3 mb-3">
          <View className="flex-row items-center">
            <FontAwesome name="check-circle" size={16} color="#5b8c4d" />
            <Text className="text-xs font-ibm-bold text-slate-700 ml-2">อนุมัติแล้ว</Text>
          </View>
          <Text className="text-[11px] font-ibm text-slate-500 mt-1">
            ดำเนินการลบข้อมูลส่วนบุคคลแล้ว{req.decided_at ? ` เมื่อ ${formatThaiDateShort(req.decided_at)}` : ''}
          </Text>
        </View>
      );
    }
    if (req.status === 'rejected') {
      return (
        <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3">
          <View className="flex-row items-center">
            <FontAwesome name="times-circle" size={16} color="#dc2626" />
            <Text className="text-xs font-ibm-bold text-red-700 ml-2">ไม่อนุมัติคำขอ</Text>
          </View>
          {req.admin_note ? (
            <Text className="text-[11px] font-ibm text-red-600 mt-1">เหตุผล: {req.admin_note}</Text>
          ) : null}
        </View>
      );
    }
    return null;
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={goBack} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">ความเป็นส่วนตัว</Text>
        </View>
        <View className="w-10" />
      </View>

      {loading && !data ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : loadError && !data ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="text-sm font-ibm-bold text-slate-700 mt-4 text-center">{loadError}</Text>
          <TouchableOpacity onPress={load} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5 active:bg-[#587d3c]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : data ? (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {/* Current documents */}
          <View className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
            <Text className="text-sm font-ibm-bold text-slate-800 px-4 pt-4 pb-2">เอกสารที่ใช้บังคับ</Text>
            {data.docs.map((doc, index) => (
              <TouchableOpacity
                key={doc.doc_type}
                onPress={() => router.push(`/legal/${doc.doc_type}` as Href)}
                className={`flex-row items-center justify-between px-4 py-3.5 active:bg-slate-50 ${
                  index !== data.docs.length - 1 ? 'border-t border-slate-100' : 'border-t border-slate-100'
                }`}
              >
                <View className="flex-1 pr-3">
                  <Text className="text-xs font-ibm-bold text-slate-800">{LEGAL_DOC_LABEL[doc.doc_type]}</Text>
                  <Text className="text-[11px] font-ibm text-slate-500 mt-0.5">
                    เวอร์ชัน {doc.version} · เผยแพร่ {formatThaiDateShort(doc.published_at)}
                  </Text>
                </View>
                <FontAwesome name="chevron-right" size={12} color="#b1c2a3" />
              </TouchableOpacity>
            ))}
          </View>

          {/* Acceptance history */}
          <View className="bg-white rounded-xl border border-slate-200 mb-4 overflow-hidden">
            <Text className="text-sm font-ibm-bold text-slate-800 px-4 pt-4 pb-2">ประวัติการยอมรับ</Text>
            {data.consents.pending.map((item) => (
              <View key={`pending-${item.doc_type}-${item.version}`} className="px-4 py-3 border-t border-slate-100">
                <Text className="text-xs font-ibm-bold text-amber-700">รอการยอมรับ: {item.title}</Text>
                <Text className="text-[11px] font-ibm text-slate-500 mt-0.5">
                  {LEGAL_DOC_LABEL[item.doc_type]} · เวอร์ชัน {item.version}
                </Text>
              </View>
            ))}
            {data.consents.accepted.length === 0 ? (
              <View className="px-4 py-4 border-t border-slate-100">
                <Text className="text-xs font-ibm text-slate-500">ยังไม่มีประวัติการยอมรับ</Text>
              </View>
            ) : (
              data.consents.accepted.map((row) => (
                <View
                  key={`${row.doc_type}-${row.version}-${row.accepted_at}`}
                  className="flex-row items-center justify-between px-4 py-3 border-t border-slate-100"
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-xs font-ibm-bold text-slate-800">{row.title}</Text>
                    <Text className="text-[11px] font-ibm text-slate-500 mt-0.5">
                      เวอร์ชัน {row.version} · ยอมรับเมื่อ {formatThaiDateShort(row.accepted_at)}
                    </Text>
                  </View>
                  <View className={`rounded-full px-2.5 py-1 ${row.is_current ? 'bg-emerald-50' : 'bg-slate-100'}`}>
                    <Text className={`text-[10px] font-ibm-bold ${row.is_current ? 'text-emerald-700' : 'text-slate-500'}`}>
                      {row.is_current ? 'ฉบับปัจจุบัน' : 'ฉบับเก่า'}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Account deletion */}
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-sm font-ibm-bold text-slate-800">ขอลบบัญชี</Text>
            <Text className="text-[11px] font-ibm text-slate-500 mt-1.5 leading-5">
              ข้อมูลส่วนบุคคลของคุณจะถูกลบหรือทำให้ไม่สามารถระบุตัวตนได้หลังผู้ดูแลระบบอนุมัติ
              ประวัติคำสั่งซื้อและการเงินที่กฎหมายกำหนดจะถูกเก็บไว้โดยไม่ระบุตัวตน
            </Text>

            <View className="mt-4">
              {request && renderDeletionStatus(request)}

              {blockedDetail && (
                <View className="bg-red-50 border border-red-200 rounded-xl p-3 mb-3">
                  <Text className="text-xs font-ibm-bold text-red-700">ยังลบบัญชีไม่ได้</Text>
                  <Text className="text-[11px] font-ibm text-red-600 mt-1">{blockedDetail}</Text>
                </View>
              )}

              {canRequest && !showReasonForm && (
                <TouchableOpacity
                  onPress={handleStartDeletion}
                  className="bg-red-500 rounded-xl py-3 items-center justify-center active:bg-red-600"
                >
                  <Text className="text-sm font-ibm-bold text-white">ขอลบบัญชี</Text>
                </TouchableOpacity>
              )}

              {canRequest && showReasonForm && (
                <View>
                  <Text className="text-xs font-ibm-bold text-slate-600 mb-1.5">เหตุผล (ไม่บังคับ)</Text>
                  <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 py-2.5">
                    <TextInput
                      className="text-slate-800 font-ibm-bold text-sm p-0"
                      placeholder="บอกเหตุผลที่ต้องการลบบัญชี"
                      placeholderTextColor="#a0aec0"
                      value={reason}
                      onChangeText={(t) => setReason(t.slice(0, REASON_MAX))}
                      multiline
                      numberOfLines={4}
                      textAlignVertical="top"
                      editable={!submitting}
                    />
                  </View>
                  <Text className="text-[10px] font-ibm text-slate-400 mt-1 text-right">
                    {reason.length}/{REASON_MAX}
                  </Text>
                  <View className="flex-row mt-3" style={{ gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => setShowReasonForm(false)}
                      disabled={submitting}
                      className="flex-1 border border-slate-300 rounded-xl py-3 items-center justify-center"
                    >
                      <Text className="text-sm font-ibm-bold text-slate-700">ยกเลิก</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={doSubmitDeletion}
                      disabled={submitting}
                      className={`flex-1 rounded-xl py-3 items-center justify-center ${
                        submitting ? 'bg-slate-300' : 'bg-red-500 active:bg-red-600'
                      }`}
                    >
                      {submitting ? (
                        <ActivityIndicator size="small" color="#ffffff" />
                      ) : (
                        <Text className="text-sm font-ibm-bold text-white">ส่งคำขอลบบัญชี</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </View>
        </ScrollView>
      ) : null}
    </View>
  );
}
