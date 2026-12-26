// Логика счёта повторов. Здесь нет ничего про камеру: только точки тела и числа.
// Все пороги собраны в EXERCISES, чтобы их было легко подбирать по своим видео (Этап 3).

export type Point = { x: number; y: number; visibility?: number };

export type ExerciseId = "squat" | "pushup";

export type IssueId = "shallow" | "back" | "body";

type ExerciseConfig = {
  name: string;
  // Три точки угла: [начало, вершина, конец] для левой и правой стороны.
  left: [number, number, number];
  right: [number, number, number];
  // Угол, выше которого человек «вверху», и ниже которого «внизу».
  upAngle: number;
  downAngle: number;
  // Если в самой нижней точке угол больше этого числа, повтор засчитан, но неглубокий.
  goodDepthAngle: number;
};

// Номера точек MediaPipe Pose: 11/12 плечи, 13/14 локти, 15/16 запястья,
// 23/24 бёдра, 25/26 колени, 27/28 лодыжки (нечётные — левая сторона).
export const EXERCISES: Record<ExerciseId, ExerciseConfig> = {
  squat: {
    name: "Приседания",
    left: [23, 25, 27],
    right: [24, 26, 28],
    upAngle: 160,
    downAngle: 110,
    goodDepthAngle: 95,
  },
  pushup: {
    name: "Отжимания",
    left: [11, 13, 15],
    right: [12, 14, 16],
    upAngle: 150,
    downAngle: 100,
    goodDepthAngle: 90,
  },
};

// Пороги техники.
const MAX_BACK_LEAN = 50; // приседания: наклон корпуса от вертикали, градусы
const MIN_BODY_LINE = 155; // отжимания: угол плечо–бедро–лодыжка, градусы

// Защита от дрожания точек и двойного счёта.
const SMOOTHING = 0.5; // доля нового значения в сглаженном угле
const FRAMES_TO_SWITCH = 3; // столько кадров подряд нужно, чтобы сменить «вверху» на «внизу» и обратно
const MIN_REP_MS = 500; // повтор быстрее этого не засчитывается
const MIN_VISIBILITY = 0.5;

export const ISSUE_TEXT: Record<IssueId, string> = {
  shallow: "Можно глубже",
  back: "Грудь выше, спина ровнее",
  body: "Держи тело прямой линией",
};

export type Rep = {
  minAngle: number;
  issues: IssueId[];
  durationMs: number;
};

export type CounterState = {
  exercise: ExerciseId;
  phase: "up" | "down";
  smoothedAngle: number | null;
  framesInNewPhase: number;
  phaseStartedAt: number;
  repStartedAt: number | null;
  minAngle: number;
  currentIssues: Set<IssueId>;
  reps: Rep[];
  lastFeedback: string | null;
  visible: boolean;
  side: [number, number, number] | null;
};

export function createCounter(exercise: ExerciseId): CounterState {
  return {
    exercise,
    phase: "up",
    smoothedAngle: null,
    framesInNewPhase: 0,
    phaseStartedAt: 0,
    repStartedAt: null,
    minAngle: 180,
    currentIssues: new Set(),
    reps: [],
    lastFeedback: null,
    visible: false,
    side: null,
  };
}

// Угол в вершине b между отрезками b→a и b→c, в градусах.
// Координаты должны быть в пикселях: иначе углы на неквадратном видео искажаются.
export function angleAt(a: Point, b: Point, c: Point): number {
  const ab = Math.atan2(a.y - b.y, a.x - b.x);
  const cb = Math.atan2(c.y - b.y, c.x - b.x);
  let deg = Math.abs(((ab - cb) * 180) / Math.PI);
  if (deg > 180) deg = 360 - deg;
  return deg;
}

// Наклон отрезка снизу вверх (от бедра к плечу) относительно вертикали.
function leanFromVertical(bottom: Point, top: Point): number {
  const dx = top.x - bottom.x;
  const dy = bottom.y - top.y; // на картинке y растёт вниз
  return Math.abs((Math.atan2(dx, dy) * 180) / Math.PI);
}

function sideVisibility(points: Point[], ids: number[]): number {
  return Math.min(...ids.map((id) => points[id]?.visibility ?? 0));
}

// Выбираем сторону тела, которую камера видит лучше.
function pickSide(points: Point[], cfg: ExerciseConfig): [number, number, number] | null {
  const left = sideVisibility(points, cfg.left);
  const right = sideVisibility(points, cfg.right);
  const best = left >= right ? cfg.left : cfg.right;
  return Math.max(left, right) >= MIN_VISIBILITY ? best : null;
}

function techniqueIssues(points: Point[], exercise: ExerciseId, side: [number, number, number]): IssueId[] {
  const leftSide = side === EXERCISES[exercise].left;
  const shoulder = points[leftSide ? 11 : 12];
  const hip = points[leftSide ? 23 : 24];
  const ankle = points[leftSide ? 27 : 28];
  if (exercise === "squat") {
    return leanFromVertical(hip, shoulder) > MAX_BACK_LEAN ? ["back"] : [];
  }
  if ((ankle.visibility ?? 0) < MIN_VISIBILITY) return [];
  return angleAt(shoulder, hip, ankle) < MIN_BODY_LINE ? ["body"] : [];
}

export type FrameInfo = {
  angle: number | null;
  liveIssues: IssueId[];
  newRep: Rep | null;
};

// Обрабатывает один кадр. points — точки в пикселях, now — время кадра в миллисекундах.
export function updateCounter(state: CounterState, points: Point[] | null, now: number): FrameInfo {
  const cfg = EXERCISES[state.exercise];
  const side = points ? pickSide(points, cfg) : null;
  state.visible = side !== null;
  state.side = side;
  if (!points || !side) {
    return { angle: state.smoothedAngle, liveIssues: [], newRep: null };
  }

  const raw = angleAt(points[side[0]], points[side[1]], points[side[2]]);
  state.smoothedAngle = state.smoothedAngle === null ? raw : state.smoothedAngle + SMOOTHING * (raw - state.smoothedAngle);
  const angle = state.smoothedAngle;

  let liveIssues: IssueId[] = [];
  if (state.phase === "down") {
    state.minAngle = Math.min(state.minAngle, angle);
    liveIssues = techniqueIssues(points, state.exercise, side);
    liveIssues.forEach((issue) => state.currentIssues.add(issue));
  }

  // Гистерезис: между downAngle и upAngle состояние не меняется, поэтому дрожание не даёт лишних повторов.
  const wantsSwitch = state.phase === "up" ? angle < cfg.downAngle : angle > cfg.upAngle;
  state.framesInNewPhase = wantsSwitch ? state.framesInNewPhase + 1 : 0;

  let newRep: Rep | null = null;
  if (state.framesInNewPhase >= FRAMES_TO_SWITCH) {
    state.framesInNewPhase = 0;
    if (state.phase === "up") {
      state.phase = "down";
      state.repStartedAt = state.phaseStartedAt;
      state.minAngle = angle;
      state.currentIssues = new Set(techniqueIssues(points, state.exercise, side));
    } else {
      state.phase = "up";
      const durationMs = now - (state.repStartedAt ?? now);
      if (durationMs >= MIN_REP_MS) {
        const issues = [...state.currentIssues];
        if (state.minAngle > cfg.goodDepthAngle) issues.unshift("shallow");
        newRep = { minAngle: Math.round(state.minAngle), issues, durationMs: Math.round(durationMs) };
        state.reps.push(newRep);
        state.lastFeedback = issues.length ? ISSUE_TEXT[issues[0]] : "Отлично!";
      }
    }
    state.phaseStartedAt = now;
  } else if (!wantsSwitch && state.phase === "up") {
    // Пока человек стоит вверху, запоминаем, когда он начал опускаться.
    state.phaseStartedAt = now;
  }

  return { angle, liveIssues, newRep };
}

export type WorkoutSummary = {
  exercise: ExerciseId;
  reps: number;
  good_reps: number;
  duration_sec: number;
  avg_depth_angle: number | null;
  best_depth_angle: number | null;
  avg_rep_sec: number | null;
  issues: Record<IssueId, number>;
};

export function summarize(state: CounterState, durationMs: number): WorkoutSummary {
  const reps = state.reps;
  const issues: Record<IssueId, number> = { shallow: 0, back: 0, body: 0 };
  reps.forEach((rep) => rep.issues.forEach((issue) => issues[issue]++));
  const avg = (values: number[]) => (values.length ? values.reduce((s, v) => s + v, 0) / values.length : null);
  const avgDepth = avg(reps.map((r) => r.minAngle));
  const avgRep = avg(reps.map((r) => r.durationMs / 1000));
  return {
    exercise: state.exercise,
    reps: reps.length,
    good_reps: reps.filter((r) => r.issues.length === 0).length,
    duration_sec: Math.round(durationMs / 1000),
    avg_depth_angle: avgDepth === null ? null : Math.round(avgDepth),
    best_depth_angle: reps.length ? Math.min(...reps.map((r) => r.minAngle)) : null,
    avg_rep_sec: avgRep === null ? null : Math.round(avgRep * 10) / 10,
    issues,
  };
}
