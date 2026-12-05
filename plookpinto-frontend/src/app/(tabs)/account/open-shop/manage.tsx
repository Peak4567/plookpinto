import { Ionicons } from '@expo/vector-icons';
import { Link, useFocusEffect, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useState } from 'react';
import { ActivityIndicator, Alert, Image, ScrollView, Text, TouchableOpacity, View } from 'react-native';
import { useRequireAuth } from '../../../../hooks/useRequireAuth';
import { callRpc } from '../../../../lib/api/core';
import { toThaiMessage } from '../../../../lib/errors';
import { supabase } from '../../../../lib/supabase';

import { colors } from '../../../../theme/tokens';
import { DoodleFill, ScreenHeader } from '../../../../components/ui';
interface Shop {
  shop_name: string;
  category: string | null;
  description: string | null;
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
  'อนุมัติ': { bg: 'bg-brand-soft', text: 'text-brand' },
  'รออนุมัติ': { bg: 'bg-warn-soft', text: 'text-warn' },
};

const QUICK_LINKS: { title: string; icon: any; href: string }[] = [
  { title: 'รายได้ต่อเดือน', icon: 'card-outline', href: '/income' },
  { title: 'จำนวนคำสั่งซื้อ', icon: 'list-outline', href: '/order-count' },
  { title: 'คะแนนร้านค้า', icon: 'star', href: '/shop-rating' },
  { title: 'สินค้าคงเหลือ', icon: 'cube-outline', href: '/product-stock' },
];

const SHOP_MANAGEMENT_LINKS: { title: string; icon: any; href: string }[] = [
  { title: 'คำสั่งซื้อของร้าน', icon: 'car-outline', href: '/account/open-shop/orders' },
  { title: 'สมาชิกในร้าน', icon: 'people-outline', href: '/account/open-shop/members' },
  { title: 'ผู้ติดตามร้าน', icon: 'heart-outline', href: '/account/open-shop/followers' },
  { title: 'ช่องวิดีโอร้าน', icon: 'videocam-outline', href: '/account/open-shop/videos' },
  { title: 'คูปองส่วนลดร้าน', icon: 'ticket-outline', href: '/account/open-shop/coupons' },
];

export default function ManageShopScreen() {
  const router = useRouter();
  const { ready, profile } = useRequireAuth();
  const username = profile?.username ?? '';
  const [shop, setShop] = useState<Shop | null>(null);
  const [products, setProducts] = useState<Product[]>([]);
  const [isLoading, setIsLoading] = useState(true);
  const [reloadKey, setReloadKey] = useState(0);

  // Re-fetch when returning from add-product / edit screens.
  useFocusEffect(useCallback(() => setReloadKey((k) => k + 1), []));

  useEffect(() => {
    if (!ready || !profile) return;
    let cancelled = false;
    (async () => {
      try {
        // Own shop and own products: RLS limits both to the caller (added_by = current username).
        const [shopData, productsRes] = await Promise.all([
          callRpc<Shop | null>('get_my_shop'),
          supabase
            .from('products')
            .select('id, name, price, sale_price, stock, status, image_url, sold, created_at')
            .eq('added_by', profile.username)
            .order('created_at', { ascending: false }),
        ]);
        if (cancelled) return;
        if (shopData) setShop(shopData);
        if (Array.isArray(productsRes.data)) setProducts(productsRes.data as unknown as Product[]);
        if (productsRes.error) Alert.alert('ผิดพลาด', toThaiMessage(productsRes.error));
      } catch (error) {
        console.error('ดึงข้อมูลร้านค้าล้มเหลว:', error);
      } finally {
        if (!cancelled) setIsLoading(false);
      }
    })();
    return () => {
      cancelled = true;
    };
  }, [ready, profile, reloadKey]);

  const handleDelete = (product: Product) => {
    Alert.alert('ลบสินค้า', `ต้องการลบ "${product.name}" ออกจากร้านค้าใช่หรือไม่?`, [
      { text: 'ยกเลิก', style: 'cancel' },
      {
        text: 'ลบ',
        style: 'destructive',
        onPress: async () => {
          try {
            const { error } = await supabase.from('products').delete().eq('id', product.id);
            if (error) throw new Error('ลบสินค้าไม่สำเร็จ');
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
    <View className="flex-1 bg-page">
      <ScreenHeader tone="work" title={'จัดการร้านค้า'}/>

      {isLoading ? (
        <View className="items-center mt-10">
          <ActivityIndicator size="small" color={colors.brand} />
        </View>
      ) : (
        <ScrollView className="flex-1" contentContainerStyle={{ flexGrow: 1, paddingBottom: 40 }} showsVerticalScrollIndicator={false}>
          {shop && (
            <View className="mx-4 mt-4 bg-white rounded-card border border-line p-4">
              <View className="flex-row items-start justify-between">
                <View className="flex-1 pr-2">
                  <Text className="text-title font-kanit-medium text-ink">{shop.shop_name}</Text>
                  {shop.category && (
                    <View className="bg-brand-soft self-start px-2 py-0.5 rounded-full mt-1.5">
                      <Text className="text-caption font-kanit-medium text-brand">{shop.category}</Text>
                    </View>
                  )}
                  {shop.description && (
                    <Text className="text-caption font-kanit-medium text-ink-3 mt-2">{shop.description}</Text>
                  )}
                </View>
                <Link href="/account/open-shop/edit-shop" asChild>
                  <TouchableOpacity className="w-9 h-9 rounded-full bg-page border border-line items-center justify-center">
                    <Ionicons name="create-outline" size={14} color={colors.brand} />
                  </TouchableOpacity>
                </Link>
              </View>
            </View>
          )}

          <View className="flex-row mx-4 mt-3">
            <View className="flex-1 bg-white rounded-card border border-line p-3.5 mr-1.5 items-center">
              <Text className="text-lg font-kanit-medium text-ink">{products.length}</Text>
              <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">สินค้าทั้งหมด</Text>
            </View>
            <View className="flex-1 bg-white rounded-card border border-line p-3.5 mx-1.5 items-center">
              <Text className="text-lg font-kanit-medium text-warn">{pendingCount}</Text>
              <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">รออนุมัติ</Text>
            </View>
            <View className="flex-1 bg-white rounded-card border border-line p-3.5 ml-1.5 items-center">
              <Text className="text-lg font-kanit-medium text-brand">{totalSold}</Text>
              <Text className="text-caption font-kanit-medium text-ink-3 mt-0.5">ขายแล้ว (ชิ้น)</Text>
            </View>
          </View>

          <View className="mx-4 mt-5 bg-white rounded-card border border-line flex-row flex-wrap py-3">
            {QUICK_LINKS.map((item) => (
              <Link key={item.title} href={item.href as any} asChild>
                <TouchableOpacity className="w-1/4 items-center py-2 active:opacity-70">
                  <Ionicons name={item.icon} size={16} color={colors.brand} />
                  <Text className="text-caption font-kanit-medium text-ink-2 mt-1.5 text-center">{item.title}</Text>
                </TouchableOpacity>
              </Link>
            ))}
          </View>

          <Text className="mx-4 mt-5 text-body font-kanit-medium text-ink">จัดการร้านค้า</Text>
          <View className="mx-4 mt-2 bg-white rounded-card border border-line flex-row py-3">
            {SHOP_MANAGEMENT_LINKS.map((item) => (
              <Link key={item.title} href={item.href as any} asChild>
                <TouchableOpacity className="flex-1 items-center py-2 active:opacity-70">
                  <Ionicons name={item.icon} size={17} color={colors.brand} />
                  <Text className="text-caption font-kanit-medium text-ink-2 mt-1.5 text-center">{item.title}</Text>
                </TouchableOpacity>
              </Link>
            ))}
          </View>

          <View className="mx-4 mt-5 flex-row items-center justify-between">
            <Text className="text-body font-kanit-medium text-ink">สินค้าของฉัน</Text>
            <Link href="/account/open-shop/add-product" asChild>
              <TouchableOpacity className="flex-row items-center bg-brand rounded-full px-3 py-1.5 active:bg-brand-dark">
                <Ionicons name="add" size={11} color="white" />
                <Text className="text-caption font-kanit-medium text-white ml-1.5">เพิ่มสินค้า</Text>
              </TouchableOpacity>
            </Link>
          </View>

          {products.length === 0 ? (
            <View className="mx-4 mt-3 bg-white rounded-card border border-dashed border-line p-8 items-center">
              <Ionicons name="basket-outline" size={26} color={colors.ink4} />
              <Text className="text-small font-kanit-medium text-ink-3 mt-2 text-center">
                ยังไม่มีสินค้าในร้านค้าของคุณ{'\n'}แตะ "เพิ่มสินค้า" เพื่อเริ่มลงขายสินค้าชิ้นแรก
              </Text>
            </View>
          ) : (
            products.map((product) => {
              const style = STATUS_STYLE[product.status] || { bg: 'bg-page', text: 'text-ink-3' };
              return (
                <View key={product.id} className="mx-4 mt-3 bg-white rounded-card border border-line p-3 flex-row items-center">
                  <View className="w-14 h-14 rounded-card bg-page items-center justify-center overflow-hidden mr-3">
                    {product.image_url ? (
                      <Image source={{ uri: product.image_url }} className="w-full h-full" resizeMode="cover" />
                    ) : (
                      <Ionicons name="image-outline" size={18} color={colors.ink4} />
                    )}
                  </View>
                  <View className="flex-1">
                    <Text className="text-small font-kanit-medium text-ink" numberOfLines={1}>{product.name}</Text>
                    {product.sale_price ? (
                      <View className="flex-row items-center mt-0.5">
                        <Text className="text-caption font-kanit-medium text-ink-3 mr-1.5" style={{ textDecorationLine: 'line-through' }}>
                          ฿{Number(product.price).toLocaleString()}
                        </Text>
                        <Text className="text-small font-kanit-medium text-sale">฿{Number(product.sale_price).toLocaleString()}</Text>
                      </View>
                    ) : (
                      <Text className="text-small font-kanit-medium text-brand mt-0.5">฿{Number(product.price).toLocaleString()}</Text>
                    )}
                    <View className="flex-row items-center mt-1">
                      <View className={`px-2 py-0.5 rounded-full mr-2 ${style.bg}`}>
                        <Text className={`text-caption font-kanit-medium ${style.text}`}>{product.status}</Text>
                      </View>
                      <Text className="text-caption font-kanit-medium text-ink-3">คงเหลือ {product.stock}</Text>
                    </View>
                  </View>
                  <View className="items-end">
                    <TouchableOpacity
                      onPress={() =>
                        router.push({ pathname: '/account/open-shop/add-product', params: { id: String(product.id) } })
                      }
                      className="mb-2 w-8 h-8 rounded-full bg-page border border-line items-center justify-center"
                    >
                      <Ionicons name="create-outline" size={12} color={colors.brand} />
                    </TouchableOpacity>
                    <TouchableOpacity
                      onPress={() => handleDelete(product)}
                      className="w-8 h-8 rounded-full bg-sale-soft border border-red-100 items-center justify-center"
                    >
                      <Ionicons name="trash-outline" size={12} color={colors.sale} />
                    </TouchableOpacity>
                  </View>
                </View>
              );
            })
          )}
          <DoodleFill />
        </ScrollView>
      )}
    </View>
  );
}
