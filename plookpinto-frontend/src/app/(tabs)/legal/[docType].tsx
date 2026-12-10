import { Ionicons } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter, type Href } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { MarkdownView } from '../../../components/MarkdownView';
import { getLegalDocument, type LegalDocType, type LegalDocument, LEGAL_DOC_LABEL } from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { formatDate } from '../../../lib/format';
import { firstParam } from '../../../lib/validate';

import { colors } from '../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../components/ui';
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
    <View className="flex-1 bg-page">
      <ScreenHeader title={headerTitle} onBackPress={goBack} />

      {loading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="large" color={colors.brand} />
        </View>
      ) : errorMessage || !doc ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="warning-outline" size={28} color={colors.sale} />
          <Text className="text-body font-kanit-medium text-ink-2 mt-4 text-center">
            {errorMessage ?? 'ไม่พบเอกสารที่ต้องการ'}
          </Text>
          {docType && (
            <TouchableOpacity onPress={load} className="bg-brand rounded-card px-6 py-3 mt-5 active:bg-brand">
              <Text className="text-body font-kanit-medium text-white">ลองใหม่</Text>
            </TouchableOpacity>
          )}
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, padding: 16, paddingBottom: 40 }}>
          <View className="bg-white rounded-card border border-line p-4">
            <Text className="text-title font-kanit-medium text-ink" selectable>
              {doc.title}
            </Text>
            <Text className="text-caption font-kanit text-ink-3 mt-1">
              เวอร์ชัน {doc.version} · เผยแพร่ {formatDate(doc.published_at)}
            </Text>
            <View className="h-px bg-page my-3" />
            <MarkdownView source={doc.content_md} />
          </View>
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
