import { useRouter } from 'expo-router';
import React, { useEffect, useMemo, useRef, useState } from 'react';
import { Dimensions, ScrollView, View } from 'react-native';
import BottomNavigation from '../../../components/BottomNavigation';
import Header from '../../../components/Header';
import ProductSlideSheet from '../../../components/ProductSlideSheet';
import {
  CategoryCircle,
  EmptyState,
  IconShortcut,
  ProductCard,
  PromoTile,
  Screen,
  SectionHeader,
  Skeleton,
  TabBar,
} from '../../../components/ui';
import { useInbox } from '../../../context/InboxContext';
import { listProducts } from '../../../lib/api/products';
import { getShopRatings } from '../../../lib/api/reviews';
import { openProductDetail } from '../../../lib/navigation';
import { getPublicSettings } from '../../../lib/settings';
import { supabase } from '../../../lib/supabase';

const SCREEN_WIDTH = Dimensions.get('window').width;
const GRID_GAP = 10;
const GRID_PADDING = 16;
const CARD_WIDTH = (SCREEN_WIDTH - GRID_PADDING * 2 - GRID_GAP) / 2;
const PROMO_GAP = 10;
const PROMO_WIDE_WIDTH = SCREEN_WIDTH - GRID_PADDING * 2 - PROMO_GAP * 2 - 120;
const PROMO_NARROW_WIDTH = 120;
const ALL_CATEGORY = 'ทั้งหมด';
const MAX_RECOMMENDED = 10;

interface Product {
  id: number;
  name: string;
  shop_name: string;
  shop_id: number | null;
  price: number;
  image_url: string | null;
  stock: number | null;
  sold: number | null;
}

interface ShopRatingInfo {
  avg: number | null;
  count: number;
}

interface Shop {
  id: number;
  shop_name: string;
  category: string | null;
  description: string | null;
}

interface Ad {
  id: number;
  image_url: string;
}

export default function HomeScreen() {
  const router = useRouter();
  const { unreadCount } = useInbox();
  const [products, setProducts] = useState<Product[]>([]);
  const [recommended, setRecommended] = useState<Product[]>([]);
  const [shops, setShops] = useState<Shop[]>([]);
  const [shopsLoaded, setShopsLoaded] = useState(false);
  const [shopRatings, setShopRatings] = useState<Record<number, ShopRatingInfo>>({});
  const [selectedCategory, setSelectedCategory] = useState(ALL_CATEGORY);
  const [aiEnabled, setAiEnabled] = useState(false);
  const [loading, setLoading] = useState(true);
  const [ads, setAds] = useState<Ad[]>([]);
  const [adsLoading, setAdsLoading] = useState(true);
  const [sheetProduct, setSheetProduct] = useState<Product | null>(null);
  const [sheetVisible, setSheetVisible] = useState(false);
  const productsReqRef = useRef(0);
  const recommendedSetRef = useRef(false);

  useEffect(() => {
    getPublicSettings()
      .then((s) => setAiEnabled(!!s?.ai_chat_enabled))
      .catch(() => setAiEnabled(false));

    // `home_banners` has no click-through target yet: the promo row is display-only, hidden entirely
    // when there is nothing active to show.
    (async () => {
      try {
        const { data, error } = await supabase
          .from('home_banners')
          .select('id, image_url')
          .eq('is_active', true);
        if (!error && Array.isArray(data)) setAds(data as Ad[]);
      } catch {
        // no banners: the promo row is simply hidden
      } finally {
        setAdsLoading(false);
      }
    })();

    // Approved shops are publicly readable (RLS); the list drives the category circles and still
    // backs the per-product shop rating shown on each ProductCard.
    (async () => {
      try {
        const { data, error } = await supabase
          .from('shops')
          .select('id, shop_name, category, description')
          .eq('status', 'approved')
          .limit(100);
        if (!error && Array.isArray(data)) {
          const rows = data as unknown as Shop[];
          setShops(rows);
          getShopRatings(rows.map((s) => s.id))
            .then((list) => {
              const next: Record<number, ShopRatingInfo> = {};
              for (const r of list) next[r.shop_id] = { avg: r.avg_rating, count: r.count };
              setShopRatings(next);
            })
            .catch(() => setShopRatings({}));
        }
      } catch {
        // category circles stay hidden
      } finally {
        setShopsLoaded(true);
      }
    })();
  }, []);

  const categories = useMemo(() => {
    const set = new Set<string>();
    for (const s of shops) {
      const c = s.category?.trim();
      if (c) set.add(c);
    }
    return [ALL_CATEGORY, ...Array.from(set)];
  }, [shops]);

  useEffect(() => {
    if (!shopsLoaded) return;
    const reqId = ++productsReqRef.current;
    setLoading(true);
    (async () => {
      try {
        const shopIds =
          selectedCategory === ALL_CATEGORY
            ? null
            : shops.filter((s) => s.category?.trim() === selectedCategory).map((s) => s.id);
        const { data, error } = await listProducts({
          columns: ['id', 'name', 'price', 'image_url', 'sold', 'stock', 'shop_name', 'shop_id'],
          shopIds,
          shops,
          orderByPopularity: true,
          limit: 20,
        });
        if (reqId !== productsReqRef.current) return;
        const rows = !error && data ? (data as unknown as Product[]) : [];
        setProducts(rows);
        // Seed "สินค้าแนะนำ" once from the first (unfiltered) popularity-ordered load, so switching
        // category chips afterwards doesn't need another request just for the recommended rail.
        if (!recommendedSetRef.current && selectedCategory === ALL_CATEGORY) {
          recommendedSetRef.current = true;
          setRecommended(rows.slice(0, MAX_RECOMMENDED));
        }
      } catch {
        if (reqId === productsReqRef.current) setProducts([]);
      } finally {
        if (reqId === productsReqRef.current) setLoading(false);
      }
    })();
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [shopsLoaded, selectedCategory]);

  const tabItems = useMemo(() => categories.map((c) => ({ key: c, label: c })), [categories]);

  const ratingFor = (shopId: number | null) => (shopId != null ? shopRatings[shopId] : undefined);

  const leftColumn: Product[] = [];
  const rightColumn: Product[] = [];
  products.forEach((p, i) => (i % 2 === 0 ? leftColumn : rightColumn).push(p));

  const renderProductCard = (item: Product) => {
    const r = ratingFor(item.shop_id);
    const hasRating = !!r && r.count > 0 && r.avg !== null;
    return (
      <View key={item.id} style={{ marginBottom: GRID_GAP }}>
        <ProductCard
          variant="grid"
          name={item.name}
          imageUrl={item.image_url}
          price={Number(item.price) || 0}
          shopName={item.shop_name}
          rating={hasRating ? r!.avg : undefined}
          ratingCount={hasRating ? r!.count : undefined}
          sold={item.sold}
          stock={item.stock}
          onPress={() => openProductDetail(router, item)}
          onAddToCart={() => {
            setSheetProduct(item);
            setSheetVisible(true);
          }}
        />
      </View>
    );
  };

  return (
    <Screen background="page" scroll={false} edges={['left', 'right']}>
      <ScrollView
        style={{ flex: 1 }}
        showsVerticalScrollIndicator={false}
        stickyHeaderIndices={[2]}
        contentContainerStyle={{ paddingBottom: 24 }}
      >
        {/* ── Header + quick shortcuts (shares the header's gradient background) ── */}
        <Header
          footer={
            <View className="flex-row justify-around px-2 pb-3" style={{ gap: 4 }}>
              <IconShortcut icon="receipt-outline" label="คำสั่งซื้อ" onPress={() => router.push('/history')} />
              <IconShortcut icon="pricetags-outline" label="คูปอง" onPress={() => router.push('/coupons')} />
              <IconShortcut
                icon="notifications-outline"
                label="แจ้งเตือน"
                count={unreadCount}
                onPress={() => router.push('/notification')}
              />
              <IconShortcut icon="play-circle-outline" label="วิดีโอ" onPress={() => router.push('/video')} />
              <IconShortcut icon="megaphone-outline" label="โปรโมชั่น" onPress={() => router.push('/promotions')} />
              {aiEnabled && (
                <IconShortcut
                  icon="sparkles-outline"
                  label="ถาม AI"
                  accessibilityLabel="ถามผู้ช่วย AI ซื้อของ"
                  onPress={() => router.push('/ai-chat')}
                />
              )}
            </View>
          }
        />

        {/* ── White content: promo tiles + category circles + recommended rail ── */}
        <View className="bg-page">
          {!adsLoading && ads.length > 0 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="pt-3"
              contentContainerStyle={{ paddingHorizontal: GRID_PADDING, gap: PROMO_GAP }}
            >
              {ads.map((ad, i) => (
                <PromoTile
                  key={ad.id}
                  imageUrl={ad.image_url}
                  width={i === 0 ? PROMO_WIDE_WIDTH : PROMO_NARROW_WIDTH}
                />
              ))}
            </ScrollView>
          )}

          {categories.length > 1 && (
            <ScrollView
              horizontal
              showsHorizontalScrollIndicator={false}
              className="pt-4"
              contentContainerStyle={{ paddingHorizontal: GRID_PADDING, gap: 14 }}
            >
              {categories
                .filter((c) => c !== ALL_CATEGORY)
                .map((cat) => (
                  <CategoryCircle
                    key={cat}
                    label={cat}
                    selected={selectedCategory === cat}
                    onPress={() => setSelectedCategory(cat)}
                  />
                ))}
            </ScrollView>
          )}

          {recommended.length > 0 && (
            <View className="pt-4 pb-1">
              <SectionHeader title="แนะนำผักสด" />
              <ScrollView
                horizontal
                showsHorizontalScrollIndicator={false}
                contentContainerStyle={{ paddingHorizontal: GRID_PADDING, gap: 10 }}
              >
                {recommended.map((item) => {
                  const r = ratingFor(item.shop_id);
                  const hasRating = !!r && r.count > 0 && r.avg !== null;
                  return (
                    <ProductCard
                      key={item.id}
                      variant="rail"
                      name={item.name}
                      imageUrl={item.image_url}
                      price={Number(item.price) || 0}
                      shopName={item.shop_name}
                      rating={hasRating ? r!.avg : undefined}
                      ratingCount={hasRating ? r!.count : undefined}
                      sold={item.sold}
                      stock={item.stock}
                      onPress={() => openProductDetail(router, item)}
                      onAddToCart={() => {
                        setSheetProduct(item);
                        setSheetVisible(true);
                      }}
                    />
                  );
                })}
              </ScrollView>
            </View>
          )}
        </View>

        {/* ── Sticky category tabs ── */}
        {/* Always render one child here so stickyHeaderIndices={[2]} keeps pointing at the tabs. */}
        <View>
          {tabItems.length > 1 && (
            <TabBar items={tabItems} selectedKey={selectedCategory} onSelect={setSelectedCategory} />
          )}
        </View>

        {/* ── Product grid ── */}
        <View className="bg-page pt-3" style={{ paddingHorizontal: GRID_PADDING }}>
          {loading ? (
            <View className="flex-row" style={{ gap: GRID_GAP }}>
              {[0, 1].map((col) => (
                <View key={col} style={{ width: CARD_WIDTH, gap: GRID_GAP }}>
                  <Skeleton height={CARD_WIDTH} borderRadius={8} />
                  <Skeleton height={CARD_WIDTH} borderRadius={8} />
                </View>
              ))}
            </View>
          ) : products.length === 0 ? (
            <EmptyState icon="leaf-outline" title="ยังไม่มีสินค้าในหมวดนี้" />
          ) : (
            <View className="flex-row" style={{ gap: GRID_GAP, paddingBottom: 16 }}>
              <View style={{ width: CARD_WIDTH }}>{leftColumn.map(renderProductCard)}</View>
              <View style={{ width: CARD_WIDTH }}>{rightColumn.map(renderProductCard)}</View>
            </View>
          )}
        </View>
      </ScrollView>

      <ProductSlideSheet
        visible={sheetVisible}
        product={sheetProduct}
        onClose={() => setSheetVisible(false)}
      />

      <BottomNavigation />
    </Screen>
  );
}
