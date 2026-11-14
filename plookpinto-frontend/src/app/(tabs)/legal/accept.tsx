import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useRouter, type Href } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { ActivityIndicator, Alert, BackHandler, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { MarkdownView } from '../../../components/MarkdownView';
import { useAuth } from '../../../context/AuthContext';
import { ApiError } from '../../../lib/api/core';
import { acceptLegalDocuments, getLegalDocument, type LegalDocument, LEGAL_DOC_LABEL } from '../../../lib/api/legal';
import { toThaiMessage } from '../../../lib/errors';
import { formatDate } from '../../../lib/format';
import type { PendingConsent } from '../../../types/api';

import { colors } from '../../../theme/tokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
/**
 * Re-accept gate (DESIGN-V3 E.4 / A.2 "Consent"). Reached through `ConsentGate` when the signed-in
 * user has pending legal versions. Android back is disabled; the only ways out are accepting or
 * signing out.
 */
export default function AcceptLegalScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { status, profile, refreshProfile, signOut } = useAuth();

  const pending = useMemo<PendingConsent[]>(() => profile?.pending_consents ?? [], [profile]);

  const [docs, setDocs] = useState<LegalDocument[]>([]);
  const [docsLoading, setDocsLoading] = useState(false);
  const [docsError, setDocsError] = useState<string | null>(null);
  // F4: all documents start collapsed and only the expanded one is rendered (accordion), so long
  // legal texts are not parsed/laid out all at once.
  const [expandedKey, setExpandedKey] = useState<string | null>(null);
  const [ticked, setTicked] = useState(false);
  const [submitting, setSubmitting] = useState(false);

  // Hardware back must not leave the gate without accepting.
  useEffect(() => {
    const subscription = BackHandler.addEventListener('hardwareBackPress', () => true);
    return () => subscription.remove();
  }, []);

  const loadDocs = async (items: PendingConsent[]) => {
    setDocsLoading(true);
    setDocsError(null);
    try {
      const rows = await Promise.all(
        items.map((item) => getLegalDocument({ p_doc_type: item.doc_type, p_version: item.version }))
      );
      setDocs(rows);
    } catch (err) {
      setDocs([]);
      setDocsError(toThaiMessage(err));
    } finally {
      setDocsLoading(false);
    }
  };

  useEffect(() => {
    if (status !== 'signedIn' || pending.length === 0) return;
    loadDocs(pending);
    // `pending` is memoised on `profile`, so this runs once per profile change.
  }, [status, pending]);

  // Nothing left to accept (e.g. accepted in another session): continue into the app.
  useEffect(() => {
    if (status === 'signedIn' && profile && !profile.needs_consent && pending.length === 0) {
      router.replace('/home' as Href);
    }
  }, [status, profile, pending, router]);

  // needs_consent=true but the pending list is empty (stale profile): refresh once, then continue
  // into the app instead of leaving a blank screen.
  const pendingRef = useRef(pending);
  pendingRef.current = pending;
  const emptyPendingRefreshedRef = useRef(false);
  useEffect(() => {
    if (status !== 'signedIn' || !profile || !profile.needs_consent || pending.length > 0) return;
    if (emptyPendingRefreshedRef.current) {
      router.replace('/home' as Href);
      return;
    }
    emptyPendingRefreshedRef.current = true;
    refreshProfile()
      .catch(() => undefined)
      .finally(() => {
        if (pendingRef.current.length === 0) router.replace('/home' as Href);
      });
  }, [status, profile, pending, refreshProfile, router]);

  if (status === 'loading') {
    return (
      <View className="flex-1 items-center justify-center bg-white">
        <ActivityIndicator color={colors.brand} size="large" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href={'/login' as Href} />;
  }

  const allLoaded = !docsLoading && !docsError && docs.length === pending.length && pending.length > 0;

  const handleAccept = async () => {
    if (submitting || !ticked || !allLoaded) return;
    setSubmitting(true);
    try {
      await acceptLegalDocuments({
        p_items: pending.map((item) => ({ doc_type: item.doc_type, version: item.version })),
        p_source: 'reaccept',
      });
      await refreshProfile();
      router.replace('/home' as Href);
    } catch (err) {
      if (err instanceof ApiError && err.code === 'CONSENT_OUTDATED') {
        setTicked(false);
        Alert.alert('เอกสารมีการอัปเดต', toThaiMessage(err));
        await refreshProfile();
      } else {
        Alert.alert('ผิดพลาด', toThaiMessage(err));
      }
    } finally {
      setSubmitting(false);
    }
  };

  const handleSignOut = async () => {
    if (submitting) return;
    await signOut();
    router.replace('/login' as Href);
  };

  const toggleExpanded = (key: string) => setExpandedKey((prev) => (prev === key ? null : key));

  return (
    <View className="flex-1 bg-page">
      <View className="bg-card px-4 pb-4 border-b border-line items-center" style={{ paddingTop: insets.top + 12 }}>
        <Text className="text-title font-kanit-medium text-ink">ยอมรับเอกสารใหม่</Text>
        <Text className="text-caption text-ink-3 mt-1 text-center">
          มีการปรับปรุงเอกสารที่เกี่ยวข้องกับการใช้งาน กรุณาอ่านและยอมรับก่อนใช้งานต่อ
        </Text>
      </View>

      <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
        {docsLoading && (
          <View className="items-center py-10">
            <ActivityIndicator size="small" color={colors.brand} />
          </View>
        )}

        {docsError && !docsLoading && (
          <View className="bg-sale-soft border border-sale rounded-card p-4 mb-4 items-center">
            <Text className="text-small font-kanit-medium text-sale text-center">{docsError}</Text>
            <TouchableOpacity onPress={() => loadDocs(pending)} className="bg-brand rounded-card px-5 py-2.5 mt-3">
              <Text className="text-small font-kanit-medium text-white">ลองใหม่</Text>
            </TouchableOpacity>
          </View>
        )}

        {!docsLoading &&
          !docsError &&
          docs.map((doc) => {
            const key = `${doc.doc_type}:${doc.version}`;
            const isExpanded = expandedKey === key;
            return (
              <View key={key} className="bg-white rounded-card border border-line mb-4 overflow-hidden">
                <TouchableOpacity
                  onPress={() => toggleExpanded(key)}
                  className="flex-row items-center justify-between p-4 active:bg-page"
                  accessibilityRole="button"
                  accessibilityState={{ expanded: isExpanded }}
                >
                  <View className="flex-1 pr-3">
                    <Text className="text-caption font-kanit-medium text-brand">{LEGAL_DOC_LABEL[doc.doc_type]}</Text>
                    <Text className="text-body font-kanit-medium text-ink mt-0.5">{doc.title}</Text>
                    <Text className="text-caption font-kanit text-ink-3 mt-0.5">
                      เวอร์ชัน {doc.version} · เผยแพร่ {formatDate(doc.published_at)}
                    </Text>
                  </View>
                  <FontAwesome name={isExpanded ? 'chevron-up' : 'chevron-down'} size={12} color={colors.ink4} />
                </TouchableOpacity>
                {isExpanded && (
                  <View className="px-4 pb-4 border-t border-line pt-3">
                    <MarkdownView source={doc.content_md} />
                  </View>
                )}
              </View>
            );
          })}

        {allLoaded && (
          <View className="bg-white rounded-card border border-line p-4">
            <TouchableOpacity
              onPress={() => setTicked((v) => !v)}
              disabled={submitting}
              accessibilityRole="checkbox"
              accessibilityState={{ checked: ticked, disabled: submitting }}
              className="flex-row items-start"
            >
              <FontAwesome
                name={ticked ? 'check-square' : 'square-o'}
                size={20}
                color={ticked ? colors.brand : colors.ink4}
                style={{ marginTop: 1 }}
              />
              <Text className="flex-1 text-small font-kanit-medium text-ink-2 ml-2.5 leading-5">
                ฉันได้อ่านและยอมรับเอกสารข้างต้น
              </Text>
            </TouchableOpacity>

            <TouchableOpacity
              onPress={handleAccept}
              disabled={!ticked || submitting}
              className={`rounded-card py-3.5 items-center justify-center mt-4 ${
                !ticked || submitting ? 'bg-slate-300' : 'bg-brand active:bg-brand'
              }`}
            >
              {submitting ? (
                <ActivityIndicator size="small" color={colors.card} />
              ) : (
                <Text className="text-title font-kanit-medium text-white">ยอมรับและดำเนินการต่อ</Text>
              )}
            </TouchableOpacity>
          </View>
        )}

        <TouchableOpacity onPress={handleSignOut} disabled={submitting} className="items-center py-4 mt-2">
          <Text className="text-small font-kanit-medium text-ink-3 underline">ออกจากระบบ</Text>
        </TouchableOpacity>
      </ScrollView>
    </View>
  );
}
