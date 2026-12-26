import { GoogleGenAI } from "@google/genai";
import { NextResponse } from "next/server";
import { buildCoachInput, COACH_SCHEMA, COACH_SYSTEM_PROMPT, isCoachNote, parseSummary } from "@/lib/coach";
import { releaseSlot, takeSlot } from "@/lib/rate-limit";

// Если модель перегружена или не отвечает, пробуем следующую по списку.
// Заметка короткая, поэтому первой идёт быстрая flash-lite: 26.12.2026 3.6-flash не ответила за 25 с, а 3.8-flash была перегружена.
const MODELS = ["gemini-3.5-flash-lite", "gemini-3.6-flash", "gemini-3.8-flash", "gemini-3.1-flash-lite"];
const TIMEOUT_MS = 15_000;
const TOTAL_TIMEOUT_MS = 50_000;
const MIN_ATTEMPT_MS = 5_000;
const FALLBACK_STATUSES = [429, 500, 503];

function errorResponse(message: string, status: number) {
  return NextResponse.json({ error: message }, { status });
}

function errorStatus(error: unknown): number | undefined {
  return (error as { status?: number }).status;
}

function isTimeout(error: unknown): boolean {
  return /timeout|interrupt/i.test((error as Error).name ?? "");
}

export async function POST(request: Request) {
  let body: unknown;
  try {
    body = await request.json();
  } catch {
    return errorResponse("Сервер получил некорректные данные.", 400);
  }

  // Принимаем только числа тренировки. Никаких картинок и видео сервер не получает.
  const summary = parseSummary((body as { summary?: unknown })?.summary);
  if (!summary) {
    return errorResponse("Сервер получил некорректные числа тренировки.", 400);
  }

  // Ключ читается только здесь, на сервере, и никогда не отправляется в браузер.
  const apiKey = process.env.GEMINI_API_KEY?.trim();
  if (!apiKey) {
    return errorResponse("Заметка тренера пока недоступна: ключ Gemini не настроен.", 500);
  }

  const ip = request.headers.get("x-forwarded-for")?.split(",")[0].trim() || "unknown";
  if (!takeSlot(ip)) {
    return errorResponse("На сегодня заметки тренера закончились. Счётчик работает и без них.", 429);
  }

  const client = new GoogleGenAI({ apiKey });
  const startedAt = Date.now();
  let lastError: unknown;

  for (const model of MODELS) {
    const timeLeft = TOTAL_TIMEOUT_MS - (Date.now() - startedAt);
    if (timeLeft < MIN_ATTEMPT_MS) break;
    try {
      const interaction = await client.interactions.create(
        {
          model,
          system_instruction: COACH_SYSTEM_PROMPT,
          input: buildCoachInput(summary),
          store: false,
          response_format: { type: "text", mime_type: "application/json", schema: COACH_SCHEMA },
        },
        // Без повторов внутри библиотеки: иначе при перегрузке запрос висит очень долго.
        { timeout_ms: Math.min(TIMEOUT_MS, timeLeft), retries: { strategy: "none" } },
      );
      const result: unknown = JSON.parse(interaction.output_text ?? "");
      if (!isCoachNote(result)) throw new Error("Gemini вернул ответ в неожиданном формате");
      return NextResponse.json(result);
    } catch (error) {
      lastError = error;
      const status = errorStatus(error);
      console.error(`Ошибка запроса к ${model}:`, status, (error as Error).message);
      const canTryNext = isTimeout(error) || (status !== undefined && FALLBACK_STATUSES.includes(status));
      if (!canTryNext) break;
    }
  }

  releaseSlot(ip);
  const status = errorStatus(lastError);
  const message =
    status === 400 || status === 401 || status === 403
      ? "Gemini не принял запрос. Проверь ключ в .env.local."
      : "Тренер сейчас не отвечает. Итог тренировки показан выше, попробуй получить заметку позже.";
  return errorResponse(message, 502);
}
