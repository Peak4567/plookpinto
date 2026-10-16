const MONTHS = ['Jan', 'Feb', 'Mar', 'Apr', 'May', 'Jun', 'Jul', 'Aug', 'Sep', 'Oct', 'Nov', 'Dec'];

/** Mirrors the previous backend's TO_CHAR(created_at, 'DD Mon YYYY HH24:MI') formatting. */
export function formatDateTime(iso: string): string {
  const d = new Date(iso);
  const day = String(d.getDate()).padStart(2, '0');
  const month = MONTHS[d.getMonth()];
  const hours = String(d.getHours()).padStart(2, '0');
  const minutes = String(d.getMinutes()).padStart(2, '0');
  return `${day} ${month} ${d.getFullYear()} ${hours}:${minutes}`;
}

/** Mirrors TO_CHAR(created_at, 'YYYY-MM-DD'). */
export function formatDate(iso: string): string {
  const d = new Date(iso);
  return `${d.getFullYear()}-${String(d.getMonth() + 1).padStart(2, '0')}-${String(d.getDate()).padStart(2, '0')}`;
}

const TH_MONTHS_SHORT = ['ม.ค.', 'ก.พ.', 'มี.ค.', 'เม.ย.', 'พ.ค.', 'มิ.ย.', 'ก.ค.', 'ส.ค.', 'ก.ย.', 'ต.ค.', 'พ.ย.', 'ธ.ค.'];

/** Bangkok wall-clock parts (UTC+7, no DST) so output does not depend on the device timezone. */
function bkkParts(iso: string): { year: number; month: number; day: number; hour: number; minute: number } | null {
  const ms = Date.parse(iso);
  if (Number.isNaN(ms)) return null;
  const d = new Date(ms + 7 * 60 * 60 * 1000);
  return {
    year: d.getUTCFullYear(),
    month: d.getUTCMonth() + 1,
    day: d.getUTCDate(),
    hour: d.getUTCHours(),
    minute: d.getUTCMinutes(),
  };
}

/** `D ม.ค. YY` in Buddhist era (Asia/Bangkok). */
export function formatThaiDateShort(iso: string | null | undefined): string {
  const p = iso ? bkkParts(iso) : null;
  if (!p) return '—';
  return `${p.day} ${TH_MONTHS_SHORT[p.month - 1]} ${String((p.year + 543) % 100).padStart(2, '0')}`;
}

/** `HH:MM` (24 h, Asia/Bangkok). */
export function formatTimeHM(iso: string | null | undefined): string {
  const p = iso ? bkkParts(iso) : null;
  if (!p) return '—';
  return `${String(p.hour).padStart(2, '0')}:${String(p.minute).padStart(2, '0')}`;
}
