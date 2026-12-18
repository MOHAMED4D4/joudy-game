// Home-page countdown: it ends exactly COUNTDOWN_DAYS after the build that goes live.
export const COUNTDOWN_DAYS = 7;

// To pin the countdown to a fixed moment instead, put its date here (for example
// '2026-12-25T17:10:00+02:00') and it wins over the build-time target.
export const COUNTDOWN_FIXED_END_ISO: string | null = null;

const DAY_MS = 24 * 60 * 60 * 1000;

export function resolveCountdownEndMs(buildTimeMs: number = Date.now()): number {
  if (COUNTDOWN_FIXED_END_ISO) {
    const fixed = new Date(COUNTDOWN_FIXED_END_ISO).getTime();
    if (Number.isFinite(fixed)) return fixed;
  }
  return buildTimeMs + COUNTDOWN_DAYS * DAY_MS;
}
