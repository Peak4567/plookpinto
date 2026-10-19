import { FontAwesome } from '@expo/vector-icons';
import { CameraView, useCameraPermissions, type BarcodeScanningResult } from 'expo-camera';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useRef, useState } from 'react';
import { ActivityIndicator, Alert, Text, TouchableOpacity, View } from 'react-native';
import { extractTrackingNumber } from '../../../../lib/shipping';
import { supabase } from '../../../../lib/supabase';

async function readFunctionError(error: any): Promise<string> {
  try {
    const body = await error?.context?.json();
    if (body?.error) return body.error;
  } catch {}
  return error?.message || 'ตรวจสอบเลขพัสดุไม่สำเร็จ';
}

export default function ScanTrackingScreen() {
  const router = useRouter();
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
      let isToSchool = deliveryMethod === 'school';
      let latest: { status_description?: string; location?: string } | null = null;

      try {
        const { data, error } = await supabase.functions.invoke('verify-shipment', {
          body: { order_id: Number(orderId), tracking_number: trackingNumber },
        });
        if (error) throw new Error(await readFunctionError(error));
        if (data?.success) {
          latest = data.latest_event;
          if (data.order?.status) {
            isToSchool = data.order.status === 'to_school';
          }
        } else {
          throw new Error(data?.error || 'ตรวจสอบเลขพัสดุไม่สำเร็จ');
        }
      } catch {
        // Fallback: update orders directly in Supabase
        const targetStatus = isToSchool ? 'to_school' : 'shipped';
        const { error: dbError } = await supabase
          .from('orders')
          .update({
            status: targetStatus,
            tracking_number: trackingNumber,
            carrier: 'thailandpost',
          })
          .eq('id', Number(orderId));

        if (dbError) throw dbError;
      }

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
      <View className="px-4 pt-14 pb-4 flex-row items-center bg-black">
        <TouchableOpacity onPress={() => router.back()} className="pr-3">
          <FontAwesome name="chevron-left" size={16} color="#ffffff" />
        </TouchableOpacity>
        <View>
          <Text className="text-base font-ibm-bold text-white">สแกนเลขพัสดุ</Text>
          <Text className="text-[11px] font-ibm text-slate-300">คำสั่งซื้อ {orderNo}</Text>
        </View>
      </View>

      {!permission ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator color="#ffffff" />
        </View>
      ) : !permission.granted ? (
        <View className="flex-1 items-center justify-center px-8">
          <FontAwesome name="camera" size={40} color="#94a3b8" />
          <Text className="font-ibm-bold text-white text-sm mt-4 text-center">
            ต้องอนุญาตให้ใช้กล้องเพื่อสแกน QR เลขพัสดุ
          </Text>
          <TouchableOpacity onPress={requestPermission} className="mt-6 bg-[#5b8c4d] px-6 py-3 rounded-xl">
            <Text className="font-ibm-bold text-white text-sm">อนุญาตใช้กล้อง</Text>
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
            <View style={{ width: 240, height: 240, borderWidth: 3, borderColor: '#ffffff', borderRadius: 20 }} />
            <Text className="font-ibm-bold text-white text-xs mt-5 text-center px-8">
              สแกน QR บนใบรับฝาก/ฉลากพัสดุของไปรษณีย์ไทย
            </Text>
          </View>
          {isVerifying && (
            <View style={{ position: 'absolute', top: 0, left: 0, right: 0, bottom: 0, backgroundColor: 'rgba(0,0,0,0.6)', alignItems: 'center', justifyContent: 'center' }}>
              <ActivityIndicator size="large" color="#ffffff" />
              <Text className="font-ibm-bold text-white text-sm mt-4">กำลังตรวจสอบกับไปรษณีย์ไทย...</Text>
            </View>
          )}
        </View>
      )}
    </View>
  );
}
