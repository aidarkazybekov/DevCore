// Limits for the two routes that spend money or credits: /api/ask (Claude) and
// /api/run (JDoodle). Daily counters reset at 00:00 UTC.
export const DAILY_LIMITS = {
  ask: { perIp: 15, total: 100 },
  run: { perIp: 30, total: 150 },
} as const;

// Text sizes are in characters. The longest lesson needs 38 / 762 / 483 / 5311
// for title / summary / tip / code.
export const INPUT_LIMITS = {
  questionsPerTopic: 3,
  question: 1000,
  answer: 4000,
  title: 200,
  summary: 2000,
  deepDive: 2400,
  tip: 1000,
  code: 20_000,
  bodyBytes: 64 * 1024,
} as const;
