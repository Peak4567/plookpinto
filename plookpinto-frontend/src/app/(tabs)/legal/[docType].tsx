import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { MarkdownView } from '../../../components/MarkdownView';
import { getLegalDocument, type LegalDocType, type LegalDocument } from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { formatThaiDateShort, LEGAL_DOC_LABEL } from '../../../lib/labels';
import { firstParam } from '../../../lib/validate';

const DOC_TYPES: LegalDocType[] = ['terms', 'privacy', 'seller_mou'];

function isLegalDocType(value: string): value is LegalDocType {
  return (DOC_TYPES as string[]).includes(value);
}

/** `?version=N` (optional). Anything that is not a positive integer means "current version". */
function parseVersion(raw: string): number | null {
  if (!/^\d+$/.test(raw)) return null;
  const n = Number(raw);
  return Number.isSafeInteger(n) && n > 0 ? n : null;
}

/**
 * Public viewer for terms / privacy / seller MOU (DESIGN-V3 E.4). Works signed-out: the RPC
 * `get_legal_document` is anon-callable and any published version can be read.
 */
export default function LegalDocumentScreen() {
  const router = useRouter();
  const params = useLocalSearchParams<{ docType: string | string[]; version?: string | string[] }>();
  const rawDocType = firstParam(params.docType);
  const docType: LegalDocType | null = isLegalDocType(rawDocType) ? rawDocType : null;
  const version = parseVersion(firstParam(params.version));

  const [doc, setDoc] = useState<LegalDocument | null>(null);
  const [loading, setLoading] = useState(true);
  const [errorMessage, setErrorMessage] = useState<string | null>(null);

  const load = useCallback(async () => {
    if (!docType) {
      setLoading(false);
      setErrorMessage('ไม่พบเอกสารที่ต้องการ');
      return;
    }
    setLoading(true);
    setErrorMessage(null);
    try {
      const row = await getLegalDocument({ p_doc_type: docType, p_version: version });
      setDoc(row);
    } catch (err) {
      setDoc(null);
      setErrorMessage(toThaiMessage(err));
    } finally {
      setLoading(false);
    }
  }, [docType, version]);

  useEffect(() => {
    load();
  }, [load]);

  const goBack = () => {
    if (router.canGoBack()) router.back();
    else router.replace('/home' as Href);
  };

  const headerTitle = docType ? LEGAL_DOC_LABEL[docType] : 'เอกสาร';

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={goBack} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800" numberOfLines={1}>
            {headerTitle}
          </Text>
        </View>
        <View className="w-10" />
      </View>

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color="#5b8c4d" />
        </View>
      ) : errorMessage || !doc ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="exclamation-triangle" size={28} color="#ef4444" />
          <Text className="text-sm font-ibm-bold text-slate-700 mt-4 text-center">
            {errorMessage ?? 'ไม่พบเอกสารที่ต้องการ'}
          </Text>
          {docType && (
            <TouchableOpacity onPress={load} className="bg-[#6b9649] rounded-xl px-6 py-3 mt-5 active:bg-[#587d3c]">
              <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }}>
          <View className="bg-white rounded-xl border border-slate-200 p-4">
            <Text className="text-base font-ibm-bold text-slate-800" selectable>
              {doc.title}
            </Text>
            <Text className="text-[11px] font-ibm text-slate-500 mt-1">
              เวอร์ชัน {doc.version} · เผยแพร่ {formatThaiDateShort(doc.published_at)}
            </Text>
            <View className="h-px bg-slate-100 my-3" />
            <MarkdownView source={doc.content_md} />
          </View>
        </ScrollView>
      )}
    </View>
  );
}
