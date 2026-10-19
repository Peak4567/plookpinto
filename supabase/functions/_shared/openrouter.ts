// _shared/openrouter.ts
// Owner: BE-12 (แผน docs/PORT-V3-PLAN.md §8 ข้อ 8 — ใช้ OpenRouter ไม่ใช้ Anthropic API ตรง)
//
// เรียก OpenRouter Chat Completions (รูปแบบ OpenAI-compatible) ด้วย fetch:
//   POST https://openrouter.ai/api/v1/chat/completions
//   Headers: Authorization: Bearer <key>, Content-Type: application/json,
//            X-Title (ชื่อแอป), HTTP-Referer (ไม่บังคับ; มาจาก env AI_HTTP_REFERER)
//   Body:    { model, messages:[{role,content}], max_tokens, temperature }
//
// กติกา:
//   - ไม่ log และไม่คืนคีย์ หรือเนื้อหา error ดิบของ upstream (อาจมีข้อมูลบัญชี/คีย์)
//     คืนเฉพาะ "ประเภทความผิดพลาด" (OpenRouterErrorKind) ให้ผู้เรียกแปลเป็นข้อความไทย
//   - มี timeout ผ่าน AbortController (ค่าเริ่มต้น 30 วินาที)

export const OPENROUTER_URL = "https://openrouter.ai/api/v1/chat/completions";

export type ChatRole = "system" | "user" | "assistant";

export interface ChatMessage {
  role: ChatRole;
  content: string;
}

export interface ChatCompletionInput {
  apiKey: string;
  model: string;
  messages: ChatMessage[];
  maxTokens: number;
  temperature: number;
  timeoutMs?: number;
  referer?: string | null;
  title?: string;
}

export interface ChatCompletionResult {
  text: string;
  finishReason: string | null;
  inputTokens: number;
  outputTokens: number;
}

export type OpenRouterErrorKind =
  | "auth" // 401/403: คีย์ไม่ถูกต้องหรือไม่มีสิทธิ์
  | "model" // 404: ไม่พบโมเดลที่ตั้งค่าไว้
  | "credits" // 402: เครดิตของบัญชี OpenRouter หมด
  | "rate_limit" // 429
  | "unavailable" // 5xx / 400 / การตอบกลับผิดรูปแบบ
  | "timeout"
  | "network";

export class OpenRouterError extends Error {
  readonly kind: OpenRouterErrorKind;
  readonly status: number | null;

  constructor(kind: OpenRouterErrorKind, status: number | null) {
    super(`openrouter:${kind}`);
    this.name = "OpenRouterError";
    this.kind = kind;
    this.status = status;
  }
}

function kindFromStatus(status: number): OpenRouterErrorKind {
  if (status === 401 || status === 403) return "auth";
  if (status === 404) return "model";
  if (status === 402) return "credits";
  if (status === 429) return "rate_limit";
  return "unavailable";
}

interface RawChatResponse {
  choices?: Array<{
    finish_reason?: string | null;
    message?: { content?: unknown } | null;
  }>;
  usage?: { prompt_tokens?: number; completion_tokens?: number } | null;
}

export async function chatCompletion(input: ChatCompletionInput): Promise<ChatCompletionResult> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), input.timeoutMs ?? 30_000);

  const headers: Record<string, string> = {
    "Authorization": `Bearer ${input.apiKey}`,
    "Content-Type": "application/json",
    "X-Title": input.title ?? "PlookPinto",
  };
  if (input.referer) {
    headers["HTTP-Referer"] = input.referer;
  }

  try {
    let res: Response;
    try {
      res = await fetch(OPENROUTER_URL, {
        method: "POST",
        headers,
        body: JSON.stringify({
          model: input.model,
          messages: input.messages,
          max_tokens: input.maxTokens,
          temperature: input.temperature,
        }),
        signal: controller.signal,
      });
    } catch {
      throw new OpenRouterError(controller.signal.aborted ? "timeout" : "network", null);
    }

    if (!res.ok) {
      // ไม่อ่านเนื้อหา error ของ upstream (ทิ้งไป) — เก็บเฉพาะสถานะ
      await res.body?.cancel().catch(() => undefined);
      throw new OpenRouterError(kindFromStatus(res.status), res.status);
    }

    let data: RawChatResponse;
    try {
      data = (await res.json()) as RawChatResponse;
    } catch {
      throw new OpenRouterError("unavailable", res.status);
    }

    const choice = data.choices?.[0];
    const rawContent = choice?.message?.content;
    const text = typeof rawContent === "string" ? rawContent.trim() : "";

    return {
      text,
      finishReason: choice?.finish_reason ?? null,
      inputTokens: Math.max(0, Math.trunc(data.usage?.prompt_tokens ?? 0)),
      outputTokens: Math.max(0, Math.trunc(data.usage?.completion_tokens ?? 0)),
    };
  } finally {
    clearTimeout(timer);
  }
}
