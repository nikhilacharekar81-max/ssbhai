export const PREPARE_LABELS = {
  start: 'Sheru is preparing for run...',
  characters: 'Dressing Sheru Bhai & Tax Inspector...',
  world: 'Loading 3D Buses, Traffic Signals & Trees...',
  prewarm: 'Preparing Mumbai Boulevard & Routes...',
  shaders: 'Warming up Engine for Smooth Gameplay...',
  ready: 'Ready to Run!',
} as const;

export function computeStepProgress(
  done: number,
  total: number,
  rangeStart: number,
  rangeEnd: number,
): number {
  const safeTotal = Math.max(1, total);
  const ratio = Math.max(0, Math.min(1, done / safeTotal));
  const val = rangeStart + (rangeEnd - rangeStart) * ratio;
  return Math.max(0, Math.min(1, Math.round(val * 1000) / 1000));
}

export function formatLoadPercent(progress: number): number {
  if (!Number.isFinite(progress)) return 0;
  return Math.max(0, Math.min(100, Math.round(progress * 100)));
}
