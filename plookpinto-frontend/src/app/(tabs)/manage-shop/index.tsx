import { FontAwesome } from '@expo/vector-icons';
import { Link } from 'expo-router';
import React, { useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Modal, ScrollView, Switch, Text, TextInput, TouchableOpacity, View } from 'react-native';

export default function ShopManagementScreen() {
  const [isShopOpen, setIsShopOpen] = useState(true);
  const [isAddProductModalVisible, setIsAddProductModalVisible] = useState(false);

  const [productName, setProductName] = useState('');
  const [productPrice, setProductPrice] = useState('');
  const [productStock, setProductStock] = useState('');
  const [addedBy, setAddedBy] = useState(''); 
  const [isLoading, setIsLoading] = useState(false);
  const [isUserLoading, setIsUserLoading] = useState(true);

  useEffect(() => {
    const fetchUserData = async () => {
      try {
        const response = await fetch('http://192.168.1.8:8000/api/current-user');
        
        if (response.ok) {
          const data = await response.json();
          console.log("ข้อมูลที่ได้จากหลังบ้าน:", data); // 💡 เช็คค่าที่ได้ใน Terminal

          // รองรับทั้งฟิลด์ name, username หรือถ้าไม่มีจริงๆ จะใช้คำว่า 'ไม่ระบุ'
          setAddedBy(data.name || data.username || 'ไม่ระบุ');
        } else {
          console.log("API ตอบกลับมาแต่ไม่สำเร็จ (Status:", response.status, ")");
          setAddedBy('ไม่ระบุ'); // สำรองไว้เผื่อ API พัง
        }
      } catch (error) {
        console.error("เกิดข้อผิดพลาดในการดึงข้อมูล:", error);
        setAddedBy('ไม่ระบุ'); // สำรองไว้เผื่อเน็ตหลุดหรือลืมเปิด Server
      } finally {
        setIsUserLoading(false);
      }
    };

    fetchUserData();
  }, []);

  const handleSaveProduct = async () => {
    if (!productName || !productPrice || !productStock || !addedBy) {
      Alert.alert("แจ้งเตือน", "กรุณากรอกข้อมูลสินค้าให้ครบทุกช่อง");
      return;
    }

    setIsLoading(true);

    try {
      const response = await fetch('http://192.168.1.8:8000/api/products', {
        method: 'POST',
        headers: {
          'Content-Type': 'application/json',
        },
        body: JSON.stringify({
          name: productName,
          price: parseFloat(productPrice),
          stock: parseInt(productStock, 10),
          status: 'รออนุมัติ', 
          added_by: addedBy 
        }),
      });

      if (response.ok) {
        Alert.alert("สำเร็จ!", "บันทึกสินค้าลงในฐานข้อมูลเรียบร้อยแล้ว");
        setIsAddProductModalVisible(false);
        setProductName('');
        setProductPrice('');
        setProductStock('');
      } else {
        Alert.alert("ข้อผิดพลาด", "ไม่สามารถบันทึกสินค้าได้ ลองใหม่อีกครั้ง");
      }
    } catch (error) {
      console.error(error);
      Alert.alert("ข้อผิดพลาด", "ไม่สามารถเชื่อมต่อกับเซิร์ฟเวอร์ได้");
    } finally {
      setIsLoading(false);
    }
  };

  const managementButtons = [
    { id: 1, title: 'เพิ่มสินค้าใหม่', icon: 'plus-circle' as const, color: '#5b8c4d' },
    { id: 2, title: 'แก้ไขข้อมูลร้าน', icon: 'edit' as const, color: '#4a733e' },
    { id: 3, title: 'ตั้งค่าการจัดส่ง', icon: 'truck' as const, color: '#6b9649' },
  ];

  const summaryData = [
    { id: 1, title: 'คำสั่งซื้อใหม่', count: '5', label: 'รายการ', icon: 'shopping-basket' as const },
    { id: 2, title: 'สินค้าหมด', count: '2', label: 'รายการ', icon: 'exclamation-circle' as const },
    { id: 3, title: 'รีวิวจากลูกค้า', count: '4.8', label: 'คะแนน', icon: 'star' as const },
  ];

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <Link href="/account" asChild>
          <TouchableOpacity className="flex-row items-center">
            <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
            <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
          </TouchableOpacity>
        </Link>
        <View className="absolute left-0 right-0 top-14 items-center -z-10">
          <Text className="text-xl font-ibm-bold text-[#5b8c4d]">จัดการร้านค้า</Text>
        </View>
        <View className="w-10" />
      </View>

      <ScrollView
        className="flex-1"
        contentContainerStyle={{ paddingBottom: 120, paddingTop: 16 }}
        showsVerticalScrollIndicator={false}
      >
        <View className="mx-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm flex-row items-center justify-between">
          <View className="flex-row items-center">
            <View className="w-12 h-12 bg-[#e2edd9] rounded-xl items-center justify-center border border-slate-100">
              <FontAwesome name="home" size={22} color="#5b8c4d" />
            </View>
            <View className="ml-3">
              <Text className="text-base font-ibm-bold text-slate-800">สถานะร้านค้า</Text>
              <Text className="text-xs font-ibm-bold text-slate-400 mt-0.5">
                {isShopOpen ? 'กำลังเปิดรับออเดอร์ลูกค้า' : 'ปิดร้านชั่วคราว'}
              </Text>
            </View>
          </View>
          <Switch
            trackColor={{ false: '#cbd5e1', true: '#a3e635' }}
            thumbColor={isShopOpen ? '#5b8c4d' : '#f1f5f9'}
            onValueChange={() => setIsShopOpen(!isShopOpen)}
            value={isShopOpen}
          />
        </View>

        <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <Text className="text-xs font-ibm-bold text-slate-400 uppercase tracking-wider mb-3">
            เมนูการจัดการ
          </Text>
          <View className="flex-row justify-between">
            {managementButtons.map((btn) => (
              <TouchableOpacity
                key={btn.id}
                onPress={() => {
                  if (btn.id === 1) setIsAddProductModalVisible(true);
                }}
                className="w-[31%] bg-[#f5f6f4] rounded-xl py-3.5 items-center justify-center border border-slate-200/60 active:bg-slate-100 shadow-sm"
              >
                <FontAwesome name={btn.icon} size={20} color={btn.color} />
                <Text className="text-[11px] font-ibm-bold text-slate-700 mt-2 text-center">
                  {btn.title}
                </Text>
              </TouchableOpacity>
            ))}
          </View>
        </View>

        <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200 p-4 shadow-sm">
          <Text className="text-xs font-ibm-bold text-slate-400 uppercase tracking-wider mb-3">
            ภาพรวมวันนี้
          </Text>
          <View className="flex-row justify-between">
            {summaryData.map((data) => (
              <View
                key={data.id}
                className="w-[31%] border border-slate-100 rounded-xl p-3 items-center bg-slate-50/50"
              >
                <FontAwesome name={data.icon} size={14} color="#719e64" />
                <Text className="text-[10px] font-ibm-bold text-slate-400 mt-1.5">{data.title}</Text>
                <Text className="text-xl font-ibm-bold text-slate-800 mt-1">{data.count}</Text>
                <Text className="text-[9px] font-ibm-bold text-slate-400 mt-0.5">{data.label}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="mx-4 mt-4 bg-white rounded-2xl border border-slate-200 overflow-hidden shadow-sm">
          <View className="border-b border-slate-100 p-3.5 bg-slate-50/50">
            <Text className="text-xs font-ibm-bold text-slate-700">คำสั่งซื้อล่าสุดที่ต้องจัดการ</Text>
          </View>

          <View className="p-4 items-center justify-center py-8">
            <View className="w-12 h-12 bg-slate-100 rounded-full items-center justify-center mb-2">
              <FontAwesome name="check-circle" size={20} color="#b1c2a3" />
            </View>
            <Text className="text-xs font-ibm-bold text-slate-400">จัดการคำสั่งซื้อทั้งหมดเรียบร้อยแล้ว</Text>
          </View>
        </View>
        
      </ScrollView>

      {/* Modal เพิ่มสินค้า */}
      <Modal
        visible={isAddProductModalVisible}
        animationType="slide"
        transparent={true}
        onRequestClose={() => setIsAddProductModalVisible(false)}
      >
        <View className="flex-1 bg-black/40 justify-end">
          <View className="bg-white rounded-t-3xl p-6 h-[85%] shadow-lg">
            <View className="flex-row justify-between items-center mb-6">
              <Text className="text-xl font-ibm-bold text-slate-800">เพิ่มสินค้าใหม่</Text>
              <TouchableOpacity onPress={() => setIsAddProductModalVisible(false)}>
                <FontAwesome name="times-circle" size={24} color="#cbd5e1" />
              </TouchableOpacity>
            </View>
            
            <ScrollView showsVerticalScrollIndicator={false}>
              
              <Text className="text-sm font-ibm-bold text-slate-700 mb-2 ml-1">ชื่อคนเพิ่มสินค้า</Text>
              <View className="bg-slate-100 p-4 rounded-xl mb-4 border border-slate-200 flex-row items-center justify-between">
                {isUserLoading ? (
                  <ActivityIndicator size="small" color="#5b8c4d" />
                ) : (
                  <Text className="font-ibm-bold text-slate-600">{addedBy}</Text>
                )}
                <FontAwesome name="lock" size={14} color="#94a3b8" />
              </View>

              <Text className="text-sm font-ibm-bold text-slate-700 mb-2 ml-1">ชื่อสินค้า</Text>
              <TextInput 
                placeholder="เช่น ผักกาดหอมออร์แกนิค" 
                value={productName}
                onChangeText={setProductName}
                className="bg-slate-50 border border-slate-200 p-4 rounded-xl mb-4 font-ibm-bold text-slate-800" 
              />
              
              <View className="flex-row justify-between mb-8">
                <View className="w-[48%]">
                  <Text className="text-sm font-ibm-bold text-slate-700 mb-2 ml-1">ราคา (บาท)</Text>
                  <TextInput 
                    placeholder="0.00" 
                    keyboardType="numeric" 
                    value={productPrice}
                    onChangeText={setProductPrice}
                    className="bg-slate-50 border border-slate-200 p-4 rounded-xl font-ibm-bold text-slate-800" 
                  />
                </View>
                <View className="w-[48%]">
                  <Text className="text-sm font-ibm-bold text-slate-700 mb-2 ml-1">จำนวนสต๊อก</Text>
                  <TextInput 
                    placeholder="0" 
                    keyboardType="numeric" 
                    value={productStock}
                    onChangeText={setProductStock}
                    className="bg-slate-50 border border-slate-200 p-4 rounded-xl font-ibm-bold text-slate-800" 
                  />
                </View>
              </View>
              
              <TouchableOpacity 
                onPress={handleSaveProduct}
                disabled={isLoading || isUserLoading}
                className={`p-4 rounded-xl items-center shadow-sm ${isLoading || isUserLoading ? 'bg-slate-400' : 'bg-[#5b8c4d]'}`}
              >
                {isLoading ? (
                  <ActivityIndicator color="white" />
                ) : (
                  <Text className="text-white font-ibm-bold text-base">บันทึกสินค้า</Text>
                )}
              </TouchableOpacity>
              
              <TouchableOpacity 
                onPress={() => setIsAddProductModalVisible(false)} 
                className="mt-4 p-4 items-center"
              >
                <Text className="text-slate-400 font-ibm-bold">ยกเลิก</Text>
              </TouchableOpacity>
            </ScrollView>
          </View>
        </View>
      </Modal>

    </View>
  );
}