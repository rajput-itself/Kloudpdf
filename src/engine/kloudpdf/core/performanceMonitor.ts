export interface PerformanceMonitorSample {
  classificationMs: number;
  extractionMs: number;
  reconstructionMs: number;
  totalMs: number;
  peakHeapMb?: number;
}

export function sampleHeapMemoryMb(): number | undefined {
  try {
    const perf = globalThis.performance as Performance & {
      memory?: { usedJSHeapSize?: number };
    };
    if (perf?.memory?.usedJSHeapSize) {
      return Math.round((perf.memory.usedJSHeapSize / (1024 * 1024)) * 10) / 10;
    }
  } catch {
    // Non-Chromium environments omit performance.memory
  }
  return undefined;
}
