import { Ionicons } from '@expo/vector-icons';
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

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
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
        <View className="bg-warn-soft border border-amber-200 rounded-card p-3 mb-3">
          <View className="flex-row items-center">
            <Ionicons name="time-outline" size={16} color={colors.warn} />
            <Text className="text-small font-kanit-medium text-warn ml-2">รอตรวจสอบ</Text>
          </View>
          <Text className="text-caption font-kanit text-warn mt-1">
            ส่งคำขอเมื่อ {formatThaiDateShort(req.requested_at)}
          </Text>
          <TouchableOpacity onPress={handleCancelRequest} className="self-start mt-3 bg-white border border-amber-300 rounded-card px-4 py-2">
            <Text className="text-small font-kanit-medium text-warn">ยกเลิกคำขอ</Text>
          </TouchableOpacity>
        </View>
      );
    }
    if (req.status === 'approved') {
      return (
        <View className="bg-page border border-line rounded-card p-3 mb-3">
          <View className="flex-row items-center">
            <Ionicons name="checkmark-circle" size={16} color={colors.brand} />
            <Text className="text-small font-kanit-medium text-ink-2 ml-2">อนุมัติแล้ว</Text>
          </View>
          <Text className="text-caption font-kanit text-ink-3 mt-1">
            ดำเนินการลบข้อมูลส่วนบุคคลแล้ว{req.decided_at ? ` เมื่อ ${formatThaiDateShort(req.decided_at)}` : ''}
          </Text>
        </View>
      );
    }
    if (req.status === 'rejected') {
      return (
        <View className="bg-sale-soft border border-sale rounded-card p-3 mb-3">
          <View className="flex-row items-center">
            <Ionicons name="close-circle-outline" size={16} color={colors.sale} />
            <Text className="text-small font-kanit-medium text-sale ml-2">ไม่อนุมัติคำขอ</Text>
          </View>
          {req.admin_note ? (
            <Text className="text-caption font-kanit text-sale mt-1">เหตุผล: {req.admin_note}</Text>
          ) : null}
        </View>
      );
    }
    return null;
  };

  return (
    <View className="flex-1 bg-page">
      <ScreenHeader title="ความเป็นส่วนตัว" onBackPress={goBack} />

      {loading && !data ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : loadError && !data ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="warning-outline" size={28} color={colors.sale} />
          <Text className="text-body font-kanit-medium text-ink-2 mt-4 text-center">{loadError}</Text>
          <TouchableOpacity onPress={load} className="bg-brand rounded-card px-6 py-3 mt-5 active:bg-brand">
            <Text className="text-body font-kanit-medium text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : data ? (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {/* Current documents */}
          <View className="bg-white rounded-card border border-line mb-4 overflow-hidden">
            <Text className="text-body font-kanit-medium text-ink px-4 pt-4 pb-2">เอกสารที่ใช้บังคับ</Text>
            {data.docs.map((doc, index) => (
              <TouchableOpacity
                key={doc.doc_type}
                onPress={() => router.push(`/legal/${doc.doc_type}` as Href)}
                className={`flex-row items-center justify-between px-4 py-3.5 active:bg-page ${
                  index !== data.docs.length - 1 ? 'border-t border-line' : 'border-t border-line'
                }`}
              >
                <View className="flex-1 pr-3">
                  <Text className="text-small font-kanit-medium text-ink">{LEGAL_DOC_LABEL[doc.doc_type]}</Text>
                  <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                    เวอร์ชัน {doc.version} · เผยแพร่ {formatThaiDateShort(doc.published_at)}
                  </Text>
                </View>
                <Ionicons name="chevron-forward" size={12} color={colors.ink4} />
              </TouchableOpacity>
            ))}
          </View>

          {/* Acceptance history */}
          <View className="bg-white rounded-card border border-line mb-4 overflow-hidden">
            <Text className="text-body font-kanit-medium text-ink px-4 pt-4 pb-2">ประวัติการยอมรับ</Text>
            {data.consents.pending.map((item) => (
              <View key={`pending-${item.doc_type}-${item.version}`} className="px-4 py-3 border-t border-line">
                <Text className="text-small font-kanit-medium text-warn">รอการยอมรับ: {item.title}</Text>
                <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                  {LEGAL_DOC_LABEL[item.doc_type]} · เวอร์ชัน {item.version}
                </Text>
              </View>
            ))}
            {data.consents.accepted.length === 0 ? (
              <View className="px-4 py-4 border-t border-line">
                <Text className="text-small font-kanit text-ink-3">ยังไม่มีประวัติการยอมรับ</Text>
              </View>
            ) : (
              data.consents.accepted.map((row) => (
                <View
                  key={`${row.doc_type}-${row.version}-${row.accepted_at}`}
                  className="flex-row items-center justify-between px-4 py-3 border-t border-line"
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-small font-kanit-medium text-ink">{row.title}</Text>
                    <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                      เวอร์ชัน {row.version} · ยอมรับเมื่อ {formatThaiDateShort(row.accepted_at)}
                    </Text>
                  </View>
                  <View className={`rounded-full px-2.5 py-1 ${row.is_current ? 'bg-brand-soft' : 'bg-page'}`}>
                    <Text className={`text-caption font-kanit-medium ${row.is_current ? 'text-brand' : 'text-ink-3'}`}>
                      {row.is_current ? 'ฉบับปัจจุบัน' : 'ฉบับเก่า'}
                    </Text>
                  </View>
                </View>
              ))
            )}
          </View>

          {/* Account deletion */}
          <View className="bg-white rounded-card border border-line p-4">
            <Text className="text-body font-kanit-medium text-ink">ขอลบบัญชี</Text>
            <Text className="text-caption font-kanit text-ink-3 mt-1.5 leading-5">
              ข้อมูลส่วนบุคคลของคุณจะถูกลบหรือทำให้ไม่สามารถระบุตัวตนได้หลังผู้ดูแลระบบอนุมัติ
              ประวัติคำสั่งซื้อและการเงินที่กฎหมายกำหนดจะถูกเก็บไว้โดยไม่ระบุตัวตน
            </Text>

            <View className="mt-4">
              {request && renderDeletionStatus(request)}

              {blockedDetail && (
                <View className="bg-sale-soft border border-sale rounded-card p-3 mb-3">
                  <Text className="text-small font-kanit-medium text-sale">ยังลบบัญชีไม่ได้</Text>
                  <Text className="text-caption font-kanit text-sale mt-1">{blockedDetail}</Text>
                </View>
              )}

              {canRequest && !showReasonForm && (
                <TouchableOpacity
                  onPress={handleStartDeletion}
                  className="bg-sale rounded-card py-3 items-center justify-center active:bg-sale"
                >
                  <Text className="text-body font-kanit-medium text-white">ขอลบบัญชี</Text>
                </TouchableOpacity>
              )}

              {canRequest && showReasonForm && (
                <View>
                  <Text className="text-small font-kanit-medium text-ink-2 mb-1.5">เหตุผล (ไม่บังคับ)</Text>
                  <View className="bg-page rounded-card border border-line px-3 py-2.5">
                    <TextInput
                      className="text-ink font-kanit-medium text-body p-0"
                      placeholder="บอกเหตุผลที่ต้องการลบบัญชี"
                      placeholderTextColor={colors.ink4}
                      value={reason}
                      onChangeText={(t) => setReason(t.slice(0, REASON_MAX))}
                      multiline
                      numberOfLines={4}
                      textAlignVertical="top"
                      editable={!submitting}
                    />
                  </View>
                  <Text className="text-caption font-kanit text-ink-3 mt-1 text-right">
                    {reason.length}/{REASON_MAX}
                  </Text>
                  <View className="flex-row mt-3" style={{ gap: 10 }}>
                    <TouchableOpacity
                      onPress={() => setShowReasonForm(false)}
                      disabled={submitting}
                      className="flex-1 border border-line rounded-card py-3 items-center justify-center"
                    >
                      <Text className="text-body font-kanit-medium text-ink-2">ยกเลิก</Text>
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={doSubmitDeletion}
                      disabled={submitting}
                      className={`flex-1 rounded-card py-3 items-center justify-center ${
                        submitting ? 'bg-slate-300' : 'bg-sale active:bg-sale'
                      }`}
                    >
                      {submitting ? (
                        <ActivityIndicator size="small" color={colors.card} />
                      ) : (
                        <Text className="text-body font-kanit-medium text-white">ส่งคำขอลบบัญชี</Text>
                      )}
                    </TouchableOpacity>
                  </View>
                </View>
              )}
            </View>
          </View>
          <DoodleFill />
        </ScrollView>
      ) : null}
    </View>
  );
}
