import { FontAwesome } from '@expo/vector-icons';
import { useRouter } from 'expo-router';
import React, { useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Dimensions,
  FlatList,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import Header from '../../../components/Header';
import ProductSlideSheet, { ProductSlideSheetItem } from '../../../components/ProductSlideSheet';
import { useCart } from '../../../context/CartContext';
import { productStore, ProductItem, SHOPS } from '../../../lib/store/productsStore';
import { openProductDetail } from '../../../lib/navigation';

const { width: SCREEN_WIDTH } = Dimensions.get('window');
const BANNER_WIDTH = SCREEN_WIDTH;
const CARD_WIDTH = (SCREEN_WIDTH - 16 * 2 - 10) / 2;

const BANNERS = [
  { id: 1, image_url: 'https://images.unsplash.com/photo-1592417817098-8f3d6eb19675?w=900&q=80', title: 'ผักสลัดสดจากแปลงปลูกปิ่นโต ส่งฟรีทั่วไทย' },
  { id: 2, image_url: 'https://images.unsplash.com/photo-1615678815958-5910c6811c25?w=900&q=80', title: 'ผลผลิตร้านเกษตรวัยเยา หวานกรอบ ปลอดสารเคมี' },
  { id: 3, image_url: 'https://images.unsplash.com/photo-1585320806297-9794b3e4eeae?w=900&q=80', title: 'ร่วมสนับสนุนเกษตรกรไทย ปิ่นโตออร์แกนิกรายสัปดาห์' },
];

const QUICK_ACTIONS = [
  { icon: 'shopping-bag', label: 'ร้านปลูกปิ่นโต', color: '#1B5E20', bg: '#E8F5E9', route: '/(tabs)/manage-shop' },
  { icon: 'star',         label: 'เกษตรวัยเยา',    color: '#2E7D32', bg: '#E8F5E9', route: '/(tabs)/search?shop=young' },
  { icon: 'truck',        label: 'โค้ดส่งฟรี',      color: '#388E3C', bg: '#E8F5E9', route: '/(tabs)/coupons' },
  { icon: 'tags',         label: 'ลดล้างสต็อก',    color: '#43A047', bg: '#E8F5E9', route: '/(tabs)/promotions' },
  { icon: 'comments-o',   label: 'แชท AI ถามตอบ',   color: '#2E7D32', bg: '#E8F5E9', route: '/(tabs)/chat' },
];

const CATEGORIES = [
  { icon: 'leaf',            label: 'ผักอินทรีย์' },
  { icon: 'lemon-o',         label: 'ผลไม้สด' },
  { icon: 'shopping-basket', label: 'ธัญพืช' },
  { icon: 'tint',            label: 'ไข่/นม' },
  { icon: 'flask',           label: 'แปรรูป' },
  { icon: 'pagelines',       label: 'ต้นกล้า' },
  { icon: 'recycle',         label: 'ปุ๋ยชีวภาพ' },
  { icon: 'th-large',        label: 'ทั้งหมด' },
];

export default function HomeScreen() {
  const router = useRouter();
  const { addItem, setQty } = useCart();
  const [products, setProducts] = useState<ProductItem[]>(productStore.getProducts());
  const [activeBanner, setActiveBanner] = useState(0);
  const [selectedCategory, setSelectedCategory] = useState('ทั้งหมด');
  const [selectedProductForSheet, setSelectedProductForSheet] = useState<ProductSlideSheetItem | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const bannerScrollRef = useRef<ScrollView>(null);

  useEffect(() => {
    const unsubscribe = productStore.subscribe(() => {
      setProducts([...productStore.getProducts()]);
    });
    return unsubscribe;
  }, []);

  // Filter products by category
  const filteredProducts =
    selectedCategory === 'ทั้งหมด'
      ? products
      : products.filter((p) => p.category.includes(selectedCategory.slice(0, 2)));

  const handleOpenSheet = (item: ProductItem) => {
    setSelectedProductForSheet({
      id: item.id,
      name: item.name,
      shop_name: item.shop_name,
      shop_id: item.shop_id,
      shop_badge: item.shop_badge,
      price: item.price,
      original_price: item.original_price,
      discount_percent: item.discount_percent,
      image_url: item.image_url,
      images: item.images,
      stock: item.stock,
      rating: item.rating,
      sold_count: item.sold_count,
    });
    setSheetVisible(true);
  };

  const handleAddToCart = (product: ProductSlideSheetItem, qty: number, variant: any) => {
    addItem({
      product_id: product.id,
      name: `${product.name} (${variant.name})`,
      price: Math.round(product.price * variant.priceMultiplier),
      image_url: product.image_url,
      maxQty: product.stock,
    });
    if (qty > 1) {
      setQty(product.id, qty);
    }
    setSheetVisible(false);
  };

  const handleBuyNow = (product: ProductSlideSheetItem, qty: number, variant: any) => {
    addItem({
      product_id: product.id,
      name: `${product.name} (${variant.name})`,
      price: Math.round(product.price * variant.priceMultiplier),
      image_url: product.image_url,
      maxQty: product.stock,
    });
    if (qty > 1) {
      setQty(product.id, qty);
    }
    setSheetVisible(false);
    // เด้งไปหน้าซื้อสินค้าทันทีตามความต้องการของผู้ใช้
    router.push('/(tabs)/cart');
  };

  return (
    <View style={{ flex: 1, backgroundColor: '#F1F8F2' }}>
      <Header />

      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 30 }}>
        {/* Banner Carousel */}
        <View style={{ position: 'relative', width: SCREEN_WIDTH, height: 165 }}>
          <ScrollView
            ref={bannerScrollRef}
            horizontal
            pagingEnabled
            showsHorizontalScrollIndicator={false}
            onMomentumScrollEnd={(e) => {
              const idx = Math.round(e.nativeEvent.contentOffset.x / SCREEN_WIDTH);
              setActiveBanner(idx);
            }}
          >
            {BANNERS.map((banner) => (
              <View key={banner.id} style={{ width: SCREEN_WIDTH, height: 165 }}>
                <Image
                  source={{ uri: banner.image_url }}
                  style={{ width: '100%', height: '100%' }}
                  resizeMode="cover"
                />
              </View>
            ))}
          </ScrollView>

          {/* Dots Indicator */}
          <View style={{
            position: 'absolute',
            bottom: 8,
            width: '100%',
            flexDirection: 'row',
            justifyContent: 'center',
            gap: 5,
          }}>
            {BANNERS.map((_, i) => (
              <View
                key={i}
                style={{
                  width: activeBanner === i ? 16 : 6,
                  height: 4,
                  borderRadius: 2,
                  backgroundColor: activeBanner === i ? '#2E7D32' : 'rgba(255,255,255,0.6)',
                }}
              />
            ))}
          </View>
        </View>

        {/* Quick Action Icons Bar */}
        <View style={{
          backgroundColor: '#ffffff',
          flexDirection: 'row',
          justifyContent: 'space-around',
          paddingVertical: 14,
          paddingHorizontal: 8,
          marginBottom: 8,
        }}>
          {QUICK_ACTIONS.map((action, idx) => (
            <TouchableOpacity
              key={idx}
              activeOpacity={0.7}
              onPress={() => router.push(action.route as any)}
              style={{ alignItems: 'center', width: (SCREEN_WIDTH - 24) / 5 }}
            >
              <View style={{
                width: 44,
                height: 44,
                borderRadius: 16,
                backgroundColor: action.bg,
                alignItems: 'center',
                justifyContent: 'center',
                marginBottom: 5,
              }}>
                <FontAwesome name={action.icon as any} size={19} color={action.color} />
              </View>
              <Text style={{ fontSize: 10.5, color: '#2E7D32', textAlign: 'center', fontWeight: '400' }} numberOfLines={1}>
                {action.label}
              </Text>
            </TouchableOpacity>
          ))}
        </View>

        {/* Featured Store Section: ร้านปลูกปิ่นโต (Official Mall) & ร้านเกษตรวัยเยา */}
        <View style={{ backgroundColor: '#ffffff', paddingVertical: 14, marginBottom: 8 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', paddingHorizontal: 16, marginBottom: 12 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 4, height: 16, backgroundColor: '#2E7D32', borderRadius: 2, marginRight: 8 }} />
              <Text style={{ fontSize: 15, color: '#1B5E20', fontWeight: '500' }}>
                ร้านค้าเกษตรอินทรีย์แนะนำ
              </Text>
            </View>
            <TouchableOpacity onPress={() => router.push('/(tabs)/manage-shop')}>
              <Text style={{ fontSize: 12, color: '#2E7D32', fontWeight: '400' }}>ดูร้านทั้งหมด &gt;</Text>
            </TouchableOpacity>
          </View>

          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 12 }}>
            {SHOPS.map((shop) => (
              <TouchableOpacity
                key={shop.id}
                activeOpacity={0.85}
                onPress={() => router.push(`/(tabs)/manage-shop?shop_id=${shop.id}` as any)}
                style={{
                  width: 220,
                  backgroundColor: '#FAFCFA',
                  borderRadius: 12,
                  padding: 12,
                  borderWidth: 1,
                  borderColor: '#E8F5E9',
                }}
              >
                <View style={{ flexDirection: 'row', alignItems: 'center', marginBottom: 8 }}>
                  <Image source={{ uri: shop.avatar }} style={{ width: 38, height: 38, borderRadius: 19, marginRight: 10 }} />
                  <View style={{ flex: 1 }}>
                    <View style={{ flexDirection: 'row', alignItems: 'center', gap: 4 }}>
                      <Text style={{ fontSize: 12.5, color: '#1B5E20', fontWeight: '500' }} numberOfLines={1}>
                        {shop.name}
                      </Text>
                    </View>
                    <View style={{ flexDirection: 'row', alignItems: 'center', marginTop: 2, gap: 6 }}>
                      <View style={{
                        backgroundColor: shop.badge === 'mall' ? '#1B5E20' : '#2E7D32',
                        paddingHorizontal: 5,
                        paddingVertical: 1,
                        borderRadius: 3,
                      }}>
                        <Text style={{ color: '#fff', fontSize: 9, fontWeight: '400' }}>{shop.badge_label}</Text>
                      </View>
                      <Text style={{ fontSize: 11, color: '#2E7D32', fontWeight: '300' }}>★ {shop.rating}</Text>
                    </View>
                  </View>
                </View>
                <Text style={{ fontSize: 11, color: '#555', lineHeight: 16, fontWeight: '300' }} numberOfLines={2}>
                  {shop.description}
                </Text>
              </TouchableOpacity>
            ))}
          </ScrollView>
        </View>

        {/* Category Filter Tabs */}
        <View style={{ backgroundColor: '#ffffff', paddingVertical: 12, marginBottom: 8 }}>
          <ScrollView horizontal showsHorizontalScrollIndicator={false} contentContainerStyle={{ paddingHorizontal: 14, gap: 10 }}>
            {CATEGORIES.map((cat, idx) => {
              const isSelected = selectedCategory === cat.label;
              return (
                <TouchableOpacity
                  key={idx}
                  onPress={() => setSelectedCategory(cat.label)}
                  style={{
                    flexDirection: 'row',
                    alignItems: 'center',
                    paddingHorizontal: 12,
                    paddingVertical: 7,
                    borderRadius: 18,
                    backgroundColor: isSelected ? '#E8F5E9' : '#F7FAF7',
                    borderWidth: 1,
                    borderColor: isSelected ? '#2E7D32' : '#E0EAE1',
                    gap: 6,
                  }}
                >
                  <FontAwesome name={cat.icon as any} size={12} color={isSelected ? '#2E7D32' : '#5A755E'} />
                  <Text style={{
                    fontSize: 12,
                    color: isSelected ? '#2E7D32' : '#4E6852',
                    fontWeight: isSelected ? '500' : '300',
                  }}>
                    {cat.label}
                  </Text>
                </TouchableOpacity>
              );
            })}
          </ScrollView>
        </View>

        {/* Organic Produce Product Grid */}
        <View style={{ paddingHorizontal: 16 }}>
          <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginBottom: 10 }}>
            <View style={{ flexDirection: 'row', alignItems: 'center' }}>
              <View style={{ width: 4, height: 16, backgroundColor: '#2E7D32', borderRadius: 2, marginRight: 8 }} />
              <Text style={{ fontSize: 15, color: '#1B5E20', fontWeight: '500' }}>
                ผลผลิตสดใหม่ประจำวัน ({filteredProducts.length})
              </Text>
            </View>
          </View>

          <View style={{ flexDirection: 'row', flexWrap: 'wrap', justifyContent: 'space-between', gap: 10 }}>
            {filteredProducts.map((item) => (
              <View
                key={item.id}
                style={{
                  width: CARD_WIDTH,
                  backgroundColor: '#ffffff',
                  borderRadius: 12,
                  overflow: 'hidden',
                  marginBottom: 10,
                  borderWidth: 1,
                  borderColor: '#E8F2E8',
                }}
              >
                {/* Product Image + Tag Badges */}
                <TouchableOpacity
                  activeOpacity={0.9}
                  onPress={() => openProductDetail(router, {
                    id: item.id,
                    name: item.name,
                    price: item.price,
                    image_url: item.image_url,
                    shop_name: item.shop_name,
                  })}
                  style={{ position: 'relative', width: '100%', height: CARD_WIDTH }}
                >
                  <Image source={{ uri: item.image_url }} style={{ width: '100%', height: '100%' }} resizeMode="cover" />

                  {/* Shop Badge (Mall / Star) */}
                  <View style={{ position: 'absolute', top: 6, left: 6 }}>
                    {item.shop_badge === 'mall' ? (
                      <View style={{ backgroundColor: '#1B5E20', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 3 }}>
                        <Text style={{ color: '#fff', fontSize: 9.5, fontWeight: '400' }}>ทางการ</Text>
                      </View>
                    ) : (
                      <View style={{ backgroundColor: '#2E7D32', paddingHorizontal: 6, paddingVertical: 2, borderRadius: 3 }}>
                        <Text style={{ color: '#fff', fontSize: 9.5, fontWeight: '400' }}>แนะนำ</Text>
                      </View>
                    )}
                  </View>

                  {/* Discount Tag */}
                  {item.discount_percent ? (
                    <View style={{
                      position: 'absolute',
                      top: 6,
                      right: 6,
                      backgroundColor: '#2E7D32',
                      paddingHorizontal: 5,
                      paddingVertical: 1.5,
                      borderRadius: 3,
                    }}>
                      <Text style={{ color: '#ffffff', fontSize: 9.5, fontWeight: '500' }}>
                        -{item.discount_percent}%
                      </Text>
                    </View>
                  ) : null}

                  {/* Multi-image indicator dot if product has multiple images */}
                  {item.images && item.images.length > 1 ? (
                    <View style={{
                      position: 'absolute',
                      bottom: 6,
                      right: 6,
                      backgroundColor: 'rgba(27,94,32,0.75)',
                      paddingHorizontal: 5,
                      paddingVertical: 2,
                      borderRadius: 4,
                    }}>
                      <Text style={{ color: '#fff', fontSize: 9, fontWeight: '300' }}>
                        📷 {item.images.length}
                      </Text>
                    </View>
                  ) : null}
                </TouchableOpacity>

                {/* Product Detail Content */}
                <View style={{ padding: 10 }}>
                  <Text
                    style={{ fontSize: 13, color: '#1B5E20', lineHeight: 18, height: 36, fontWeight: '400' }}
                    numberOfLines={2}
                  >
                    {item.name}
                  </Text>

                  {/* Shop Name */}
                  <Text style={{ fontSize: 10.5, color: '#68886A', marginTop: 4, fontWeight: '300' }} numberOfLines={1}>
                    {item.shop_name}
                  </Text>

                  {/* Price & Sold Count */}
                  <View style={{ flexDirection: 'row', alignItems: 'baseline', marginTop: 6, gap: 6 }}>
                    <Text style={{ fontSize: 16, color: '#2E7D32', fontWeight: '500' }}>
                      ฿{item.price.toLocaleString()}
                    </Text>
                    {item.original_price ? (
                      <Text style={{ fontSize: 11, color: '#9EBA9F', textDecorationLine: 'line-through', fontWeight: '300' }}>
                        ฿{item.original_price.toLocaleString()}
                      </Text>
                    ) : null}
                  </View>

                  <View style={{ flexDirection: 'row', alignItems: 'center', justifyContent: 'space-between', marginTop: 6 }}>
                    <Text style={{ fontSize: 10.5, color: '#5C7A5E', fontWeight: '300' }}>
                      ขายแล้ว {item.sold_count} ชิ้น
                    </Text>

                    {/* Quick Add / Buy Button */}
                    <TouchableOpacity
                      onPress={() => handleOpenSheet(item)}
                      style={{
                        backgroundColor: '#E8F5E9',
                        width: 28,
                        height: 28,
                        borderRadius: 14,
                        alignItems: 'center',
                        justifyContent: 'center',
                        borderWidth: 1,
                        borderColor: '#2E7D32',
                      }}
                    >
                      <FontAwesome name="cart-plus" size={13} color="#2E7D32" />
                    </TouchableOpacity>
                  </View>
                </View>
            ))}
          </View>
        </View>
      </ScrollView>

      {/* Slide-Up Purchase Sheet (Buy Now & Add to Cart) */}
      <ProductSlideSheet
        visible={sheetVisible}
        product={selectedProductForSheet}
        onClose={() => setSheetVisible(false)}
        onAddToCart={handleAddToCart}
        onBuyNow={handleBuyNow}
        onViewDetail={(p) => {
          setSheetVisible(false);
          openProductDetail(router, {
            id: p.id,
            name: p.name,
            price: p.price,
            image_url: p.image_url,
            shop_name: p.shop_name,
          });
        }}
      />

      <BottomNavigation />
    </View>
  );
}
