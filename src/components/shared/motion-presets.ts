// Shared timings keep short interactions and section entrances consistent.
export const motionEase: [number, number, number, number] = [0.22, 1, 0.36, 1];
export const motionTiming = {
  interaction: 0.16,
  reveal: 0.3,
  stagger: 0.05,
} as const;
