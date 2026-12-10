import { Ionicons } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import { extractTrackingNumber } from '../../../../lib/shipping';
import { supabase } from '../../../../lib/supabase';

import { colors } from '../../../../theme/tokens';
import { useSafeAreaInsets } from 'react-native-safe-area-context';
async function readFunctionError(error: any): Promise<string> {
  try {
    const body = await error?.context?.json();
    if (body?.error) return body.error;
  } catch {}
  return error?.message || 'ตรวจสอบเลขพัสดุไม่สำเร็จ';
}

export default function ScanTrackingScreen() {
  const router = useRouter();
  const insets = useSafeAreaInsets();
  const { orderId, orderNo, deliveryMethod } = useLocalSearchParams<{ orderId: string; orderNo: string; deliveryMethod?: string }>();
  const [permission, requestPermission] = useCameraPermissions();
  const [isVerifying, setIsVerifying] = useState(false);
  // onBarcodeScanned ยิงต่อเนื่องหลายเฟรม ใช้ ref ล็อกไม่ให้ประมวลผลซ้ำระหว่างรอผู้ใช้/รอ API
  const scanLock = useRef(false);

  const resumeScanning = () => {
    scanLock.current = false;
  };

  const verify = async (trackingNumber: string) => {
    setIsVerifying(true);
    try {
      // The seller is taken from the JWT server-side; the body carries only the order and tracking number.
      const { data, error } = await supabase.functions.invoke('verify-shipment', {
        body: { order_id: Number(orderId), tracking_number: trackingNumber },
      });
      if (error) throw new Error(await readFunctionError(error));
      if (!data?.success) throw new Error(data?.error || 'ตรวจสอบเลขพัสดุไม่สำเร็จ');

      const latest = data.latest_event;
      const newStatus = data.order?.status;
      const isToSchool = newStatus ? newStatus === 'to_school' : deliveryMethod === 'school';
      const statusText = isToSchool
        ? 'กำลังนำส่งไปที่โรงเรียน — เงินจะโอนเข้าบัญชีธนาคารเมื่อเจ้าหน้าที่โรงเรียนตรวจรับสินค้าแล้ว'
        : 'กำลังขนส่ง รอรับสินค้า — เงินจะโอนเข้าบัญชีของคุณเมื่อผู้ซื้อยืนยันรับสินค้า หรือถึงวันปิดยอด';
      Alert.alert(
        'ส่งมอบสำเร็จ',
        `คำสั่งซื้อ ${orderNo}\nเลขพัสดุ ${trackingNumber}\nสถานะ: ${statusText}` +
          (latest ? `\n\nล่าสุดจากไปรษณีย์ไทย: ${latest.status_description} (${latest.location})` : ''),
        [{ text: 'ตกลง', onPress: () => router.back() }]
      );
    } catch (error) {
      Alert.alert('ตรวจสอบไม่ผ่าน', error instanceof Error ? error.message : 'เกิดข้อผิดพลาด', [
        { text: 'สแกนใหม่', onPress: resumeScanning },
      ]);
    } finally {
      setIsVerifying(false);
    }
  };

  const handleScanned = ({ data }: BarcodeScanningResult) => {
    if (scanLock.current) return;
    scanLock.current = true;

    const trackingNumber = extractTrackingNumber(data);
    if (!trackingNumber) {
      Alert.alert('ไม่พบเลขพัสดุ', 'QR นี้ไม่มีเลขพัสดุไปรษณีย์ไทย (เช่น EF123456789TH)', [
        { text: 'สแกนใหม่', onPress: resumeScanning },
      ]);
      return;
    }

    Alert.alert('ยืนยันเลขพัสดุ', `เลขพัสดุ ${trackingNumber}\nตรวจสอบกับไปรษณีย์ไทยและยืนยันการส่งมอบ?`, [
      { text: 'สแกนใหม่', style: 'cancel', onPress: resumeScanning },
      { text: 'ยืนยัน', onPress: () => verify(trackingNumber) },
    ]);
  };

  return (
    <View className="flex-1 bg-black">
      <View className="px-4 pb-4 flex-row items-center bg-black" style={{ paddingTop: insets.top + 12 }}>
        <TouchableOpacity onPress={() => router.back()} className="pr-3" accessibilityRole="button" accessibilityLabel="ย้อนกลับ" hitSlop={8}>
          <Ionicons name="chevron-back" size={22} color={colors.card} />
        </TouchableOpacity>
        <View>
          <Text className="text-title font-kanit-medium text-white">สแกนเลขพัสดุ</Text>
          <Text className="text-caption font-kanit text-line">คำสั่งซื้อ {orderNo}</Text>
        </View>
      </View>

      {!permission ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color={colors.card} />
        </View>
      ) : !permission.granted ? (
        <View className="flex-1 items-center justify-center px-8">
          <Ionicons name="camera-outline" size={40} color={colors.ink4} />
          <Text className="font-kanit-medium text-white text-body mt-4 text-center">
            ต้องอนุญาตให้ใช้กล้องเพื่อสแกน QR เลขพัสดุ
          </Text>
          <TouchableOpacity onPress={requestPermission} className="mt-6 bg-brand px-6 py-3 rounded-card">
            <Text className="font-kanit-medium text-white text-body">อนุญาตใช้กล้อง</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <View className="flex-1">
          <CameraView
            style={{ flex: 1 }}
            facing="back"
            barcodeScannerSettings={{ barcodeTypes: ['qr'] }}
            onBarcodeScanned={isVerifying ? undefined : handleScanned}
          />
          <View pointerEvents="none" style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, alignItems: 'center', justifyContent: 'center' }}>
            <View style={{ width: 240, height: 240, borderWidth: 3, borderColor: colors.card, borderRadius: 20 }} />
            <Text className="font-kanit-medium text-white text-small mt-5 text-center px-8">
              สแกน QR บนใบรับฝาก/ฉลากพัสดุของไปรษณีย์ไทย
            </Text>
          </View>
          {isVerifying && (
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator size="large" color={colors.card} />
              <Text className="font-kanit-medium text-white text-body mt-4">กำลังตรวจสอบกับไปรษณีย์ไทย...</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}
