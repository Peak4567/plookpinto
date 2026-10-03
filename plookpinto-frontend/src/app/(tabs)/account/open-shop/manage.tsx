import { FontAwesome } from '@expo/vector-icons';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { getSession } from '../../../../lib/session';
import { supabase } from '../../../../lib/supabase';

interface Shop {
  shop_name: string;
  category: string | null;
  description: string | null;
  status: string;
}

interface Product {
  id: number;
  name: string;
  price: string;
  sale_price: string | null;
  stock: number;
  status: string;
  image_url: string | null;
  sold: number;
}

const STATUS_STYLE: Record<string, { bg: string; text: string }> = {
  'อนุมัติ': { bg: 'bg-green-100', text: 'text-[#5b8c4d]' },
  'รออนุมัติ': { bg: 'bg-amber-100', text: 'text-amber-600' },
  'ปฏิเสธ': { bg: 'bg-red-100', text: 'text-red-600' },
};

const QUICK_LINKS: { title: string; icon: any; href: string }[] = [
  { title: 'รายได้ต่อเดือน', icon: 'credit-card', href: '/income' },
  { title: 'จำนวนคำสั่งซื้อ', icon: 'list-alt', href: '/order-count' },
  { title: 'คะแนนร้านค้า', icon: 'star', href: '/shop-rating' },
  { title: 'สินค้าคงเหลือ', icon: 'cubes', href: '/product-stock' },
];

const SHOP_MANAGEMENT_LINKS: { title: string; icon: any; href: string }[] = [
  { title: 'สมาชิกในร้าน', icon: 'users', href: '/account/open-shop/members' },
  { title: 'ผู้ติดตามร้าน', icon: 'heart', href: '/account/open-shop/followers' },
  { title: 'ช่องวิดีโอร้าน', icon: 'video-camera', href: '/account/open-shop/videos' },
];

export default function ManageShopScreen() {
  const router = useRouter();
  const [username, setUsername] = useState('');
  const [shop, setShop] = useState<Shop | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);

  useFocusEffect(
    useCallback(() => {
      let isActive = true;

      const fetchAll = async () => {
        setIsLoading(true);
        try {
          const session = await getSession();
          if (!session) {
            if (isActive) {
              setIsLoading(false);
              router.replace('/login');
            }
            return;
          }
          if (!isActive) return;
          setUsername(session.username);

          const [shopRes, productsRes] = await Promise.all([
            supabase
              .from('shops')
              .select('shop_name, category, description, status')
              .eq('user_id', Number(session.userId))
              .maybeSingle(),
            supabase
              .from('products')
              .select('id, name, price, sale_price, stock, status, image_url, sold, created_at')
              .eq('added_by', session.username)
              .order('created_at', { ascending: false }),
          ]);

          if (!isActive) return;

          if (shopRes.error || !shopRes.data || shopRes.data.status !== 'approved') {
            setIsLoading(false);
            Alert.alert('แจ้งเตือน', 'คุณยังไม่มีร้านค้าที่ได้รับการอนุมัติ');
            router.replace('/account/open-shop');
            return;
          }
          setShop(shopRes.data);

          if (productsRes.error) {
            Alert.alert('ผิดพลาด', 'ไม่สามารถดึงข้อมูลสินค้าได้');
          } else if (Array.isArray(productsRes.data)) {
            setProducts(productsRes.data as unknown as Product[]);
          }
        } catch (error) {
          console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
          if (isActive) Alert.alert('ผิดพลาด', 'ไม่สามารถดึงข้อมูลร้านค้าได้');
        } finally {
          if (isActive) setIsLoading(false);
        }
      };

      fetchAll();
      return () => {
        isActive = false;
      };
    }, [router])
  );

  const handleDelete = (product: Product) => {
    Alert.alert('ลบสินค้า', `ต้องการลบ "${product.name}" ออกจากร้านค้าใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const { data, error } = await supabase
              .from('products')
              .delete()
              .eq('id', product.id)
              .eq('added_by', username)
              .select('id');
            if (error || !data || data.length === 0) throw new Error('ลบสินค้าไม่สำเร็จ');
            setProducts((prev) => prev.filter((p) => p.id !== product.id));
          } catch (error) {
            Alert.alert('ผิดพลาด', error instanceof Error ? error.message : 'ไม่สามารถลบสินค้าได้');
          }
        },
      },
    ]);
  };

  const pendingCount = products.filter((p) => p.status === 'รออนุมัติ').length;
  const totalSold = products.reduce((sum, p) => sum + (p.sold || 0), 0);

  return (
    <View className="flex-1 bg-[#f8f9fa]">
      <View className="bg-white px-4 pt-14 pb-4 flex-row items-center justify-between border-b border-slate-100">
        <TouchableOpacity onPress={() => router.back()} className="flex-row items-center">
          <FontAwesome name="chevron-left" size={16} color="#5b8c4d" />
          <Text className="text-sm font-ibm-bold text-slate-700 ml-1">กลับ</Text>
        </TouchableOpacity>
        <View className="absolute left-0 right-0 top-14 items-center">
          <Text className="text-lg font-ibm-bold text-slate-800">จัดการร้านค้า</Text>
        </View>
        <View className="w-10" />
      </View>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color="#5b8c4d" />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {shop && (
            <View className="mx-4 mt-4 bg-white rounded-xl border border-slate-200 p-4">
              <View className="flex-row items-start justify-between">
                <View className="flex-1 pr-2">
                  <Text className="text-base font-ibm-bold text-slate-800">{shop.shop_name}</Text>
                  {shop.category && (
                    <View className="bg-[#e2edd9] self-start px-2 py-0.5 rounded-full mt-1.5">
                      <Text className="text-[10px] font-ibm-bold text-[#5b8c4d]">{shop.category}</Text>
                    </View>
                  )}
                  {shop.description && (
                    <Text className="text-[11px] font-ibm-bold text-slate-400 mt-2">{shop.description}</Text>
                  )}
                </View>
                <Link href="/account/open-shop/edit-shop" asChild>
                  <TouchableOpacity className="w-9 h-9 rounded-full bg-slate-50 border border-slate-200 items-center justify-center">
                    <FontAwesome name="pencil" size={14} color="#5b8c4d" />
                  </TouchableOpacity>
                </Link>
              </View>
            </View>
          )}

          <View className="flex-row mx-4 mt-3">
            <View className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mr-1.5 items-center">
              <Text className="text-lg font-ibm-bold text-slate-800">{products.length}</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">สินค้าทั้งหมด</Text>
            </View>
            <View className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 mx-1.5 items-center">
              <Text className="text-lg font-ibm-bold text-amber-600">{pendingCount}</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">รออนุมัติ</Text>
            </View>
            <View className="flex-1 bg-white rounded-xl border border-slate-200 p-3.5 ml-1.5 items-center">
              <Text className="text-lg font-ibm-bold text-[#5b8c4d]">{totalSold}</Text>
              <Text className="text-[10px] font-ibm-bold text-slate-400 mt-0.5">ขายแล้ว (ชิ้น)</Text>
            </View>
          </View>

          <View className="mx-4 mt-5 bg-white rounded-xl border border-slate-200 flex-row flex-wrap py-3">
            {QUICK_LINKS.map((item) => (
              <Link key={item.title} href={item.href as any} asChild>
                <TouchableOpacity className="w-1/4 items-center py-2 active:opacity-70">
                  <FontAwesome name={item.icon} size={16} color="#5b8c4d" />
                  <Text className="text-[9px] font-ibm-bold text-slate-600 mt-1.5 text-center">{item.title}</Text>
                </TouchableOpacity>
              </Link>
            ))}
          </View>

          <Text className="mx-4 mt-5 text-sm font-ibm-bold text-slate-800">จัดการร้านค้า</Text>
          <View className="mx-4 mt-2 bg-white rounded-xl border border-slate-200 flex-row py-3">
            {SHOP_MANAGEMENT_LINKS.map((item) => (
              <Link key={item.title} href={item.href as any} asChild>
                <TouchableOpacity className="flex-1 items-center py-2 active:opacity-70">
                  <FontAwesome name={item.icon} size={17} color="#5b8c4d" />
                  <Text className="text-[10px] font-ibm-bold text-slate-600 mt-1.5 text-center">{item.title}</Text>
                </TouchableOpacity>
              </Link>
            ))}
          </View>

          <View className="mx-4 mt-5 flex-row items-center justify-between">
            <Text className="text-sm font-ibm-bold text-slate-800">สินค้าของฉัน</Text>
            <Link href="/account/open-shop/add-product" asChild>
              <TouchableOpacity className="flex-row items-center bg-[#5b8c4d] rounded-full px-3 py-1.5 active:bg-[#4a733e]">
                <FontAwesome name="plus" size={11} color="white" />
                <Text className="text-[11px] font-ibm-bold text-white ml-1.5">เพิ่มสินค้า</Text>
              </TouchableOpacity>
            </Link>
          </View>

          {products.length === 0 ? (
            <View className="mx-4 mt-3 bg-white rounded-xl border border-dashed border-slate-300 p-8 items-center">
              <FontAwesome name="shopping-basket" size={26} color="#b1c2a3" />
              <Text className="text-xs font-ibm-bold text-slate-400 mt-2 text-center">
                ยังไม่มีสินค้าในร้านค้าของคุณ{'\n'}แตะ "เพิ่มสินค้า" เพื่อเริ่มลงขายสินค้าชิ้นแรก
              </Text>
            </View>
          ) : (
            products.map((product) => {
              const style = STATUS_STYLE[product.status] || { bg: 'bg-slate-100', text: 'text-slate-500' };
              return (
                <View key={product.id} className="mx-4 mt-3 bg-white rounded-xl border border-slate-200 p-3 flex-row items-center">
                  <View className="w-14 h-14 rounded-xl bg-slate-100 items-center justify-center overflow-hidden mr-3">
                    {product.image_url ? (
                      <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
                    ) : (
                      <FontAwesome name="image" size={18} color="#b1c2a3" />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text className="text-xs font-ibm-bold text-slate-800" numberOfLines={1}>{product.name}</Text>
                    {product.sale_price ? (
                      <View className="flex-row items-center mt-0.5">
                        <Text className="text-[10px] font-ibm-bold text-slate-400 mr-1.5" style={{ textDecorationLine: 'line-through' }}>
                          ฿{Number(product.price).toLocaleString()}
                        </Text>
                        <Text className="text-xs font-ibm-bold text-red-500">฿{Number(product.sale_price).toLocaleString()}</Text>
                      </View>
                    ) : (
                      <Text className="text-xs font-ibm-bold text-[#5b8c4d] mt-0.5">฿{Number(product.price).toLocaleString()}</Text>
                    )}
                    <View className="flex-row items-center mt-1">
                      <View className={`px-2 py-0.5 rounded-full mr-2 ${style.bg}`}>
                        <Text className={`text-[9px] font-ibm-bold ${style.text}`}>{product.status}</Text>
                      </View>
                      <Text className="text-[10px] font-ibm-bold text-slate-400">คงเหลือ {product.stock}</Text>
                    </View>
                  </View>
                  <View className="items-end">
                    <TouchableOpacity
                      onPress={() =>
                        router.push({ pathname: '/account/open-shop/add-product', params: { id: String(product.id) } })
                      }
                      className="mb-2 w-8 h-8 rounded-full bg-slate-50 border border-slate-200 items-center justify-center"
                    >
                      <FontAwesome name="pencil" size={12} color="#5b8c4d" />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDelete(product)}
                      className="w-8 h-8 rounded-full bg-red-50 border border-red-100 items-center justify-center"
                    >
                      <FontAwesome name="trash" size={12} color="#ef4444" />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
        </ScrollView>
      )}
    </View>
  );
}
