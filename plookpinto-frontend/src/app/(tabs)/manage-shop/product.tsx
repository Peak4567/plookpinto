import { FontAwesome } from '@expo/vector-icons';
import { useLocalSearchParams, useRouter } from 'expo-router';
import React, { useCallback, useEffect, useRef, useState } from 'react';
import {
  ActivityIndicator,
  Alert,
  Dimensions,
  Image,
  ScrollView,
  Text,
  TouchableOpacity,
  View,
} from 'react-native';
import { ReviewList } from '../../../components/ReviewList';
import { StarRating } from '../../../components/StarRating';
import PurchaseModal from '../../../components/PurchaseModal';
import { useCart } from '../../../context/CartContext';
import { getProductReviews, type ReviewItem, type ReviewSummary } from '../../../lib/api/reviews';
import { toThaiMessage } from '../../../lib/errors';
import { supabase } from '../../../lib/supabase';
import { firstParam } from '../../../lib/validate';

type AddToCartResult = { addedQty: number; blocked: boolean };

const SCREEN_WIDTH = Dimensions.get('window').width;

interface ProductData {
  id: number;
  name: string;
  price: number;
  image_url: string | null;
  shop_name: string | null;
  stock?: number;
}

const APPROVED_STATUS = 'อนุมัติ';
const REVIEW_PAGE_SIZE = 10;

export default function ProductDetailScreen() {
  const router = useRouter();
  const rawParams = useLocalSearchParams<{
    id: string | string[];
    name: string | string[];
    price: string | string[];
    image_url: string | string[];
    shop_name: string | string[];
  }>();
  const { items: cartItems, addItem } = useCart();

  const id = firstParam(rawParams.id);
  const paramName = firstParam(rawParams.name);
  const paramPrice = firstParam(rawParams.price);
  const paramImage = firstParam(rawParams.image_url);
  const paramShopName = firstParam(rawParams.shop_name);

  const buildParamProduct = (): ProductData | null =>
    paramName && paramPrice
      ? {
          id: Number(id) || 0,
          name: paramName,
          price: Number(paramPrice) || 0,
          image_url: paramImage || null,
          shop_name: paramShopName || null,
        }
      : null;

  const [qty, setQty] = useState(1);
  const [liked, setLiked] = useState(false);
  const [product, setProduct] = useState<ProductData | null>(buildParamProduct());
  const [isPurchaseModalOpen, setIsPurchaseModalOpen] = useState(false);
  const [isLoading, setIsLoading] = useState(!product);
  const [notFound, setNotFound] = useState(!product && !id);
  // true only once a fresh row for the CURRENT id has been successfully fetched.
  // Stock/status are unknown until then, so add-to-cart must stay disabled.
  const [freshLoaded, setFreshLoaded] = useState(false);
  const [fetchFailed, setFetchFailed] = useState(false);
  const [retryKey, setRetryKey] = useState(0);

  useEffect(() => {
    // Reset to the params for the (possibly new) id so a stale product from a
    // previous id never lingers while the fresh fetch is in flight.
    const paramProduct = buildParamProduct();
    setProduct(paramProduct);
    setNotFound(!paramProduct && !id);
    setFreshLoaded(false);
    setFetchFailed(false);

    if (!id) {
      setIsLoading(false);
      return;
    }

    let isActive = true;
    setIsLoading(!paramProduct);

    (async () => {
      const { data, error } = await supabase
        .from('v_products_with_shop')
        .select('id, name, price, image_url, shop_name, stock, status')
        .eq('id', id)
        .maybeSingle();

      if (!isActive) return;

      if (!isActive) return;

      let pData: any = data;
      if (!pData) {
        const { data: fallbackData } = await supabase
          .from('products')
          .select('id, name, price, image_url, stock, status')
          .eq('id', id)
          .maybeSingle();
        if (fallbackData) {
          pData = { ...fallbackData, shop_name: paramShopName || 'ร้านค้า' };
        }
      }

      if (!pData) {
        setNotFound(true);
      } else {
        setProduct({
          id: pData.id,
          name: pData.name,
          price: Number(pData.price),
          image_url: pData.image_url,
          shop_name: pData.shop_name,
          stock: pData.stock ?? 100,
        });
        setNotFound(false);
        setFreshLoaded(true);
      }
      setIsLoading(false);
    })();

    return () => {
      isActive = false;
    };
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [id, retryKey]);

  // Reviews for this product (get_product_reviews). Declared before the early returns below.
  const reviewProductId = Number(id) > 0 ? Number(id) : null;
  const [reviewSummary, setReviewSummary] = useState<ReviewSummary | null>(null);
  const [reviewItems, setReviewItems] = useState<ReviewItem[]>([]);
  const [reviewsLoading, setReviewsLoading] = useState(false);
  const [reviewsLoadingMore, setReviewsLoadingMore] = useState(false);
  const [reviewsError, setReviewsError] = useState(false);
  const [reviewsHasMore, setReviewsHasMore] = useState(false);
  // Latest-request guard: a slow page for a previous product/offset never overwrites newer data.
  const reviewsReqRef = useRef(0);

  const loadReviews = useCallback(async (productId: number, offset: number) => {
    const reqId = ++reviewsReqRef.current;
    const isFirstPage = offset === 0;
    if (isFirstPage) {
      setReviewsLoading(true);
      setReviewsError(false);
    } else {
      setReviewsLoadingMore(true);
    }
    try {
      const res = await getProductReviews({ p_product_id: productId, p_limit: REVIEW_PAGE_SIZE, p_offset: offset });
      if (reqId !== reviewsReqRef.current) return;
      setReviewSummary(res.summary);
      setReviewItems((prev) => (isFirstPage ? res.items : [...prev, ...res.items]));
      setReviewsHasMore(res.items.length === REVIEW_PAGE_SIZE);
    } catch (err) {
      if (reqId !== reviewsReqRef.current) return;
      // First-page failure replaces the list with a retry state; a failed "load more" keeps the
      // items already shown and leaves the "ดูรีวิวเพิ่มเติม" button for another try.
      if (isFirstPage) setReviewsError(true);
      console.error('โหลดรีวิวสินค้าไม่สำเร็จ:', toThaiMessage(err));
    } finally {
      if (reqId === reviewsReqRef.current) {
        setReviewsLoading(false);
        setReviewsLoadingMore(false);
      }
    }
  }, []);

  useEffect(() => {
    setReviewSummary(null);
    setReviewItems([]);
    setReviewsHasMore(false);
    if (reviewProductId === null) {
      setReviewsLoading(false);
      return;
    }
    void loadReviews(reviewProductId, 0);
  }, [reviewProductId, loadReviews]);

  if (isLoading && !product) {
    return (
      <View className="flex-1 bg-white items-center justify-center">
        <ActivityIndicator size="small" color="#5b8c4d" />
      </View>
    );
  }

  if (notFound || !product) {
    return (
      <View className="flex-1 bg-white items-center justify-center px-8">
        <FontAwesome name="exclamation-circle" size={40} color="#cbd5e1" />
        <Text className="font-ibm-bold text-slate-500 text-sm mt-4 text-center">ไม่พบสินค้า</Text>
        <TouchableOpacity onPress={() => router.back()} className="mt-5 bg-[#5b8c4d] px-6 py-2.5 rounded-xl">
          <Text className="font-ibm-bold text-white text-sm">กลับ</Text>
        </TouchableOpacity>
      </View>
    );
  }

  const price = product.price;
  const stock = typeof product.stock === 'number' ? product.stock : undefined;
  const isOutOfStock = typeof stock === 'number' && stock <= 0;
  // While the fresh row hasn't loaded (still loading or last fetch failed),
  // stock/status are unknown — block adding to cart entirely.
  const actionsDisabled = !freshLoaded || isOutOfStock;

  const handleAddToCart = (): AddToCartResult => {
    if (!freshLoaded) {
      Alert.alert('กำลังโหลดข้อมูลสินค้า', 'กรุณารอสักครู่แล้วลองใหม่');
      return { addedQty: 0, blocked: true };
    }

    if (typeof stock === 'number' && stock <= 0) {
      Alert.alert('สินค้าหมด', 'ขออภัย สินค้านี้หมดสต็อกแล้ว');
      return { addedQty: 0, blocked: true };
    }

    if (typeof stock === 'number') {
      const alreadyInCart = cartItems.find((i) => i.product_id === product.id)?.qty ?? 0;
      const available = stock - alreadyInCart;
      if (qty > available) {
        Alert.alert(
          'สินค้าในสต็อกไม่พอ',
          available > 0
            ? `สินค้าในสต็อกไม่พอ (เพิ่มได้อีก ${available} ชิ้น)`
            : 'คุณเพิ่มสินค้านี้ในตะกร้าครบจำนวนสต็อกที่มีแล้ว'
        );
        return { addedQty: 0, blocked: true };
      }
    }

    let addedQty = 0;
    for (let i = 0; i < qty; i++) {
      const ok = addItem({
        product_id: product.id,
        name: product.name,
        price: product.price,
        image_url: product.image_url,
        maxQty: stock,
      });
      if (!ok) break;
      addedQty++;
    }
    return { addedQty, blocked: false };
  };

  return (
    <View className="flex-1 bg-white">
      <ScrollView showsVerticalScrollIndicator={false} contentContainerStyle={{ paddingBottom: 120 }}>

        {/* ── Product Image ── */}
        <View style={{ position: 'relative' }}>
          {product.image_url ? (
            <Image
              source={{ uri: product.image_url }}
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
              resizeMode="cover"
              className="bg-slate-100"
            />
          ) : (
            <View
              style={{ width: SCREEN_WIDTH, height: SCREEN_WIDTH }}
              className="bg-slate-100 items-center justify-center"
            >
              <FontAwesome name="image" size={36} color="#b1c2a3" />
            </View>
          )}
          {/* Back */}
          <TouchableOpacity
            onPress={() => router.back()}
            style={{
              position: 'absolute', top: 48, left: 16,
              backgroundColor: 'rgba(0,0,0,0.3)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <FontAwesome name="arrow-left" size={15} color="#fff" />
          </TouchableOpacity>
          {/* Like */}
          <TouchableOpacity
            onPress={() => setLiked((l) => !l)}
            style={{
              position: 'absolute', top: 48, right: 16,
              backgroundColor: 'rgba(0,0,0,0.3)',
              width: 34, height: 34, borderRadius: 17,
              alignItems: 'center', justifyContent: 'center',
            }}
          >
            <FontAwesome
              name={liked ? 'heart' : 'heart-o'}
              size={15}
              color={liked ? '#ef4444' : '#fff'}
            />
          </TouchableOpacity>
        </View>

        {/* ── Product Info ── */}
        <View className="px-4 pt-4 pb-3 bg-white">
          <Text className="font-ibm-bold text-slate-800 text-lg leading-6">{product.name}</Text>

          <View className="flex-row items-center justify-between mt-2">
            <Text className="font-ibm-bold text-[#5b8c4d] text-2xl">
              ฿{price.toLocaleString()}
            </Text>
            {reviewSummary && reviewSummary.count > 0 && reviewSummary.avg_rating !== null ? (
              <View className="flex-row items-center" style={{ gap: 4 }}>
                <StarRating value={reviewSummary.avg_rating} size={12} />
                <Text className="font-ibm-bold text-xs text-slate-700">{reviewSummary.avg_rating.toFixed(1)}</Text>
                <Text className="font-ibm text-slate-400 text-xs">({reviewSummary.count} รีวิว)</Text>
              </View>
            ) : (
              <Text className="font-ibm text-slate-400 text-xs">ยังไม่มีรีวิว</Text>
            )}
          </View>

          {/* Tags */}
          <View className="flex-row mt-3" style={{ gap: 6 }}>
            {['ออร์แกนิก', 'ส่งฟรี', 'สินค้าสด'].map((tag) => (
              <View key={tag} className="bg-[#f5f5f5] rounded-full px-3 py-1">
                <Text className="font-ibm text-slate-500 text-[10px]">{tag}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="h-2 bg-[#f5f5f5]" />

        {/* ── Shop ── */}
        <TouchableOpacity
          onPress={() => router.back()}
          className="bg-white px-4 py-3 flex-row items-center"
        >
          <View className="w-9 h-9 rounded-full bg-[#eaf4e2] items-center justify-center mr-3">
            <Text style={{ fontSize: 16 }}>🌱</Text>
          </View>
          <View className="flex-1">
            <Text className="font-ibm-bold text-slate-700 text-sm">{product.shop_name ?? 'ร้านค้า'}</Text>
          </View>
          <FontAwesome name="chevron-right" size={12} color="#94a3b8" />
        </TouchableOpacity>

        <View className="h-2 bg-[#f5f5f5]" />

        {/* ── Description ── */}
        <View className="bg-white px-4 py-4">
          <Text className="font-ibm-bold text-slate-800 text-sm mb-2">รายละเอียดสินค้า</Text>
          <Text className="font-ibm text-slate-500 text-sm leading-6">
            สินค้าเกษตรคุณภาพสูงจากร้านปลูกปิ่นโต คัดสรรจากเกษตรกรออร์แกนิกโดยตรง
            ปลอดสารพิษ ปลอดภัยสำหรับทุกคนในครอบครัว ส่งตรงถึงบ้านภายใน 1–2 วัน
          </Text>

          <View className="mt-4" style={{ gap: 8 }}>
            {[
              { icon: 'leaf',       text: 'ปลอดสารพิษ 100%' },
              { icon: 'truck',      text: 'จัดส่งภายใน 1–2 วัน' },
              { icon: 'refresh',    text: 'คืนสินค้าได้ภายใน 7 วัน' },
              { icon: 'check-circle', text: 'รับประกันความสด' },
            ].map((item) => (
              <View key={item.text} className="flex-row items-center">
                <FontAwesome name={item.icon as any} size={13} color="#5b8c4d" />
                <Text className="font-ibm text-slate-500 text-sm ml-3">{item.text}</Text>
              </View>
            ))}
          </View>
        </View>

        <View className="h-2 bg-[#f5f5f5]" />

        {/* ── Reviews ── */}
        <View className="bg-[#f8f9fa] px-4 py-4">
          <Text className="font-ibm-bold text-slate-800 text-sm mb-3">รีวิวจากผู้ซื้อ</Text>
          <ReviewList
            summary={reviewSummary}
            items={reviewItems}
            loading={reviewsLoading}
            loadingMore={reviewsLoadingMore}
            hasMore={reviewsHasMore}
            error={reviewsError}
            onRetry={() => {
              if (reviewProductId !== null) void loadReviews(reviewProductId, reviewItems.length);
            }}
            onLoadMore={() => {
              if (reviewProductId !== null) void loadReviews(reviewProductId, reviewItems.length);
            }}
          />
        </View>

        {/* ── Quantity ── */}
        <View className="bg-white px-4 py-4 flex-row items-center justify-between">
          <Text className="font-ibm-bold text-slate-700 text-sm">จำนวน</Text>
          <View className="flex-row items-center" style={{ gap: 16 }}>
            <TouchableOpacity
              onPress={() => setQty((q) => Math.max(1, q - 1))}
              className="w-8 h-8 rounded-full bg-[#f5f5f5] items-center justify-center"
            >
              <FontAwesome name="minus" size={11} color="#475569" />
            </TouchableOpacity>
            <Text className="font-ibm-bold text-slate-800 text-base w-6 text-center">{qty}</Text>
            <TouchableOpacity
              onPress={() => setQty((q) => q + 1)}
              className="w-8 h-8 rounded-full bg-[#f5f5f5] items-center justify-center"
            >
              <FontAwesome name="plus" size={11} color="#5b8c4d" />
            </TouchableOpacity>
          </View>
        </View>

      </ScrollView>

      {/* ── Bottom Action ── */}
      <View
        className="bg-white px-4 pt-3 pb-8"
        style={{ borderTopWidth: 1, borderTopColor: '#f0f0f0' }}
      >
        {fetchFailed && (
          <TouchableOpacity
            onPress={() => setRetryKey((k) => k + 1)}
            className="mb-2 items-center"
          >
            <Text className="font-ibm text-red-500 text-xs">
              โหลดข้อมูลสินค้าไม่สำเร็จ — ลองใหม่
            </Text>
          </TouchableOpacity>
        )}
        <View className="flex-row" style={{ gap: 10 }}>
          <TouchableOpacity
            className="flex-1 py-3 rounded-xl bg-[#f5f5f5] items-center"
            disabled={actionsDisabled}
            style={actionsDisabled ? { opacity: 0.5 } : undefined}
            onPress={() => {
              const { addedQty } = handleAddToCart();
              if (addedQty > 0) {
                Alert.alert('เพิ่มลงตะกร้าแล้ว', `${product.name} x${addedQty}`);
              }
            }}
          >
            <Text className="font-ibm-bold text-[#5b8c4d] text-sm">
              {isOutOfStock ? 'สินค้าหมด' : 'เพิ่มลงตะกร้า'}
            </Text>
          </TouchableOpacity>
          <TouchableOpacity
            className="flex-1 py-3 rounded-xl bg-[#5b8c4d] items-center"
            disabled={actionsDisabled}
            style={actionsDisabled ? { opacity: 0.5 } : undefined}
            onPress={() => {
              setIsPurchaseModalOpen(true);
            }}
          >
            <Text className="font-ibm-bold text-white text-sm">
              {isOutOfStock ? 'สินค้าหมด' : 'ซื้อเลย'}
            </Text>
          </TouchableOpacity>
        </View>
      </View>

      {/* Buy Product Direct Modal */}
      {product && (
        <PurchaseModal
          visible={isPurchaseModalOpen}
          product={{
            id: product.id,
            name: product.name,
            price: product.price,
            image_url: product.image_url,
            shop_name: product.shop_name || 'ร้านค้า PlookPinto',
            stock: product.stock,
          }}
          initialQty={qty}
          onClose={() => setIsPurchaseModalOpen(false)}
          onSuccess={() => {
            setIsPurchaseModalOpen(false);
          }}
        />
      )}
    </View>
  );
}
