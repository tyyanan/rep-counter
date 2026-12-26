"use client";

import { useCallback, useEffect, useRef, useState } from "react";
import type { PoseLandmarker } from "@mediapipe/tasks-vision";
import type { CoachNote } from "@/lib/coach";
import {
  createCounter,
  EXERCISES,
  ISSUE_TEXT,
  summarize,
  updateCounter,
  type CounterState,
  type ExerciseId,
  type IssueId,
  type Point,
  type Rep,
  type WorkoutSummary,
} from "@/lib/counter";
import { drawSkeleton, loadPoseLandmarker } from "@/lib/pose";

type Status = "idle" | "loading" | "running" | "finished";
type Source = "camera" | "file";

type LiveView = {
  reps: number;
  angle: number | null;
  phase: "up" | "down";
  visible: boolean;
  hint: string | null;
  feedback: string | null;
};

const EMPTY_VIEW: LiveView = { reps: 0, angle: null, phase: "up", visible: false, hint: null, feedback: null };
const MAX_ANGLE_SAMPLES = 20_000;

function cameraErrorMessage(error: unknown): string {
  const name = (error as Error)?.name;
  if (name === "NotAllowedError" || name === "SecurityError") {
    return "Доступ к камере запрещён. Разреши камеру в настройках браузера и нажми «Начать» ещё раз.";
  }
  if (name === "NotFoundError" || name === "OverconstrainedError") {
    return "Камера не найдена. Подключи камеру или загрузи видео файлом.";
  }
  if (name === "NotReadableError") {
    return "Камера занята другим приложением. Закрой его и попробуй снова.";
  }
  return "Не удалось включить камеру. Попробуй другой браузер или загрузи видео файлом.";
}

export default function WorkoutPage() {
  const [exercise, setExercise] = useState<ExerciseId>("squat");
  const [source, setSource] = useState<Source>("camera");
  const [status, setStatus] = useState<Status>("idle");
  const [error, setError] = useState<string | null>(null);
  const [debug, setDebug] = useState(false);
  const [view, setView] = useState<LiveView>(EMPTY_VIEW);
  const [reps, setReps] = useState<Rep[]>([]);
  const [summary, setSummary] = useState<WorkoutSummary | null>(null);
  const [angles, setAngles] = useState<[number, number][]>([]);
  const [note, setNote] = useState<CoachNote | null>(null);
  const [noteError, setNoteError] = useState<string | null>(null);
  const [noteLoading, setNoteLoading] = useState(false);

  const videoRef = useRef<HTMLVideoElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  const landmarkerRef = useRef<PoseLandmarker | null>(null);
  const counterRef = useRef<CounterState>(createCounter("squat"));
  const streamRef = useRef<MediaStream | null>(null);
  const fileUrlRef = useRef<string | null>(null);
  const rafRef = useRef<number | null>(null);
  const startedAtRef = useRef(0);
  const lastVideoTimeRef = useRef(-1);
  const anglesRef = useRef<[number, number][]>([]);
  const debugRef = useRef(debug);
  const sourceRef = useRef(source);

  useEffect(() => {
    debugRef.current = debug;
  }, [debug]);
  useEffect(() => {
    sourceRef.current = source;
  }, [source]);

  const stopMedia = useCallback(() => {
    if (rafRef.current !== null) cancelAnimationFrame(rafRef.current);
    rafRef.current = null;
    streamRef.current?.getTracks().forEach((track) => track.stop());
    streamRef.current = null;
    const video = videoRef.current;
    if (video) {
      video.pause();
      video.srcObject = null;
      video.removeAttribute("src");
      video.load();
    }
    if (fileUrlRef.current) URL.revokeObjectURL(fileUrlRef.current);
    fileUrlRef.current = null;
  }, []);

  useEffect(() => stopMedia, [stopMedia]);

  const askCoach = useCallback(async (data: WorkoutSummary) => {
    setNoteLoading(true);
    setNoteError(null);
    setNote(null);
    try {
      const response = await fetch("/api/coach", {
        method: "POST",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify({ summary: data }),
      });
      const result = await response.json().catch(() => null);
      if (!response.ok || !result) {
        throw new Error(result?.error ?? "Тренер сейчас не отвечает. Попробуй позже.");
      }
      setNote(result as CoachNote);
    } catch (e) {
      setNoteError(e instanceof Error && e.message !== "Failed to fetch" ? e.message : "Нет связи с сервером. Проверь интернет.");
    } finally {
      setNoteLoading(false);
    }
  }, []);

  const finish = useCallback(() => {
    const now = sourceRef.current === "file" ? (videoRef.current?.currentTime ?? 0) * 1000 : performance.now();
    stopMedia();
    const result = summarize(counterRef.current, Math.max(0, now - startedAtRef.current));
    setSummary(result);
    setReps([...counterRef.current.reps]);
    setAngles([...anglesRef.current]);
    setStatus("finished");
    void askCoach(result);
  }, [askCoach, stopMedia]);

  const loop = useCallback(() => {
    const video = videoRef.current;
    const canvas = canvasRef.current;
    const landmarker = landmarkerRef.current;
    if (!video || !canvas || !landmarker) return;

    if (video.readyState >= 2 && video.currentTime !== lastVideoTimeRef.current && video.videoWidth > 0) {
      lastVideoTimeRef.current = video.currentTime;
      const width = video.videoWidth;
      const height = video.videoHeight;
      if (canvas.width !== width || canvas.height !== height) {
        canvas.width = width;
        canvas.height = height;
      }
      // Время кадра: для файла берём время внутри видео, чтобы длительность повторов была честной.
      const frameTime = sourceRef.current === "file" ? video.currentTime * 1000 : performance.now();
      const result = landmarker.detectForVideo(video, performance.now());
      const raw = result.landmarks[0];
      const points: Point[] | null = raw
        ? raw.map((p) => ({ x: p.x * width, y: p.y * height, visibility: p.visibility }))
        : null;

      const counter = counterRef.current;
      const info = updateCounter(counter, points, frameTime);
      if (info.angle !== null && counter.visible && anglesRef.current.length < MAX_ANGLE_SAMPLES) {
        anglesRef.current.push([(frameTime - startedAtRef.current) / 1000, Math.round(info.angle)]);
      }

      const ctx = canvas.getContext("2d");
      if (ctx) {
        ctx.clearRect(0, 0, width, height);
        if (points) drawSkeleton(ctx, points, counter.side ?? []);
      }

      if (info.newRep) setReps([...counter.reps]);
      const hint = info.liveIssues.length ? ISSUE_TEXT[info.liveIssues[0]] : null;
      const angle = info.angle === null ? null : Math.round(info.angle);
      setView((prev) =>
        prev.reps === counter.reps.length &&
        prev.angle === angle &&
        prev.phase === counter.phase &&
        prev.visible === counter.visible &&
        prev.hint === hint &&
        prev.feedback === counter.lastFeedback
          ? prev
          : { reps: counter.reps.length, angle, phase: counter.phase, visible: counter.visible, hint, feedback: counter.lastFeedback },
      );
    }
    rafRef.current = requestAnimationFrame(loop);
  }, []);

  const start = useCallback(
    async (file?: File) => {
      setError(null);
      setSummary(null);
      setNote(null);
      setNoteError(null);
      setReps([]);
      setAngles([]);
      setView(EMPTY_VIEW);
      setStatus("loading");
      stopMedia();

      try {
        landmarkerRef.current = await loadPoseLandmarker();
      } catch (e) {
        console.error(e);
        setError("Не удалось загрузить распознавание позы. Проверь интернет и обнови страницу.");
        setStatus("idle");
        return;
      }

      const video = videoRef.current;
      if (!video) return;
      try {
        if (file) {
          const url = URL.createObjectURL(file);
          fileUrlRef.current = url;
          video.src = url;
        } else {
          if (!navigator.mediaDevices?.getUserMedia) {
            setError("Камера работает только на защищённом сайте (https) или на localhost. Можно загрузить видео файлом.");
            setStatus("idle");
            return;
          }
          const stream = await navigator.mediaDevices.getUserMedia({
            video: { facingMode: "user", width: { ideal: 640 }, height: { ideal: 480 } },
            audio: false,
          });
          streamRef.current = stream;
          video.srcObject = stream;
        }
        await video.play();
      } catch (e) {
        console.error(e);
        stopMedia();
        setError(file ? "Не удалось открыть видео. Попробуй файл MP4 или WebM." : cameraErrorMessage(e));
        setStatus("idle");
        return;
      }

      counterRef.current = createCounter(exercise);
      anglesRef.current = [];
      lastVideoTimeRef.current = -1;
      startedAtRef.current = file ? 0 : performance.now();
      setStatus("running");
      rafRef.current = requestAnimationFrame(loop);
    },
    [exercise, loop, stopMedia],
  );

  const running = status === "running" || status === "loading";
  const cfg = EXERCISES[exercise];

  return (
    <div className="space-y-5">
      <div className="flex flex-wrap items-center gap-3">
        <div className="flex rounded-full border border-edge bg-panel p-1" role="group" aria-label="Упражнение">
          {(Object.keys(EXERCISES) as ExerciseId[]).map((id) => (
            <button
              key={id}
              type="button"
              disabled={running}
              onClick={() => setExercise(id)}
              className={`rounded-full px-4 py-2 font-semibold disabled:opacity-60 ${
                exercise === id ? "bg-lime text-ink" : "text-soft hover:text-text"
              }`}
            >
              {EXERCISES[id].name}
            </button>
          ))}
        </div>
        <div className="flex rounded-full border border-edge bg-panel p-1" role="group" aria-label="Источник видео">
          {(
            [
              ["camera", "Камера"],
              ["file", "Видеофайл"],
            ] as const
          ).map(([id, label]) => (
            <button
              key={id}
              type="button"
              disabled={running}
              onClick={() => setSource(id)}
              className={`rounded-full px-4 py-2 text-sm font-semibold disabled:opacity-60 ${
                source === id ? "bg-edge text-text" : "text-soft hover:text-text"
              }`}
            >
              {label}
            </button>
          ))}
        </div>
        <label className="ml-auto flex cursor-pointer items-center gap-2 text-sm text-soft">
          <input type="checkbox" checked={debug} onChange={(e) => setDebug(e.target.checked)} className="accent-lime" />
          Режим debug
        </label>
      </div>

      <div className="relative overflow-hidden rounded-2xl border border-edge bg-black">
        <div className={`relative ${source === "camera" ? "-scale-x-100" : ""}`}>
          <video ref={videoRef} muted playsInline onEnded={finish} className="block aspect-[4/3] w-full object-contain" />
          <canvas ref={canvasRef} className="pointer-events-none absolute inset-0 h-full w-full object-contain" />
        </div>

        {status === "running" && (
          <>
            <div className="absolute left-3 top-3 rounded-2xl bg-ink/80 px-5 py-3 text-center">
              <div className="text-5xl font-extrabold tabular-nums text-lime" aria-live="polite">
                {view.reps}
              </div>
              <div className="text-xs text-soft">{cfg.name.toLowerCase()}</div>
            </div>
            {(view.hint || view.feedback) && (
              <div className="absolute inset-x-3 bottom-3 rounded-xl bg-ink/85 px-4 py-3 text-center text-lg font-semibold">
                {view.hint ? <span className="text-warn">{view.hint}</span> : <span>{view.feedback}</span>}
              </div>
            )}
            {!view.visible && (
              <div className="absolute inset-x-3 top-1/2 -translate-y-1/2 rounded-xl bg-ink/85 px-4 py-3 text-center">
                Отойди подальше: нужно, чтобы {exercise === "squat" ? "бёдра, колени и лодыжки" : "плечи, локти и запястья"}{" "}
                были в кадре.
              </div>
            )}
            {debug && (
              <div className="absolute right-3 top-3 space-y-0.5 rounded-xl bg-ink/85 px-3 py-2 font-mono text-xs">
                <div>угол: {view.angle ?? "—"}°</div>
                <div>состояние: {view.phase === "up" ? "вверху" : "внизу"}</div>
                <div>
                  пороги: вниз &lt;{cfg.downAngle}°, вверх &gt;{cfg.upAngle}°
                </div>
                <div>тело в кадре: {view.visible ? "да" : "нет"}</div>
              </div>
            )}
          </>
        )}

        {status !== "running" && (
          <div className="absolute inset-0 flex flex-col items-center justify-center gap-3 bg-ink/70 p-6 text-center">
            {status === "loading" ? (
              <p className="text-lg">Загружаю распознавание позы…</p>
            ) : (
              <>
                <p className="max-w-md text-soft">
                  {source === "camera"
                    ? "Поставь телефон боком к себе на 2–3 метра, чтобы всё тело было в кадре."
                    : "Загрузи видео тренировки, снятое сбоку. Так удобно проверять точность счёта."}
                </p>
                <button
                  type="button"
                  onClick={() => (source === "camera" ? void start() : fileRef.current?.click())}
                  className="rounded-full bg-lime px-8 py-4 text-lg font-bold text-ink hover:bg-lime-dark"
                >
                  {status === "finished" ? "Ещё подход" : source === "camera" ? "Начать" : "Выбрать видео"}
                </button>
                <p className="text-xs text-soft">Видео не покидает Ваш телефон.</p>
              </>
            )}
          </div>
        )}
      </div>

      <input
        ref={fileRef}
        type="file"
        accept="video/*"
        className="hidden"
        onChange={(e) => {
          const file = e.target.files?.[0];
          e.target.value = "";
          if (file) void start(file);
        }}
      />

      {error && (
        <p role="alert" className="rounded-xl border border-danger/40 bg-danger/10 px-4 py-3 text-danger">
          {error}
        </p>
      )}

      {status === "running" && (
        <button
          type="button"
          onClick={finish}
          className="w-full rounded-full border border-lime py-4 text-lg font-bold text-lime hover:bg-lime hover:text-ink"
        >
          Закончить подход
        </button>
      )}

      {summary && <SummaryCards summary={summary} />}

      {status === "finished" && (
        <CoachCard
          note={note}
          loading={noteLoading}
          error={noteError}
          onRetry={() => summary && void askCoach(summary)}
        />
      )}

      {debug && reps.length > 0 && <RepTable reps={reps} />}
      {debug && status === "finished" && angles.length > 1 && (
        <AngleChart angles={angles} downAngle={cfg.downAngle} upAngle={cfg.upAngle} goodDepth={cfg.goodDepthAngle} />
      )}
    </div>
  );
}

function SummaryCards({ summary }: { summary: WorkoutSummary }) {
  const issueEntries = (Object.entries(summary.issues) as [IssueId, number][]).filter(([, n]) => n > 0);
  const stats = [
    { label: "Повторов", value: summary.reps },
    { label: "Без замечаний", value: summary.good_reps },
    { label: "Время", value: `${summary.duration_sec} с` },
    { label: "Средняя глубина", value: summary.avg_depth_angle === null ? "—" : `${summary.avg_depth_angle}°` },
  ];
  return (
    <section className="space-y-3">
      <h2 className="text-xl font-bold">Итог: {EXERCISES[summary.exercise].name.toLowerCase()}</h2>
      <div className="grid grid-cols-2 gap-3 sm:grid-cols-4">
        {stats.map((s) => (
          <div key={s.label} className="rounded-2xl border border-edge bg-panel p-4">
            <div className="text-2xl font-extrabold tabular-nums text-lime">{s.value}</div>
            <div className="text-sm text-soft">{s.label}</div>
          </div>
        ))}
      </div>
      {issueEntries.length > 0 && (
        <ul className="space-y-1 rounded-2xl border border-edge bg-panel p-4 text-sm">
          {issueEntries.map(([id, n]) => (
            <li key={id}>
              <span className="text-warn">{ISSUE_TEXT[id]}</span> — {n} из {summary.reps}
            </li>
          ))}
        </ul>
      )}
      <p className="text-xs text-soft">Глубина — угол в {summary.exercise === "squat" ? "колене" : "локте"} в нижней точке: чем меньше, тем глубже.</p>
    </section>
  );
}

function CoachCard({
  note,
  loading,
  error,
  onRetry,
}: {
  note: CoachNote | null;
  loading: boolean;
  error: string | null;
  onRetry: () => void;
}) {
  return (
    <section className="space-y-3 rounded-2xl border border-edge bg-panel p-5">
      <h2 className="text-xl font-bold">Заметка тренера</h2>
      {loading && <p className="text-soft">Тренер смотрит на цифры…</p>}
      {error && (
        <div className="space-y-2">
          <p className="text-danger">{error}</p>
          <button type="button" onClick={onRetry} className="rounded-full border border-edge px-4 py-2 text-sm hover:border-lime">
            Попробовать снова
          </button>
        </div>
      )}
      {note && (
        <div className="space-y-4">
          <div>
            <h3 className="text-lg font-semibold text-lime">{note.title}</h3>
            <p>{note.progress_note}</p>
          </div>
          {note.tips.length > 0 && (
            <ul className="list-disc space-y-1 pl-5">
              {note.tips.map((tip) => (
                <li key={tip}>{tip}</li>
              ))}
            </ul>
          )}
          {note.next_workout.length > 0 && (
            <div>
              <h3 className="mb-2 font-semibold">Следующая тренировка</h3>
              <div className="grid gap-2 sm:grid-cols-3">
                {note.next_workout.map((w, i) => (
                  <div key={i} className="rounded-xl border border-edge p-3">
                    <div className="font-semibold">{EXERCISES[w.exercise as ExerciseId]?.name ?? w.exercise}</div>
                    <div className="text-sm text-soft">
                      {w.sets} × {w.reps}, отдых {w.rest_sec} с
                    </div>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      )}
      <p className="text-xs text-soft">Подсказки по технике, не медицинский совет.</p>
    </section>
  );
}

function RepTable({ reps }: { reps: Rep[] }) {
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Повторы (debug)</h2>
      <div className="overflow-x-auto rounded-2xl border border-edge">
        <table className="w-full text-left font-mono text-sm">
          <thead className="bg-panel text-soft">
            <tr>
              <th className="px-3 py-2">№</th>
              <th className="px-3 py-2">мин. угол</th>
              <th className="px-3 py-2">длительность</th>
              <th className="px-3 py-2">замечания</th>
            </tr>
          </thead>
          <tbody>
            {reps.map((rep, i) => (
              <tr key={i} className="border-t border-edge">
                <td className="px-3 py-1.5">{i + 1}</td>
                <td className="px-3 py-1.5">{rep.minAngle}°</td>
                <td className="px-3 py-1.5">{(rep.durationMs / 1000).toFixed(1)} с</td>
                <td className="px-3 py-1.5">{rep.issues.map((id) => ISSUE_TEXT[id]).join(", ") || "—"}</td>
              </tr>
            ))}
          </tbody>
        </table>
      </div>
    </section>
  );
}

// График угла по кадрам с линиями порогов: пригодится для таблицы порогов и портфолио.
function AngleChart({
  angles,
  downAngle,
  upAngle,
  goodDepth,
}: {
  angles: [number, number][];
  downAngle: number;
  upAngle: number;
  goodDepth: number;
}) {
  const W = 800;
  const H = 260;
  const pad = 32;
  const t0 = angles[0][0];
  const t1 = angles[angles.length - 1][0];
  const span = Math.max(t1 - t0, 0.001);
  const x = (t: number) => pad + ((t - t0) / span) * (W - pad * 2);
  const y = (a: number) => pad + ((180 - a) / 180) * (H - pad * 2);
  const path = angles.map(([t, a], i) => `${i ? "L" : "M"}${x(t).toFixed(1)},${y(a).toFixed(1)}`).join(" ");
  const lines = [
    { value: upAngle, label: `вверх ${upAngle}°`, color: "#a3e635" },
    { value: downAngle, label: `вниз ${downAngle}°`, color: "#fbbf24" },
    { value: goodDepth, label: `глубоко ${goodDepth}°`, color: "#fca5a5" },
  ];
  return (
    <section className="space-y-2">
      <h2 className="font-semibold">Угол сустава по времени (debug)</h2>
      <svg viewBox={`0 0 ${W} ${H}`} className="w-full rounded-2xl border border-edge bg-panel" role="img" aria-label="График угла сустава">
        {lines.map((l) => (
          <g key={l.label}>
            <line x1={pad} x2={W - pad} y1={y(l.value)} y2={y(l.value)} stroke={l.color} strokeDasharray="6 4" strokeWidth="1.5" />
            <text x={W - pad} y={y(l.value) - 4} fill={l.color} fontSize="12" textAnchor="end">
              {l.label}
            </text>
          </g>
        ))}
        <path d={path} fill="none" stroke="#eef3f8" strokeWidth="2" />
        <text x={pad} y={H - 8} fill="#9fb0c3" fontSize="12">
          0 с
        </text>
        <text x={W - pad} y={H - 8} fill="#9fb0c3" fontSize="12" textAnchor="end">
          {span.toFixed(0)} с
        </text>
      </svg>
    </section>
  );
}
