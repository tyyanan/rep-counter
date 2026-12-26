// Простой лимит заметок тренера в день. Счётчик живёт в памяти сервера,
// поэтому обнуляется при перезапуске и не общий для разных копий сервера на Vercel.

const DAILY_LIMIT = 20;

let currentDay = "";
const usedByIp = new Map<string, number>();

function resetIfNewDay() {
  const today = new Date().toISOString().slice(0, 10);
  if (today !== currentDay) {
    currentDay = today;
    usedByIp.clear();
  }
}

export function takeSlot(ip: string): boolean {
  resetIfNewDay();
  const used = usedByIp.get(ip) ?? 0;
  if (used >= DAILY_LIMIT) return false;
  usedByIp.set(ip, used + 1);
  return true;
}

// Возвращает попытку, если заметка не получилась не по вине пользователя.
export function releaseSlot(ip: string) {
  const used = usedByIp.get(ip) ?? 0;
  if (used > 0) usedByIp.set(ip, used - 1);
}
