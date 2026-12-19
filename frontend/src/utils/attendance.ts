/** Pure 75% attendance math (mirrors backend services/academics.py). */
export function classesNeeded(attended: number, total: number, threshold = 0.75): number {
  if (total === 0) return 0;
  if (attended / total >= threshold) return 0;
  return Math.ceil((threshold * total - attended) / (1 - threshold));
}
export function safeToSkip(attended: number, total: number, threshold = 0.75): number {
  if (total === 0 || attended / total < threshold) return 0;
  return Math.floor(attended / threshold - total);
}
