// Calls a function a fixed number of times a second, without drifting.

export interface Loop {
  stop(): void;
}

/**
 * Runs `step` `rate` times a second. Timers are never exact, so this keeps its
 * own schedule: a late step is followed by a shorter wait, and the long-run
 * rate stays true. If the machine stalls badly, missed steps are skipped
 * rather than run all at once.
 */
export const runLoop = (rate: number, step: () => void, now: () => number = () => performance.now()): Loop => {
  const interval = 1000 / rate;
  let next = now() + interval;
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;

  const turn = (): void => {
    if (stopped) return;
    let ran = 0;
    while (now() >= next && ran < 4) {
      step();
      next += interval;
      ran++;
    }
    const t = now();
    if (t - next > interval * 4) next = t + interval;
    timer = setTimeout(turn, Math.max(0, next - t));
  };
  timer = setTimeout(turn, interval);

  return {
    stop() {
      stopped = true;
      if (timer !== undefined) clearTimeout(timer);
    },
  };
};
