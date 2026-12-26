// Загрузка MediaPipe Pose Landmarker и рисование скелета. Работает только в браузере.
import { FilesetResolver, PoseLandmarker } from "@mediapipe/tasks-vision";
import type { Point } from "./counter";

let landmarkerPromise: Promise<PoseLandmarker> | null = null;

// Файлы движка и модели лежат в папке public, поэтому грузятся с нашего же сайта.
export function loadPoseLandmarker(): Promise<PoseLandmarker> {
  if (!landmarkerPromise) {
    landmarkerPromise = (async () => {
      const vision = await FilesetResolver.forVisionTasks("/mediapipe");
      const options = (delegate: "GPU" | "CPU") => ({
        baseOptions: { modelAssetPath: "/models/pose_landmarker_lite.task", delegate },
        runningMode: "VIDEO" as const,
        numPoses: 1,
      });
      try {
        return await PoseLandmarker.createFromOptions(vision, options("GPU"));
      } catch {
        // На некоторых телефонах видеокарта недоступна: тогда считаем на процессоре.
        return await PoseLandmarker.createFromOptions(vision, options("CPU"));
      }
    })();
    landmarkerPromise.catch(() => {
      landmarkerPromise = null;
    });
  }
  return landmarkerPromise;
}

// Линии скелета: пары номеров точек.
const BONES: [number, number][] = [
  [11, 12], [11, 13], [13, 15], [12, 14], [14, 16],
  [11, 23], [12, 24], [23, 24],
  [23, 25], [25, 27], [24, 26], [26, 28],
  [27, 31], [28, 32],
];

export function drawSkeleton(ctx: CanvasRenderingContext2D, points: Point[], highlight: number[]) {
  const scale = Math.max(ctx.canvas.width, ctx.canvas.height) / 640;
  ctx.lineCap = "round";
  for (const [a, b] of BONES) {
    const p = points[a];
    const q = points[b];
    if (!p || !q || (p.visibility ?? 0) < 0.4 || (q.visibility ?? 0) < 0.4) continue;
    const active = highlight.includes(a) && highlight.includes(b);
    ctx.strokeStyle = active ? "#a3e635" : "rgba(255,255,255,0.75)";
    ctx.lineWidth = (active ? 6 : 4) * scale;
    ctx.beginPath();
    ctx.moveTo(p.x, p.y);
    ctx.lineTo(q.x, q.y);
    ctx.stroke();
  }
  for (const id of new Set(BONES.flat())) {
    const p = points[id];
    if (!p || (p.visibility ?? 0) < 0.4) continue;
    ctx.fillStyle = highlight.includes(id) ? "#a3e635" : "#ffffff";
    ctx.beginPath();
    ctx.arc(p.x, p.y, 5 * scale, 0, Math.PI * 2);
    ctx.fill();
  }
}
