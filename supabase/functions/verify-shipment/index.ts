// ตรวจเลขพัสดุกับ API ไปรษณีย์ไทย แล้วส่งมอบคำสั่งซื้อ preparing ให้ขนส่งผ่าน rpc mark_order_handed_to_carrier
//   - home   -> shipped + จ่ายเงินร้านค้า (ทำใน rpc)
//   - school -> to_school (รอเจ้าหน้าที่รับของ)
// Secrets ที่ต้องตั้ง: THAILANDPOST_API_KEY (จาก https://track.thailandpost.co.th/dashboard)
// SUPABASE_URL และ SUPABASE_SERVICE_ROLE_KEY มีให้อัตโนมัติใน Edge Functions
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS_HEADERS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const THAILANDPOST_API = 'https://trackapi.thailandpost.co.th/post/api/v1';
// รูปแบบเลขพัสดุสากล S10 เช่น EF123456789TH
const TRACKING_PATTERN = /^[A-Z]{2}\d{9}[A-Z]{2}$/;

interface TrackEvent {
  barcode: string;
  status: string;
  status_description: string;
  status_date: string;
  location: string;
  postcode: string;
}

let cachedToken: { token: string; expiresAt: number } | null = null;

async function getThailandPostToken(): Promise<string> {
  if (cachedToken && cachedToken.expiresAt > Date.now() + 60_000) return cachedToken.token;

  const apiKey = Deno.env.get('THAILANDPOST_API_KEY');
  if (!apiKey) throw new Error('ยังไม่ได้ตั้งค่า THAILANDPOST_API_KEY');

  const res = await fetch(`${THAILANDPOST_API}/authenticate/token`, {
    method: 'POST',
    headers: { Authorization: `Token ${apiKey}`, 'Content-Type': 'application/json' },
  });
  if (!res.ok) throw new Error(`ขอ token ไปรษณีย์ไทยไม่สำเร็จ (${res.status})`);
  const data = await res.json();
  cachedToken = { token: data.token, expiresAt: new Date(data.expire).getTime() || Date.now() + 3600_000 };
  return data.token;
}

async function trackThailandPost(barcode: string): Promise<TrackEvent[]> {
  const token = await getThailandPostToken();
  const res = await fetch(`${THAILANDPOST_API}/track`, {
    method: 'POST',
    headers: { Authorization: `Token ${token}`, 'Content-Type': 'application/json' },
    body: JSON.stringify({ status: 'all', language: 'TH', barcode: [barcode] }),
  });
  if (!res.ok) throw new Error(`เชื่อมต่อ API ไปรษณีย์ไทยไม่สำเร็จ (${res.status})`);
  const data = await res.json();
  return data?.response?.items?.[barcode] ?? [];
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS_HEADERS, 'Content-Type': 'application/json' },
  });
}

Deno.serve(async (req) => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS_HEADERS });
  if (req.method !== 'POST') return reply(405, { success: false, error: 'ไม่รองรับคำขอรูปแบบนี้' });

  try {
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return reply(400, { success: false, error: 'ข้อมูลที่ส่งมาไม่ถูกต้อง' });
    }

    const orderId = Number(body.order_id);
    const sellerUsername = String(body.seller_username ?? '').trim();
    const barcode = String(body.tracking_number ?? '').trim().toUpperCase();

    if (!Number.isInteger(orderId) || orderId <= 0 || !sellerUsername) {
      return reply(400, { success: false, error: 'ข้อมูลไม่ครบ' });
    }
    if (!TRACKING_PATTERN.test(barcode)) {
      return reply(400, { success: false, error: `"${barcode}" ไม่ใช่รูปแบบเลขพัสดุไปรษณีย์ไทย` });
    }

    const supabase = createClient(Deno.env.get('SUPABASE_URL')!, Deno.env.get('SUPABASE_SERVICE_ROLE_KEY')!, {
      auth: { persistSession: false, autoRefreshToken: false },
    });

    const { data: order, error: orderError } = await supabase
      .from('orders')
      .select('id, status, seller_username, delivery_method')
      .eq('id', orderId)
      .maybeSingle();
    if (orderError) throw new Error(orderError.message);
    if (!order) return reply(404, { success: false, error: 'ไม่พบคำสั่งซื้อนี้' });
    if (order.seller_username !== sellerUsername) {
      return reply(403, { success: false, error: 'คำสั่งซื้อนี้ไม่ใช่ของร้านคุณ' });
    }
    if (order.status !== 'preparing') {
      return reply(409, { success: false, error: 'คำสั่งซื้อนี้ยังไม่ได้ยืนยัน หรือส่งมอบให้ขนส่งไปแล้ว' });
    }

    const events = await trackThailandPost(barcode);
    if (events.length === 0) {
      return reply(422, {
        success: false,
        error: `ไม่พบเลขพัสดุ ${barcode} ในระบบไปรษณีย์ไทย กรุณาตรวจสอบอีกครั้ง (หากเพิ่งฝากส่ง อาจต้องรอสักครู่ให้ระบบอัปเดต)`,
      });
    }

    const { data: updated, error: rpcError } = await supabase.rpc('mark_order_handed_to_carrier', {
      p_order_id: orderId,
      p_tracking_number: barcode,
      p_carrier: 'thailandpost',
    });

    if (rpcError) {
      if (rpcError.code === '23505') {
        return reply(409, { success: false, error: 'เลขพัสดุนี้ถูกใช้กับคำสั่งซื้ออื่นแล้ว' });
      }
      // ข้อความ RAISE EXCEPTION ภาษาไทยจากฐานข้อมูล (เช่น สถานะเปลี่ยนไปแล้ว)
      if (rpcError.code === 'P0001') {
        return reply(409, { success: false, error: rpcError.message });
      }
      throw new Error(rpcError.message);
    }

    return reply(200, { success: true, order: updated, latest_event: events[events.length - 1] });
  } catch (error) {
    return reply(500, { success: false, error: error instanceof Error ? error.message : 'เกิดข้อผิดพลาด' });
  }
});
