// supabase/functions/ai-chat/index.ts
// Owner: BE-4 — ดู supabase/DESIGN-V2.md ส่วน E.8
// verify_jwt = true

import { handler, ok, readJson } from "../_shared/http.ts";
import { AppError } from "../_shared/errors.ts";
import { requireUser } from "../_shared/auth.ts";
import { serviceClient } from "../_shared/clients.ts";
import { str, uuid } from "../_shared/validate.ts";
import { assertLimit } from "../_shared/ratelimit.ts";
import { audit } from "../_shared/audit.ts";
import { Anthropic, AI_TOOLS, SYSTEM_PROMPT_TH, callMessages } from "../_shared/anthropic.ts";

interface RequestBody {
  session_id?: string;
  message: string;
}

interface ToolProductRow {
  product_id: number;
  name: string;
  price: number;
  sale_price: number | null;
  stock: number;
  shop_id: number;
  shop_name: string;
  sold: number;
}

const TOTAL_TIMEOUT_MS = 45_000;

function withTimeout<T>(promise: Promise<T>, ms: number, onTimeoutMessage: string): Promise<T> {
  return new Promise<T>((resolve, reject) => {
    const timer = setTimeout(() => reject(new AppError("UPSTREAM_ERROR", 502, onTimeoutMessage)), ms);
    promise.then(
      (v) => {
        clearTimeout(timer);
        resolve(v);
      },
      (e) => {
        clearTimeout(timer);
        reject(e);
      },
    );
  });
}

// deno-lint-ignore no-explicit-any
async function executeTool(service: any, name: string, rawInput: unknown): Promise<{ data: unknown; isError: boolean; products: ToolProductRow[] }> {
  const input = (rawInput ?? {}) as Record<string, unknown>;
  try {
    switch (name) {
      case "search_products": {
        const query = typeof input.query === "string" ? input.query.slice(0, 200) : "";
        const limit = typeof input.limit === "number" ? Math.min(Math.max(Math.trunc(input.limit), 1), 10) : 10;
        const { data, error } = await service.rpc("svc_ai_search_products", {
          p_query: query,
          p_min_price: typeof input.min_price === "number" ? input.min_price : null,
          p_max_price: typeof input.max_price === "number" ? input.max_price : null,
          p_in_stock_only: input.in_stock_only === true,
          p_limit: limit,
        });
        if (error) throw error;
        const rows = (data ?? []) as ToolProductRow[];
        return { data: rows, isError: false, products: rows };
      }
      case "get_product_details": {
        const productId = typeof input.product_id === "number" ? Math.trunc(input.product_id) : NaN;
        if (!Number.isInteger(productId) || productId < 1) {
          return { data: { error: "invalid product_id" }, isError: true, products: [] };
        }
        const { data, error } = await service.rpc("svc_ai_get_product", { p_product_id: productId });
        if (error) throw error;
        const row = Array.isArray(data) ? data[0] : data;
        if (!row) {
          return { data: { found: false }, isError: false, products: [] };
        }
        const product: ToolProductRow = {
          product_id: row.product_id,
          name: row.name,
          price: row.price,
          sale_price: row.sale_price,
          stock: row.stock,
          shop_id: row.shop_id,
          shop_name: row.shop_name,
          sold: row.sold,
        };
        return { data: row, isError: false, products: [product] };
      }
      case "get_shop_info": {
        const shopId = typeof input.shop_id === "number" ? Math.trunc(input.shop_id) : null;
        const shopName = typeof input.shop_name === "string" ? input.shop_name.slice(0, 200) : null;
        if (shopId === null && !shopName) {
          return { data: { error: "ต้องระบุ shop_id หรือ shop_name" }, isError: true, products: [] };
        }
        const { data, error } = await service.rpc("svc_ai_get_shop", {
          p_shop_id: shopId,
          p_shop_name: shopName,
        });
        if (error) throw error;
        const row = Array.isArray(data) ? data[0] : data;
        return { data: row ?? { found: false }, isError: false, products: [] };
      }
      case "list_shop_products": {
        const shopId = typeof input.shop_id === "number" ? Math.trunc(input.shop_id) : NaN;
        if (!Number.isInteger(shopId) || shopId < 1) {
          return { data: { error: "invalid shop_id" }, isError: true, products: [] };
        }
        const limit = typeof input.limit === "number" ? Math.min(Math.max(Math.trunc(input.limit), 1), 10) : 10;
        const { data, error } = await service.rpc("svc_ai_list_shop_products", {
          p_shop_id: shopId,
          p_limit: limit,
        });
        if (error) throw error;
        const rows = (data ?? []) as ToolProductRow[];
        return { data: rows, isError: false, products: rows };
      }
      default:
        return { data: { error: `unknown tool: ${name}` }, isError: true, products: [] };
    }
  } catch (err) {
    const message = err instanceof Error ? err.message : String(err);
    return { data: { error: message }, isError: true, products: [] };
  }
}

function extractText(content: unknown[]): string {
  const parts: string[] = [];
  for (const block of content) {
    const b = block as { type?: string; text?: string };
    if (b.type === "text" && typeof b.text === "string") {
      parts.push(b.text);
    }
  }
  return parts.join("\n").trim();
}

function matchProductsInReply(reply: string, candidates: Map<number, ToolProductRow>): number[] {
  const ids: number[] = [];
  const lowerReply = reply.toLowerCase();
  for (const [id, product] of candidates) {
    const nameMatches = product.name && lowerReply.includes(product.name.toLowerCase());
    const idMatches = reply.includes(String(id));
    if (nameMatches || idMatches) {
      ids.push(id);
    }
    if (ids.length >= 10) break;
  }
  return ids;
}

Deno.serve(
  handler(async (req) => {
    const { profile } = await requireUser(req);
    const body = await readJson<RequestBody>(req);
    const message = str(body.message, { min: 1, max: 1000 });
    const sessionIdInput = body.session_id ? uuid(body.session_id) : null;

    const service = serviceClient();

    const { data: settingsRow } = await service
      .from("system_settings")
      .select("ai_chat_enabled")
      .eq("id", 1)
      .single();
    if (!settingsRow?.ai_chat_enabled) {
      throw new AppError("AI_DISABLED", 503, "ผู้ช่วย AI ยังไม่เปิดให้ใช้งานในขณะนี้");
    }

    const { data: aiSettings } = await service
      .from("ai_settings")
      .select("*")
      .eq("id", 1)
      .single();
    // ค่าโมเดลที่อนุญาต (ต้องตรงกับ CHECK constraint ของ ai_settings.model_id
    // ใน supabase/migrations/20261010000800_ai_chat.sql) — กันไว้สองชั้น
    const ALLOWED_MODEL_IDS = ["claude-haiku-5-5", "claude-sonnet-5-5"];
    if (!aiSettings || !ALLOWED_MODEL_IDS.includes(aiSettings.model_id)) {
      throw new AppError("AI_NOT_CONFIGURED", 503, "ผู้ช่วย AI ยังไม่ได้ตั้งค่าโมเดล");
    }

    // จำกัดจำนวนครั้งต่อนาที (per-minute)
    await assertLimit(`ai:${profile.id}:min`, 60, aiSettings.per_minute_limit);

    // จำกัดจำนวนครั้งต่อวัน (per-day)
    const todayBangkok = new Date(Date.now() + 7 * 60 * 60 * 1000).toISOString().slice(0, 10);
    const { data: usageRow } = await service
      .from("ai_usage_daily")
      .select("messages")
      .eq("user_id", profile.id)
      .eq("day", todayBangkok)
      .maybeSingle();
    if (usageRow && usageRow.messages >= aiSettings.daily_message_limit) {
      const resetAt = new Date();
      resetAt.setUTCHours(17, 0, 0, 0); // เที่ยงคืนถัดไปตามเวลา Asia/Bangkok (UTC+7) โดยประมาณ
      if (resetAt.getTime() <= Date.now()) resetAt.setUTCDate(resetAt.getUTCDate() + 1);
      throw new AppError("RATE_LIMITED", 429, "คุณใช้งานผู้ช่วย AI ครบโควต้าของวันนี้แล้ว", {
        reset_at: resetAt.toISOString(),
      });
    }

    // หา/สร้างห้องแชท (ต้องเป็นของผู้ใช้เองเท่านั้น)
    let sessionId = sessionIdInput;
    if (sessionId) {
      const { data: existing } = await service
        .from("ai_chat_sessions")
        .select("id")
        .eq("id", sessionId)
        .eq("user_id", profile.id)
        .maybeSingle();
      if (!existing) {
        throw new AppError("NOT_FOUND", 404, "ไม่พบห้องแชทนี้");
      }
    } else {
      const { data: created, error: createErr } = await service
        .from("ai_chat_sessions")
        .insert({ user_id: profile.id, title: message.slice(0, 40) })
        .select("id")
        .single();
      if (createErr || !created) {
        throw new AppError("INTERNAL", 500, "ไม่สามารถสร้างห้องแชทได้");
      }
      sessionId = created.id;
    }

    // โหลดประวัติข้อความล่าสุด (history_messages ข้อความ)
    const { data: historyRows } = await service
      .from("ai_chat_messages")
      .select("role, content")
      .eq("session_id", sessionId)
      .order("id", { ascending: false })
      .limit(aiSettings.history_messages ?? 12);
    const history = (historyRows ?? []).reverse();

    // deno-lint-ignore no-explicit-any
    const anthropicMessages: any[] = history.map((m) => ({
      role: m.role,
      content: [{ type: "text", text: m.content }],
    }));
    anthropicMessages.push({ role: "user", content: [{ type: "text", text: message }] });

    await service.from("ai_chat_messages").insert({
      session_id: sessionId,
      role: "user",
      content: message,
    });

    const systemPrompt = aiSettings.extra_system_prompt
      ? `${SYSTEM_PROMPT_TH}\n\n${aiSettings.extra_system_prompt}`
      : SYSTEM_PROMPT_TH;

    const maxRounds = aiSettings.max_tool_rounds ?? 4;
    const maxTokens = aiSettings.max_tokens ?? 1024;

    let totalInputTokens = 0;
    let totalOutputTokens = 0;
    const seenProducts = new Map<number, ToolProductRow>();
    let replyText = "";
    let refused = false;

    try {
      for (let round = 0; round < maxRounds; round++) {
        // deno-lint-ignore no-explicit-any
        const response: any = await withTimeout(
          callMessages({
            model: aiSettings.model_id,
            system: systemPrompt,
            messages: anthropicMessages,
            tools: AI_TOOLS,
            max_tokens: maxTokens,
          }),
          TOTAL_TIMEOUT_MS,
          "การเชื่อมต่อกับผู้ช่วย AI ใช้เวลานานเกินไป",
        );

        totalInputTokens += response.usage?.input_tokens ?? 0;
        totalOutputTokens += response.usage?.output_tokens ?? 0;

        if (response.stop_reason === "refusal") {
          refused = true;
          break;
        }

        if (response.stop_reason !== "tool_use") {
          replyText = extractText(response.content ?? []);
          break;
        }

        anthropicMessages.push({ role: "assistant", content: response.content });

        // deno-lint-ignore no-explicit-any
        const toolResults: any[] = [];
        for (const block of response.content ?? []) {
          if (block.type !== "tool_use") continue;
          const result = await executeTool(service, block.name, block.input);
          for (const product of result.products) {
            seenProducts.set(product.product_id, product);
          }
          toolResults.push({
            type: "tool_result",
            tool_use_id: block.id,
            content: JSON.stringify(result.data),
            is_error: result.isError,
          });
        }
        anthropicMessages.push({ role: "user", content: toolResults });

        if (round === maxRounds - 1) {
          // หมดจำนวนรอบที่อนุญาตแต่โมเดลยังอยากเรียก tool ต่อ: ใช้ข้อความจากรอบนี้ (ถ้ามี) หรือ fallback
          replyText = extractText(response.content ?? []);
        }
      }
    } catch (err) {
      if (err instanceof Anthropic.RateLimitError) {
        throw new AppError("RATE_LIMITED", 429, "ผู้ช่วย AI มีผู้ใช้งานหนาแน่น กรุณาลองใหม่อีกครั้ง");
      }
      if (err instanceof Anthropic.APIError) {
        throw new AppError("UPSTREAM_ERROR", 502, "ผู้ช่วย AI ขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง");
      }
      if (err instanceof AppError) throw err;
      throw new AppError("UPSTREAM_ERROR", 502, "ผู้ช่วย AI ขัดข้องชั่วคราว กรุณาลองใหม่อีกครั้ง");
    }

    if (refused || !replyText) {
      replyText = "ขออภัย ตอนนี้ผู้ช่วย AI ไม่สามารถตอบคำถามนี้ได้ กรุณาลองถามด้วยคำอื่น หรือติดต่อศูนย์ช่วยเหลือ";
    }

    const productIds = matchProductsInReply(replyText, seenProducts);

    await service.from("ai_chat_messages").insert({
      session_id: sessionId,
      role: "assistant",
      content: replyText,
      product_ids: productIds,
      input_tokens: totalInputTokens,
      output_tokens: totalOutputTokens,
    });

    await service
      .from("ai_chat_sessions")
      .update({ last_message_at: new Date().toISOString() })
      .eq("id", sessionId);

    const { data: usage } = await service.rpc("svc_ai_usage_increment", {
      p_user_id: profile.id,
      p_input_tokens: totalInputTokens,
      p_output_tokens: totalOutputTokens,
    });

    await audit({
      actorUserId: profile.id,
      actorKind: "user",
      action: "ai.chat_message",
      entityType: "ai_chat_session",
      entityId: String(sessionId),
      details: { input_tokens: totalInputTokens, output_tokens: totalOutputTokens, refused },
    });

    let imageByProductId = new Map<number, string | null>();
    if (productIds.length > 0) {
      const { data: imageRows } = await service
        .from("products")
        .select("id, image_url")
        .in("id", productIds);
      imageByProductId = new Map((imageRows ?? []).map((r) => [r.id, r.image_url ?? null]));
    }

    const products = productIds
      .map((id) => seenProducts.get(id))
      .filter((p): p is ToolProductRow => !!p)
      .map((p) => ({
        product_id: p.product_id,
        name: p.name,
        price: p.price,
        sale_price: p.sale_price,
        image_url: imageByProductId.get(p.product_id) ?? null,
        stock: p.stock,
      }));

    return ok({
      session_id: sessionId,
      reply: replyText,
      products,
      usage: {
        messages_today: usage?.messages ?? (usageRow?.messages ?? 0) + 1,
        daily_limit: aiSettings.daily_message_limit,
      },
    });
  }),
);
