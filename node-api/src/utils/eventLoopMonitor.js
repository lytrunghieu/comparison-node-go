const { monitorEventLoopDelay } = require('perf_hooks');

/**
 * Executes a sync or async task while measuring total duration and
 * event loop delay (maxMs, meanMs).
 */
async function measureWithEventLoopLag(fn) {
  const histogram = monitorEventLoopDelay({ resolution: 10 });
  histogram.enable();

  // Wait one timer tick so the histogram baseline is initialized before reset.
  await new Promise((resolve) => setTimeout(resolve, 0));
  histogram.reset();

  // Track 10ms timer drift alongside the histogram to capture both short and long stalls.
  let probeMaxMs = 0;
  let probeSumMs = 0;
  let probeCount = 0;
  const intervalMs = 10;
  let lastTick = performance.now();
  const timer = setInterval(() => {
    const now = performance.now();
    const drift = Math.max(0, now - lastTick - intervalMs);
    lastTick = now;
    probeCount += 1;
    probeSumMs += drift;
    if (drift > probeMaxMs) probeMaxMs = drift;
  }, intervalMs);

  const start = performance.now();
  let result;
  let durationMs = 0;

  try {
    result = await fn();
    durationMs = performance.now() - start;
  } finally {
    // Allow the timer phase to flush any stall introduced by synchronous work.
    await new Promise((resolve) => setTimeout(resolve, 0));
    clearInterval(timer);
    histogram.disable();
  }

  const hasSamples = histogram.count > 0;
  const rawMaxMs = hasSamples && Number.isFinite(histogram.max) ? histogram.max / 1e6 : 0;
  const rawMeanMs = hasSamples && Number.isFinite(histogram.mean) ? histogram.mean / 1e6 : 0;

  const histMaxMs = rawMaxMs >= 0 && rawMaxMs < 1e7 ? rawMaxMs : 0;
  const histMeanMs = rawMeanMs >= 0 && rawMeanMs < 1e7 ? rawMeanMs : 0;
  const probeMeanMs = probeCount > 0 ? probeSumMs / probeCount : 0;

  const maxMs = Number(Math.max(histMaxMs, probeMaxMs).toFixed(2));
  const meanMs = Number(Math.max(histMeanMs, probeMeanMs).toFixed(2));

  return {
    result,
    durationMs: Number(durationMs.toFixed(2)),
    eventLoopLag: {
      maxMs,
      meanMs,
    },
  };
}

module.exports = {
  measureWithEventLoopLag,
};
