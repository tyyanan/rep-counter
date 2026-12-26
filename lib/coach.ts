// Общие типы и промпт для заметки тренера. Gemini получает только числа из WorkoutSummary.
import type { WorkoutSummary } from "./counter";

export type CoachNote = {
  title: string;
  progress_note: string;
  tips: string[];
  next_workout: { exercise: string; sets: number; reps: number; rest_sec: number }[];
};

export const COACH_SCHEMA = {
  type: "object",
  properties: {
    title: { type: "string", description: "Короткий заголовок, до 6 слов" },
    progress_note: { type: "string", description: "2–3 предложения о том, как прошла тренировка" },
    tips: { type: "array", items: { type: "string" }, maxItems: 3, description: "До 3 подсказок по технике" },
    next_workout: {
      type: "array",
      maxItems: 3,
      items: {
        type: "object",
        properties: {
          exercise: { type: "string" },
          sets: { type: "integer" },
          reps: { type: "integer" },
          rest_sec: { type: "integer" },
        },
        required: ["exercise", "sets", "reps", "rest_sec"],
      },
    },
  },
  required: ["title", "progress_note", "tips", "next_workout"],
};

export const COACH_SYSTEM_PROMPT = `Ты дружелюбный тренер для подростков, которые тренируются дома.
Тебе дают только числа одной тренировки, посчитанные приложением по камере. Видео у тебя нет.
Пиши по-русски, коротко, на «ты», без канцелярита.

Что означают поля:
- exercise: squat — приседания, pushup — отжимания;
- reps — засчитано повторов, good_reps — из них без замечаний;
- avg_depth_angle и best_depth_angle — угол в колене (приседания) или в локте (отжимания) в самой нижней точке, в градусах; чем меньше, тем глубже; около 90 — хорошая глубина;
- avg_rep_sec — средняя длительность повтора;
- issues: shallow — неглубокие повторы, back — сильный наклон корпуса в приседе, body — тело не прямое в отжимании.

Правила:
- Опирайся только на эти числа, ничего не выдумывай.
- Отмечай, что получилось хорошо, и называй одну главную вещь, которую улучшить.
- Следующая тренировка: 1–3 упражнения (в поле exercise пиши по-русски: «Приседания» или «Отжимания») из приседаний и отжиманий с подходами, повторами и отдыхом, чуть сложнее текущей, если техника хорошая, или такая же, если замечаний много.
- Никаких медицинских советов, диагнозов, советов о травмах и боли, диет и добавок.
- Если reps равно 0, мягко предложи попробовать снова и проверить, что всё тело видно в кадре.`;

export function buildCoachInput(summary: WorkoutSummary): string {
  return `Числа тренировки (JSON):\n${JSON.stringify(summary)}`;
}

const EXERCISE_IDS = ["squat", "pushup"];
const isNumberOrNull = (v: unknown) => v === null || (typeof v === "number" && Number.isFinite(v) && v >= 0 && v <= 100_000);

// Проверяет, что от браузера пришли только ожидаемые числа, и собирает чистый объект.
export function parseSummary(value: unknown): WorkoutSummary | null {
  if (typeof value !== "object" || value === null) return null;
  const s = value as Record<string, unknown>;
  const issues = s.issues as Record<string, unknown> | undefined;
  const fields = [s.reps, s.good_reps, s.duration_sec, s.avg_depth_angle, s.best_depth_angle, s.avg_rep_sec];
  if (!EXERCISE_IDS.includes(s.exercise as string) || !fields.every(isNumberOrNull)) return null;
  if (typeof s.reps !== "number" || typeof s.good_reps !== "number" || typeof s.duration_sec !== "number") return null;
  if (!issues || ![issues.shallow, issues.back, issues.body].every((v) => typeof v === "number" && isNumberOrNull(v))) {
    return null;
  }
  return {
    exercise: s.exercise as WorkoutSummary["exercise"],
    reps: s.reps,
    good_reps: s.good_reps,
    duration_sec: s.duration_sec,
    avg_depth_angle: s.avg_depth_angle as number | null,
    best_depth_angle: s.best_depth_angle as number | null,
    avg_rep_sec: s.avg_rep_sec as number | null,
    issues: { shallow: issues.shallow as number, back: issues.back as number, body: issues.body as number },
  };
}

export function isCoachNote(value: unknown): value is CoachNote {
  if (typeof value !== "object" || value === null) return false;
  const n = value as Partial<CoachNote>;
  return (
    typeof n.title === "string" &&
    typeof n.progress_note === "string" &&
    Array.isArray(n.tips) &&
    n.tips.every((t) => typeof t === "string") &&
    Array.isArray(n.next_workout) &&
    n.next_workout.every(
      (w) => typeof w?.exercise === "string" && typeof w.sets === "number" && typeof w.reps === "number" && typeof w.rest_sec === "number",
    )
  );
}
