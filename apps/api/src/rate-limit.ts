// Counts attempts per key in a sliding window. Refused attempts are not counted, so someone who
// keeps trying is let in again as soon as the window allows, not later.
export function createRateLimit({
  limit,
  windowMs,
  now,
}: {
  limit: number;
  windowMs: number;
  now: () => number;
}) {
  const attempts = new Map<string, number[]>();

  return {
    // Returns undefined when the attempt is allowed, otherwise the whole seconds until it would be.
    attempt(key: string): number | undefined {
      const current = now();
      const recent = (attempts.get(key) ?? []).filter((at) => current - at < windowMs);
      const oldest = recent[0];
      if (recent.length >= limit && oldest !== undefined) {
        attempts.set(key, recent);
        return Math.ceil((oldest + windowMs - current) / 1000);
      }
      recent.push(current);
      attempts.set(key, recent);
      return undefined;
    },
  };
}
