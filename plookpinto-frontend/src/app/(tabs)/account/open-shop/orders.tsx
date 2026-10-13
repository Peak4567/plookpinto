import { FontAwesome } from '@expo/vector-icons';
import { Redirect, useFocusEffect, useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Text, TextInput, TouchableOpacity, View } from 'react-native';
import { useAuth } from '../../../../context/AuthContext';
import { toThaiMessage } from '../../../../lib/errors';
import { formatDateTime } from '../../../../lib/format';
import { listEnabledCarriers, sellerListOrders, upsertShipment } from '../../../../lib/api/seller';
import { formatThaiDateShort, orderStatusLabel } from '../../../../lib/labels';
import { firstParam } from '../../../../lib/validate';
import type { PublicCarrier, SellerOrderListStatus, SellerOrderRow } from '../../../../types/api';

/** C7: `paid` = shipping orders waiting for dispatch; `pickup_pending` = pickup orders waiting at the school. */
const STATUS_TABS: { key: SellerOrderListStatus | 'all'; label: string }[] = [
  { key: 'all', label: 'ทั้งหมด' },
  { key: 'paid', label: 'รอจัดส่ง' },
  { key: 'pickup_pending', label: 'รอรับที่โรงเรียน' },
  { key: 'shipped', label: 'จัดส่งแล้ว' },
  { key: 'completed', label: 'สำเร็จ' },
  { key: 'refunded', label: 'คืนเงิน' },
  { key: 'cancelled', label: 'ยกเลิก' },
];

export default function SellerOrdersScreen() {
  const router = useRouter();
  const { status } = useAuth();
  const params = useLocalSearchParams<{ status?: string | string[] }>();
  const initialStatus = firstParam(params.status);

  const [activeTab, setActiveTab] = useState<SellerOrderListStatus | 'all'>(
    STATUS_TABS.find((t) => t.key === initialStatus)?.key ?? 'all'
  );
  const [orders, setOrders] = useState<SellerOrderRow[]>([]);
  const [carriers, setCarriers] = useState<PublicCarrier[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [hasError, setHasError] = useState(false);

  const [shipModalOrderId, setShipModalOrderId] = useState<number | null>(null);
  const [carrierCode, setCarrierCode] = useState('');
  const [trackingNo, setTrackingNo] = useState('');
  const [isSavingShipment, setIsSavingShipment] = useState(false);

  const load = useCallback(async () => {
    setIsLoading(true);
    setHasError(false);
    try {
      const [orderRows, carrierRows] = await Promise.all([
        sellerListOrders({ p_status: activeTab === 'all' ? null : activeTab }),
        listEnabledCarriers(),
      ]);
      setOrders(orderRows);
      setCarriers(carrierRows);
    } catch (error) {
      console.error('ดึงข้อมูลคำสั่งซื้อล้มเหลว:', error);
      setHasError(true);
    } finally {
      setIsLoading(false);
    }
  }, [activeTab]);

  useFocusEffect(
    useCallback(() => {
      if (status === 'signedIn') load();
    }, [load, status])
  );

  if (status === 'loading') {
    return (
      <View className="flex-1 bg-[#f8f9fa] items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }
  if (status === 'signedOut') {
    return <Redirect href="/login" />;
  }

  const openShipModal = (orderId: number) => {
    setShipModalOrderId(orderId);
    setCarrierCode(carriers[0]?.code || '');
    setTrackingNo('');
  };

  const closeShipModal = () => {
    if (isSavingShipment) return;
    setShipModalOrderId(null);
  };

  const handleSaveShipment = async () => {
    if (!shipModalOrderId) return;
    if (!carrierCode) {
      Alert.alert('แจ้งเตือน', 'กรุณาเลือกบริษัทขนส่ง');
      return;
    }
    if (!trackingNo.trim() || trackingNo.trim().length < 6) {
      Alert.alert('แจ้งเตือน', 'กรุณากรอกหมายเลขพัสดุให้ถูกต้อง (อย่างน้อย 6 ตัวอักษร)');
      return;
    }
    setIsSavingShipment(true);
    try {
      await upsertShipment({
        p_order_id: shipModalOrderId,
        p_carrier_code: carrierCode,
        p_tracking_no: trackingNo.trim(),
      });
      setShipModalOrderId(null);
      Alert.alert('สำเร็จ', 'บันทึกข้อมูลการจัดส่งเรียบร้อยแล้ว');
      await load();
    } catch (error) {
      Alert.alert('ผิดพลาด', toThaiMessage(error));
    } finally {
      setIsSavingShipment(false);
    }
  };

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">คำสั่งซื้อของร้าน</Text>
        </View>
        <View className="w-10" />
      </View>

      <ScrollView horizontal showsHorizontalScrollIndicator={false} className="bg-white border-b border-slate-100" contentContainerStyle={{ paddingHorizontal: 12, paddingVertical: 10 }}>
        {STATUS_TABS.map((tab) => (
          <TouchableOpacity
            key={tab.key}
            onPress={() => setActiveTab(tab.key)}
            className={`px-3.5 py-1.5 rounded-full border mr-2 ${
              activeTab === tab.key ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'
            }`}
          >
            <Text className={`text-xs font-ibm-bold ${activeTab === tab.key ? 'text-white' : 'text-slate-600'}`}>
              {tab.label}
            </Text>
          </TouchableOpacity>
        ))}
      </ScrollView>

      {isLoading ? (
        <View className="flex-1 items-center justify-center">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : hasError ? (
        <View className="flex-1 items-center justify-center px-8">
          <Text className="text-sm font-ibm-bold text-slate-600 text-center mb-4">ไม่สามารถดึงข้อมูลคำสั่งซื้อได้</Text>
          <TouchableOpacity onPress={load} className="bg-[#5b8c4d] rounded-xl px-6 py-3 active:bg-[#4a733e]">
            <Text className="text-sm font-ibm-bold text-white">ลองใหม่</Text>
          </TouchableOpacity>
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ padding: 16, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {orders.length === 0 ? (
            <View className="bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="inbox" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2">ไม่มีคำสั่งซื้อในหมวดนี้</Text>
            </View>
          ) : (
            orders.map((order) => (
              <View key={order.order_id} className="bg-white rounded-xl border border-slate-200 p-3.5 mb-3">
                <View className="flex-row items-center justify-between mb-2">
                  <Text className="text-xs font-ibm-bold text-slate-800">#{order.order_no}</Text>
                  <View className="bg-[#eef4ea] px-2 py-0.5 rounded-full">
                    <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">
                      {orderStatusLabel(order.status, order.fulfillment_method)}
                    </Text>
                  </View>
                </View>
                <Text className="text-[11px] font-ibm text-slate-500">ผู้ซื้อ: {order.buyer_name}</Text>
                <Text className="text-[11px] font-ibm text-slate-400 mt-0.5" numberOfLines={2}>
                  {order.shipping_address}
                </Text>

                <View className="mt-2 border-t border-slate-100 pt-2">
                  {order.items.map((item) => (
                    <View key={item.order_item_id} className="flex-row justify-between py-0.5">
                      <Text className="text-[11px] font-ibm text-slate-600 flex-1 pr-2" numberOfLines={1}>
                        {item.product_name} x{item.qty}
                      </Text>
                      <Text className="text-[11px] font-ibm-bold text-slate-700">฿{item.subtotal.toLocaleString()}</Text>
                    </View>
                  ))}
                </View>

                <View className="flex-row justify-between items-center mt-2 pt-2 border-t border-slate-100">
                  <Text className="text-[11px] font-ibm-bold text-slate-500">ยอดรวมร้านนี้</Text>
                  <Text className="text-sm font-ibm-bold text-[#5b8c4d]">฿{order.shop_subtotal.toLocaleString()}</Text>
                </View>

                {order.fulfillment_method === 'pickup' ? (
                  <View className="mt-2 bg-[#eef4ea] rounded-lg px-3 py-2">
                    <View className="flex-row items-center">
                      <FontAwesome name="map-marker" size={11} color="#365c2c" />
                      <Text className="text-[11px] font-ibm-bold text-[#365c2c] ml-1.5">
                        รับที่โรงเรียน · {order.pickup_date ? formatThaiDateShort(order.pickup_date) : 'รอกำหนดวัน'}
                      </Text>
                    </View>
                    <Text className="text-[10px] font-ibm text-slate-500 mt-1">
                      ไม่ต้องจัดส่ง — ส่งมอบสินค้าให้ทีมโรงเรียนตามรอบ
                    </Text>
                  </View>
                ) : order.shipment ? (
                  <View className="mt-2 bg-slate-50 rounded-lg px-3 py-2 flex-row items-center justify-between">
                    <View className="flex-1 pr-2">
                      <Text className="text-[10px] font-ibm-bold text-slate-500">
                        {order.shipment.carrier_code.toUpperCase()} · {order.shipment.tracking_no}
                      </Text>
                      <Text className="text-[10px] font-ibm text-slate-400 mt-0.5">สถานะ: {order.shipment.status}</Text>
                    </View>
                    {(order.status === 'paid' || order.status === 'shipped') && (
                      <TouchableOpacity onPress={() => openShipModal(order.order_id)}>
                        <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">แก้ไข</Text>
                      </TouchableOpacity>
                    )}
                  </View>
                ) : order.status === 'paid' ? (
                  <TouchableOpacity
                    onPress={() => openShipModal(order.order_id)}
                    className="mt-2 bg-[#5b8c4d] rounded-lg py-2 items-center flex-row justify-center"
                  >
                    <FontAwesome name="truck" size={12} color="#fff" />
                    <Text className="text-xs font-ibm-bold text-white ml-2">กรอกเลขพัสดุ</Text>
                  </TouchableOpacity>
                ) : null}

                <Text className="text-[10px] font-ibm text-slate-400 mt-2">{formatDateTime(order.created_at)}</Text>
              </View>
            ))
          )}
        </ScrollView>
      )}

      <Modal visible={shipModalOrderId !== null} transparent animationType="fade" onRequestClose={closeShipModal}>
        <View style={{ flex: 1, backgroundColor: 'rgba(15,23,17,0.5)', alignItems: 'center', justifyContent: 'center', padding: 24 }}>
          <View className="bg-white rounded-2xl p-5 w-full">
            <Text className="text-base font-ibm-bold text-slate-800 mb-4">กรอกข้อมูลการจัดส่ง</Text>

            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">บริษัทขนส่ง</Text>
            <ScrollView horizontal showsHorizontalScrollIndicator={false} className="mb-3">
              {carriers.length === 0 ? (
                <Text className="text-xs font-ibm text-slate-400">ยังไม่มีผู้ให้บริการขนส่งที่เปิดใช้งาน</Text>
              ) : (
                carriers.map((c) => (
                  <TouchableOpacity
                    key={c.code}
                    onPress={() => setCarrierCode(c.code)}
                    className={`px-3 py-2 rounded-full border mr-2 ${
                      carrierCode === c.code ? 'bg-[#5b8c4d] border-[#5b8c4d]' : 'bg-white border-slate-200'
                    }`}
                  >
                    <Text className={`text-xs font-ibm-bold ${carrierCode === c.code ? 'text-white' : 'text-slate-600'}`}>
                      {c.name_th}
                    </Text>
                  </TouchableOpacity>
                ))
              )}
            </ScrollView>

            <Text className="text-xs font-ibm-bold text-slate-500 mb-1.5">หมายเลขพัสดุ</Text>
            <View className="bg-[#f5f6f4] rounded-xl border border-slate-200 px-3 mb-4">
              <TextInput
                className="text-slate-800 font-ibm-bold text-sm h-11"
                value={trackingNo}
                onChangeText={setTrackingNo}
                placeholder="เช่น EX123456789TH"
                placeholderTextColor="#a0aec0"
                autoCapitalize="characters"
              />
            </View>

            <View className="flex-row" style={{ gap: 10 }}>
              <TouchableOpacity onPress={closeShipModal} disabled={isSavingShipment} className="flex-1 bg-slate-100 rounded-xl py-3 items-center">
                <Text className="text-sm font-ibm-bold text-slate-600">ยกเลิก</Text>
              </TouchableOpacity>
              <TouchableOpacity onPress={handleSaveShipment} disabled={isSavingShipment} className="flex-1 bg-[#5b8c4d] rounded-xl py-3 items-center">
                {isSavingShipment ? <ActivityIndicator size="small" color="#fff" /> : <Text className="text-sm font-ibm-bold text-white">บันทึก</Text>}
              </TouchableOpacity>
            </View>
          </View>
        </View>
      </Modal>
    </View>
  );
}
