/**
 * Unique names for data a test creates, so reruns and parallel runs never collide and
 * leftovers are easy to recognise and clean up by hand: "AUTO-<yyyyMMddHHmmssSSS>" plus an optional label.
 */
export const AUTO_PREFIX = 'AUTO-';

export function uniqueName(label?: string, now: Date = new Date()): string {
  const p = (n: number, w = 2) => String(n).padStart(w, '0');
  const stamp =
    `${now.getUTCFullYear()}${p(now.getUTCMonth() + 1)}${p(now.getUTCDate())}` +
    `${p(now.getUTCHours())}${p(now.getUTCMinutes())}${p(now.getUTCSeconds())}${p(now.getUTCMilliseconds(), 3)}`;
  return `${AUTO_PREFIX}${stamp}${label ? `-${label}` : ''}`;
}
