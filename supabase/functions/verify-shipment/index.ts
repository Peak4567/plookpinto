// ตรวจเลขพัสดุกับ API ไปรษณีย์ไทย แล้วส่งมอบคำสั่งซื้อ preparing ให้ขนส่งผ่าน rpc mark_order_handed_to_carrier
//   - home   -> shipped + จ่ายเงินร้านค้า (ทำใน rpc)
//   - school -> to_school (รอเจ้าหน้าที่รับของ)
//
// AUTH (AUTH-MIGRATION-DESIGN G / WP-7a):
//   - ต้องมี Authorization: Bearer <access_token> ของเซสชันที่ผ่าน 2FA แล้ว
//     requireUser() (_shared/auth.ts) เรียก get_my_profile ผ่าน user client → 401 ถ้า JWT ไม่ถูกต้อง,
//     เซสชันยังไม่ผ่าน OTP/2FA, เซสชันถูกเพิกถอน หรือผู้ใช้ถูกระงับ
//   - ผู้ขาย (seller) ถูก resolve จาก profile.username ฝั่ง server เท่านั้น — body.seller_username ถูกละเว้น
//   - ตรวจ orders.seller_username === profile.username (case-sensitive, ค่าจาก DB) ก่อนเรียก Thailand Post API
//     ไม่มี admin override
//   - rate limit 10 ครั้ง / 60 วินาที ต่อผู้ใช้ (bucket 'ship:user:<public.users.id>', fail-closed)
//   - audit 'shipment.verified' เมื่อส่งมอบสำเร็จ (เก็บเลขพัสดุเฉพาะ 4 ตัวท้าย)
//
// Request:
//   POST /functions/v1/verify-shipment
//   Headers: Authorization: Bearer <access_token>, Content-Type: application/json
//   Body:    { "order_id": 123, "tracking_number": "EF123456789TH" }
//   (ไม่ต้องส่ง seller_username — ส่งมาก็ถูกละเว้น)
// Response (shape เดิมที่ scan-tracking.tsx อ่าน):
//   200 {"success":true,"order":{...},"latest_event":{...}}
//   4xx/5xx {"success":false,"error":"<ข้อความภาษาไทย>"}
//   401 ไม่มี/หมดอายุ JWT หรือยังไม่ได้ยืนยัน 2FA, 403 ไม่ใช่คำสั่งซื้อของร้านคุณ, 429 ทำรายการถี่เกินไป
//
// Secrets / env ที่ต้องมี:
//   THAILANDPOST_API_KEY (จาก https://track.thailandpost.co.th/dashboard)
//   SUPABASE_URL (อัตโนมัติ), SUPABASE_SERVICE_ROLE_KEY หรือ SUPABASE_SECRET_KEY (อัตโนมัติ),
//   SUPABASE_ANON_KEY หรือ SUPABASE_PUBLISHABLE_KEY (อัตโนมัติ; ใช้สร้าง userClient)
//
// Deploy:  npx supabase functions deploy verify-shipment   (ห้ามใช้ --no-verify-jwt; config.toml ตั้ง verify_jwt=true)
//
// ทดสอบด้วยมือ (curl) — แทน <...> ด้วยค่าจริง:
//   1) ไม่มี token -> 401
//      curl -i -X POST "$SUPABASE_URL/functions/v1/verify-shipment" \
//        -H "Content-Type: application/json" \
//        -d '{"order_id":1,"tracking_number":"EF123456789TH"}'
//   2) token ที่ยังไม่ได้ผ่าน OTP/2FA (หรือ token ปลอม/หมดอายุ) -> 401
//      curl -i -X POST "$SUPABASE_URL/functions/v1/verify-shipment" \
//        -H "Authorization: Bearer <non_elevated_token>" -H "Content-Type: application/json" \
//        -d '{"order_id":1,"tracking_number":"EF123456789TH"}'
//   3) token ของ seller A แต่ order_id เป็นของ seller B -> 403 'คำสั่งซื้อนี้ไม่ใช่ของร้านคุณ'
//      curl -i -X POST "$SUPABASE_URL/functions/v1/verify-shipment" \
//        -H "Authorization: Bearer <seller_A_token>" -H "Content-Type: application/json" \
//        -d '{"order_id":<order_of_B>,"tracking_number":"EF123456789TH","seller_username":"<B>"}'
//      (ค่า seller_username ใน body ไม่มีผล — ยังได้ 403)
//   4) ส่ง 11 ครั้งภายใน 60 วินาที ด้วย token เดิม -> ครั้งที่ 11 ได้ 429
//   5) seller A, order ของ A สถานะ preparing, เลขพัสดุจริง -> 200 {"success":true,...}
//      แล้วตรวจ audit_log: action='shipment.verified', actor_user_id = id ของ seller A
import { requireUser } from "../_shared/auth.ts";
import { serviceClient } from "../_shared/clients.ts";
import { AppError } from "../_shared/errors.ts";
import { audit } from "../_shared/audit.ts";
import { assertLimit } from "../_shared/ratelimit.ts";
import { clientIp, corsHeaders } from "../_shared/http.ts";

const THAILANDPOST_API = "https://trackapi.thailandpost.co.th/post/api/v1";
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

  const apiKey = Deno.env.get("THAILANDPOST_API_KEY");
  if (!apiKey) throw new Error("ยังไม่ได้ตั้งค่า THAILANDPOST_API_KEY");

  const res = await fetch(`${THAILANDPOST_API}/authenticate/token`, {
    method: "POST",
    headers: { Authorization: `Token ${apiKey}`, "Content-Type": "application/json" },
  });
  if (!res.ok) throw new Error(`ขอ token ไปรษณีย์ไทยไม่สำเร็จ (${res.status})`);
  const data = await res.json();
  cachedToken = { token: data.token, expiresAt: new Date(data.expire).getTime() || Date.now() + 3600_000 };
  return data.token;
}

async function trackThailandPost(barcode: string): Promise<TrackEvent[]> {
  const token = await getThailandPostToken();
  const res = await fetch(`${THAILANDPOST_API}/track`, {
    method: "POST",
    headers: { Authorization: `Token ${token}`, "Content-Type": "application/json" },
    body: JSON.stringify({ status: "all", language: "TH", barcode: [barcode] }),
  });
  if (!res.ok) throw new Error(`เชื่อมต่อ API ไปรษณีย์ไทยไม่สำเร็จ (${res.status})`);
  const data = await res.json();
  return data?.response?.items?.[barcode] ?? [];
}

function reply(status: number, body: Record<string, unknown>) {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...corsHeaders, "Content-Type": "application/json" },
  });
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: corsHeaders });
  if (req.method !== "POST") return reply(405, { success: false, error: "ไม่รองรับคำขอรูปแบบนี้" });

  try {
    // 1) ยืนยันตัวตนผู้เรียก + 2FA ก่อนทำอย่างอื่นทั้งหมด (ไม่อ่าน body / ไม่แตะ DB หรือ API ภายนอก)
    const { profile } = await requireUser(req);

    // 2) rate limit ต่อผู้ใช้ (fail-closed: ถ้า limiter ล่มให้ปฏิเสธ)
    await assertLimit(`ship:user:${profile.id}`, 60, 10, { failClosed: true });

    // 3) ตรวจ input (ไม่รับ seller_username จาก body)
    let body: Record<string, unknown>;
    try {
      body = await req.json();
    } catch {
      return reply(400, { success: false, error: "ข้อมูลที่ส่งมาไม่ถูกต้อง" });
    }

    const orderId = Number(body.order_id);
    const barcode = String(body.tracking_number ?? "").trim().toUpperCase();

    if (!Number.isInteger(orderId) || orderId <= 0) {
      return reply(400, { success: false, error: "ข้อมูลไม่ครบ" });
    }
    if (!TRACKING_PATTERN.test(barcode)) {
      return reply(400, { success: false, error: `"${barcode}" ไม่ใช่รูปแบบเลขพัสดุไปรษณีย์ไทย` });
    }

    // 4) อ่านคำสั่งซื้อด้วย service client แล้วตรวจความเป็นเจ้าของร้าน (ก่อนเรียก Thailand Post)
    const supabase = serviceClient();

    const { data: order, error: orderError } = await supabase
      .from("orders")
      .select("id, status, seller_username, delivery_method")
      .eq("id", orderId)
      .maybeSingle();
    if (orderError) throw new Error(orderError.message);
    if (!order) return reply(404, { success: false, error: "ไม่พบคำสั่งซื้อนี้" });
    if (order.seller_username !== profile.username) {
      return reply(403, { success: false, error: "คำสั่งซื้อนี้ไม่ใช่ของร้านคุณ" });
    }
    if (order.status !== "preparing") {
      return reply(409, { success: false, error: "คำสั่งซื้อนี้ยังไม่ได้ยืนยัน หรือส่งมอบให้ขนส่งไปแล้ว" });
    }

    // 5) ตรวจเลขพัสดุกับไปรษณีย์ไทย
    const events = await trackThailandPost(barcode);
    if (events.length === 0) {
      return reply(422, {
        success: false,
        error: `ไม่พบเลขพัสดุ ${barcode} ในระบบไปรษณีย์ไทย กรุณาตรวจสอบอีกครั้ง (หากเพิ่งฝากส่ง อาจต้องรอสักครู่ให้ระบบอัปเดต)`,
      });
    }

    // 6) ส่งมอบให้ขนส่ง (service-only RPC)
    const { data: updated, error: rpcError } = await supabase.rpc("mark_order_handed_to_carrier", {
      p_order_id: orderId,
      p_tracking_number: barcode,
      p_carrier: "thailandpost",
    });

    if (rpcError) {
      if (rpcError.code === "23505") {
        return reply(409, { success: false, error: "เลขพัสดุนี้ถูกใช้กับคำสั่งซื้ออื่นแล้ว" });
      }
      // ข้อความ RAISE EXCEPTION ภาษาไทยจากฐานข้อมูล (เช่น สถานะเปลี่ยนไปแล้ว)
      if (rpcError.code === "P0001") {
        return reply(409, { success: false, error: rpcError.message });
      }
      throw new Error(rpcError.message);
    }

    // 7) audit (ไม่ throw; ไม่บันทึกเลขพัสดุเต็ม)
    await audit({
      actorUserId: profile.id,
      actorKind: "user",
      action: "shipment.verified",
      entityType: "order",
      entityId: String(orderId),
      details: { tracking_last4: barcode.slice(-4) },
      ip: clientIp(req),
    });

    return reply(200, { success: true, order: updated, latest_event: events[events.length - 1] });
  } catch (error) {
    if (error instanceof AppError) {
      return reply(error.status, { success: false, error: error.messageTh });
    }
    // Never echo raw DB/driver messages to the client; log them server-side only.
    console.error("verify-shipment failed:", error instanceof Error ? error.message : error);
    return reply(500, { success: false, error: "เกิดข้อผิดพลาด กรุณาลองใหม่อีกครั้ง" });
  }
});
