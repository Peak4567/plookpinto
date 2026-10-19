/**
 * ==============================================================================
 * 🌱 PlookPinto (ปลูกปิ่นโต) - Products & Multi-Store Management Store
 * ==============================================================================
 * จัดการข้อมูลสินค้า ร้านปลูกปิ่นโต (Official Store), ร้านเกษตรวัยเยา,
 * การตัดสต็อกสินค้า (Inventory Deduction) และรูปภาพหลายภาพ (Multi-image Gallery)
 */

export interface ProductItem {
  id: number;
  name: string;
  shop_name: string;
  shop_id: number;
  shop_badge?: 'mall' | 'star' | 'regular';
  price: number;
  original_price?: number;
  discount_percent?: number;
  stock: number;
  sold_count: number;
  rating: number;
  review_count: number;
  image_url: string;
  images: string[];
  description: string;
  category: string;
  origin: string;
  is_organic: boolean;
}

export interface ShopItem {
  id: number;
  name: string;
  badge: 'mall' | 'star' | 'regular';
  badge_label: string;
  avatar: string;
  rating: number;
  follower_count: number;
  product_count: number;
  description: string;
  location: string;
}

export const SHOPS: ShopItem[] = [
  {
    id: 1,
    name: 'ร้านปลูกปิ่นโต (Official Store)',
    badge: 'mall',
    badge_label: 'Plook Mall',
    avatar: 'https://images.unsplash.com/photo-1542838132-92c53300491e?w=200&q=80',
    rating: 4.9,
    follower_count: 14200,
    product_count: 24,
    description: 'ร้านค้าทางการของแอปพลิเคชันปลูกปิ่นโต จำหน่ายผลผลิตอินทรีย์คัดเกรดพรีเมียมจากเครือข่ายเกษตรกรทั่วประเทศ ส่งตรงถึงบ้านคุณ',
    location: 'ศูนย์กระจายสินค้ากรุงเทพฯ และปริมณฑล',
  },
  {
    id: 2,
    name: 'ร้านเกษตรวัยเยา',
    badge: 'star',
    badge_label: 'ร้านแนะนำ',
    avatar: 'https://images.unsplash.com/photo-1500937386664-56d1dfef3854?w=200&q=80',
    rating: 4.8,
    follower_count: 8900,
    product_count: 16,
    description: 'ผลผลิตเกษตรปลอดภัยจากกลุ่มคนรุ่นใหม่ ใช้เทคโนโลยี Smart Farm ทันสมัย ได้ผลผลิตหวานกรอบ สะอาด ปลอดสารพิษ 100%',
    location: 'อ.มวกเหล็ก จ.สระบุรี',
  },
  {
    id: 3,
    name: 'สวนผักอินทรีย์คุณตา',
    badge: 'regular',
    badge_label: 'เกษตรกรชุมชน',
    avatar: 'https://images.unsplash.com/photo-1416879595882-3373a0480b5b?w=200&q=80',
    rating: 4.7,
    follower_count: 3400,
    product_count: 12,
    description: 'สวนผักพื้นบ้าน ปลูกด้วยวิถีธรรมชาติ ใช้น้ำหมักชีวภาพ ไร้สารเคมีทุกขั้นตอน',
    location: 'จ.นครปฐม',
  },
];

export const INITIAL_PRODUCTS: ProductItem[] = [
  // สินค้าของ "ร้านปลูกปิ่นโต" (Official Store)
  {
    id: 101,
    name: 'ชุดปิ่นโตผักสลัด 5 สี ออร์แกนิกเกรดพรีเมียม (เซ็ต 1 สัปดาห์)',
    shop_name: 'ร้านปลูกปิ่นโต (Official Store)',
    shop_id: 1,
    shop_badge: 'mall',
    price: 249,
    original_price: 320,
    discount_percent: 22,
    stock: 45,
    sold_count: 1240,
    rating: 4.9,
    review_count: 312,
    image_url: 'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1540420773420-3366772f4999?w=800&q=80',
      'https://images.unsplash.com/photo-1512621776951-a57141f2eefd?w=800&q=80',
      'https://images.unsplash.com/photo-1556801712-76c8eb07bbc9?w=800&q=80',
      'https://images.unsplash.com/photo-1506484381205-f7945653044d?w=800&q=80',
    ],
    description: 'ชุดผักสลัดคัดพิเศษ ประกอบด้วย กรีนโอ๊ค เรดโอ๊ค คอส ฟิลเลย์ และกะหล่ำปลีม่วง เก็บสดเช้าวันส่ง แพ็กสุญญากาศส่งตรงจากแปลงปลูกปิ่นโต กรอบ อร่อย ปลอดภัย 100%',
    category: 'ผัก',
    origin: 'ฟาร์มปลูกปิ่นโต โคราช',
    is_organic: true,
  },
  {
    id: 102,
    name: 'ข้าวกล้องหอมมะลิก้องฟ้า ปลูกปิ่นโต ขัดสีสดใหม่ (ถุง 5 กก.)',
    shop_name: 'ร้านปลูกปิ่นโต (Official Store)',
    shop_id: 1,
    shop_badge: 'mall',
    price: 280,
    original_price: 350,
    discount_percent: 20,
    stock: 60,
    sold_count: 890,
    rating: 4.9,
    review_count: 185,
    image_url: 'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1586201375761-83865001e31c?w=800&q=80',
      'https://images.unsplash.com/photo-1536304993881-ff6e9eefa2a6?w=800&q=80',
    ],
    description: 'ข้าวกล้องหอมมะลิ 105 แท้ ปลูกในแปลงนาอินทรีย์ทุ่งกุลาร้องไห้ อุดมด้วยวิตามิน B แคลเซียม และใยอาหาร หุงขึ้นหม้อนุ่มหอมกรุ่น',
    category: 'ธัญพืช',
    origin: 'ทุ่งกุลาร้องไห้ ร้อยเอ็ด',
    is_organic: true,
  },
  {
    id: 103,
    name: 'ไข่ไก่เคจฟรี (Cage-Free) ไก่อารมณ์ดี เลี้ยงปล่อยธรรมชาติ (แผง 30 ฟอง)',
    shop_name: 'ร้านปลูกปิ่นโต (Official Store)',
    shop_id: 1,
    shop_badge: 'mall',
    price: 165,
    original_price: 195,
    discount_percent: 15,
    stock: 25,
    sold_count: 2150,
    rating: 4.9,
    review_count: 540,
    image_url: 'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1582722872445-44dc5f7e3c8f?w=800&q=80',
      'https://images.unsplash.com/photo-1516467508483-a7212febe31a?w=800&q=80',
      'https://images.unsplash.com/photo-1506976785307-8732e854ad03?w=800&q=80',
    ],
    description: 'ไข่ไก่สดจากแม่ไก่เลี้ยงปล่อยบนลานหญ้ากว้างขวาง ได้รับสมุนไพรและอาหารธรรมชาติ ไข่แดงกลมนูน รสชาติมันอร่อย ไร้ฮอร์โมนเร่งโต',
    category: 'ไข่/นม',
    origin: 'ฟาร์มปลูกปิ่นโต เชียงใหม่',
    is_organic: true,
  },

  // สินค้าของ "ร้านเกษตรวัยเยา"
  {
    id: 201,
    name: 'เมลอนญี่ปุ่นพันธุ์คิโมจิ หวานฉ่ำ ลายตาข่ายสวย (ลูกละ 1.6-1.8 กก.)',
    shop_name: 'ร้านเกษตรวัยเยา',
    shop_id: 2,
    shop_badge: 'star',
    price: 290,
    original_price: 360,
    discount_percent: 19,
    stock: 18,
    sold_count: 480,
    rating: 4.8,
    review_count: 98,
    image_url: 'https://images.unsplash.com/photo-1571575173700-afb9492e6a50?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1571575173700-afb9492e6a50?w=800&q=80',
      'https://images.unsplash.com/photo-1598170845058-32b9d6a5da37?w=800&q=80',
      'https://images.unsplash.com/photo-1621961458348-f013d470b781?w=800&q=80',
    ],
    description: 'เมลอนญี่ปุ่นเนื้อเขียว หวานฉ่ำ 14-16 บริกซ์ ปลูกในโรงเรือนปิดควบคุมด้วยระบบ IoT อัจฉริยะ ลายตาข่ายเด่นชัด บรรจุกล่องของขวัญพร้อมส่ง',
    category: 'ผลไม้',
    origin: 'ฟาร์มเกษตรวัยเยา สระบุรี',
    is_organic: true,
  },
  {
    id: 202,
    name: 'มะเขือเทศเชอร์รี่สีทอง Sweet Gold หวานกรอบดั่งผลไม้ (กล่อง 500 กรัม)',
    shop_name: 'ร้านเกษตรวัยเยา',
    shop_id: 2,
    shop_badge: 'star',
    price: 120,
    original_price: 150,
    discount_percent: 20,
    stock: 32,
    sold_count: 730,
    rating: 4.8,
    review_count: 142,
    image_url: 'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1592924357228-91a4daadcfea?w=800&q=80',
      'https://images.unsplash.com/photo-1561136594-7f68413baa99?w=800&q=80',
    ],
    description: 'มะเขือเทศเชอร์รี่สีเหลืองทอง หวานนำอมเปรี้ยวสดชื่น เปลือกบาง ทานง่ายเหมือนขนม อุดมด้วยเบต้าแคโรทีนสูง ปลูกโดยกลุ่มคนรุ่นใหม่',
    category: 'ผัก',
    origin: 'ฟาร์มเกษตรวัยเยา สระบุรี',
    is_organic: true,
  },
  {
    id: 203,
    name: 'น้ำผึ้งป่าเดือนห้า ชันโรงบริสุทธิ์แท้ 100% (ขวดแก้ว 500 มล.)',
    shop_name: 'ร้านเกษตรวัยเยา',
    shop_id: 2,
    shop_badge: 'star',
    price: 350,
    original_price: 450,
    discount_percent: 22,
    stock: 14,
    sold_count: 310,
    rating: 4.9,
    review_count: 76,
    image_url: 'https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1587049352846-4a222e784d38?w=800&q=80',
      'https://images.unsplash.com/photo-1471943311424-646960669fbc?w=800&q=80',
    ],
    description: 'น้ำผึ้งชันโรงแท้ กลิ่นหอมหวานดอกไม้ป่าธรรมชาติ มีสารต้านอนุมูลอิสระสูงกว่าน้ำผึ้งทั่วไป ช่วยบำรุงสุขภาพและสร้างภูมิคุ้มกัน',
    category: 'แปรรูป',
    origin: 'ป่าเขาใหญ่ นครนายก',
    is_organic: true,
  },

  // สินค้าของ "สวนผักอินทรีย์คุณตา"
  {
    id: 301,
    name: 'ฟักทองญี่ปุ่นทองอำไพ เนื้อแน่นมันหวาน ปลูกวิถีอินทรีย์ (ลูกละ 1.2 กก.)',
    shop_name: 'สวนผักอินทรีย์คุณตา',
    shop_id: 3,
    shop_badge: 'regular',
    price: 85,
    original_price: 110,
    discount_percent: 23,
    stock: 20,
    sold_count: 510,
    rating: 4.7,
    review_count: 88,
    image_url: 'https://images.unsplash.com/photo-1570586437263-ab629fccc818?w=800&q=80',
    images: [
      'https://images.unsplash.com/photo-1570586437263-ab629fccc818?w=800&q=80',
      'https://images.unsplash.com/photo-1506917728037-b6fb01c4e69b?w=800&q=80',
    ],
    description: 'ฟักทองญี่ปุ่นเนื้อเหนียวมัน หวานธรรมชาติ นำไปนึ่ง ย่าง หรือทำซุปอร่อยมาก ปลูกปลอดสารเคมี 100% สวนตาหนอม นครปฐม',
    category: 'ผัก',
    origin: 'นครปฐม',
    is_organic: true,
  },
];

// In-Memory Reactive Store
class ProductStore {
  private products: ProductItem[] = [...INITIAL_PRODUCTS];
  private listeners: (() => void)[] = [];

  getProducts(): ProductItem[] {
    return this.products;
  }

  getProductById(id: number): ProductItem | undefined {
    return this.products.find((p) => p.id === id);
  }

  getProductsByShop(shopId: number): ProductItem[] {
    return this.products.filter((p) => p.shop_id === shopId);
  }

  // ระบบตัดสต็อกสินค้า (Deduct Stock)
  deductStock(productId: number, qty: number): boolean {
    const item = this.products.find((p) => p.id === productId);
    if (!item) return false;
    if (item.stock < qty) return false;

    item.stock -= qty;
    item.sold_count += qty;
    this.notify();
    return true;
  }

  // ระบบเพิ่มสต็อก / ปรับปรุงสต็อก
  updateStock(productId: number, newStock: number): boolean {
    const item = this.products.find((p) => p.id === productId);
    if (!item) return false;
    item.stock = Math.max(0, newStock);
    this.notify();
    return true;
  }

  // ระบบเพิ่มสินค้าใหม่
  addProduct(newProduct: Omit<ProductItem, 'id' | 'sold_count' | 'rating' | 'review_count'>): ProductItem {
    const nextId = Math.max(...this.products.map((p) => p.id), 100) + 1;
    const item: ProductItem = {
      ...newProduct,
      id: nextId,
      sold_count: 0,
      rating: 5.0,
      review_count: 0,
    };
    this.products.unshift(item);
    this.notify();
    return item;
  }

  // ระบบลบสินค้า
  deleteProduct(productId: number): boolean {
    const initialLen = this.products.length;
    this.products = this.products.filter((p) => p.id !== productId);
    const changed = this.products.length !== initialLen;
    if (changed) this.notify();
    return changed;
  }

  subscribe(listener: () => void): () => void {
    this.listeners.push(listener);
    return () => {
      this.listeners = this.listeners.filter((l) => l !== listener);
    };
  }

  private notify() {
    this.listeners.forEach((listener) => listener());
  }
}

export const productStore = new ProductStore();
