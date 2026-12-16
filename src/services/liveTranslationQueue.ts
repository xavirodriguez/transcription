import type { LiveLatencyMetrics, LiveQueueSnapshot } from '../types/liveTranslation';

export interface LiveQueueLimits {
  maxPendingCount?: number;
  maxPendingDurationMs?: number;
}

export interface QueuedAudioItem<TMeta = unknown> {
  id: string;
  samples: Float32Array;
  audioDurationMs: number;
  capturedAt: number;
  meta: TMeta;
}

export interface EnqueueResult {
  accepted: boolean;
  saturatedNow: boolean;
  reason: string | null;
  snapshot: LiveQueueSnapshot;
}

export const DEFAULT_MAX_PENDING_COUNT = 3;
export const DEFAULT_MAX_PENDING_DURATION_MS = 45_000;

function computeP95(values: readonly number[]): number | null {
  if (values.length === 0) return null;
  const sorted = [...values].sort((a, b) => a - b);
  const idx = Math.min(sorted.length - 1, Math.ceil(sorted.length * 0.95) - 1);
  return Math.round(sorted[idx]);
}

export class BoundedLiveTranslationQueue<TMeta = unknown> {
  public readonly maxPendingCount: number;
  public readonly maxPendingDurationMs: number;

  private pending: QueuedAudioItem<TMeta>[] = [];
  private pendingDurationMs: number = 0;
  private isProcessing: boolean = false;
  private rejectedCount: number = 0;
  private warningMessage: string | null = null;

  private latencies: number[] = [];
  private lastLatencyMs: number | null = null;
  private lastProcessingMs: number | null = null;

  private drainResolvers: Array<() => void> = [];

  constructor(limits: LiveQueueLimits = {}) {
    this.maxPendingCount = limits.maxPendingCount ?? DEFAULT_MAX_PENDING_COUNT;
    this.maxPendingDurationMs = limits.maxPendingDurationMs ?? DEFAULT_MAX_PENDING_DURATION_MS;
  }

  public isAtCapacity(): boolean {
    return (
      this.pending.length >= this.maxPendingCount ||
      this.pendingDurationMs >= this.maxPendingDurationMs
    );
  }

  public getSnapshot(): LiveQueueSnapshot {
    const saturated = this.isAtCapacity() || this.warningMessage !== null;
    return {
      pendingCount: this.pending.length,
      pendingDurationMs: this.pendingDurationMs,
      maxPendingCount: this.maxPendingCount,
      maxPendingDurationMs: this.maxPendingDurationMs,
      isProcessing: this.isProcessing,
      saturated,
      warningMessage: this.warningMessage,
      rejectedCount: this.rejectedCount,
    };
  }

  public getMetrics(): LiveLatencyMetrics {
    const count = this.latencies.length;
    const avgLatencyMs =
      count > 0
        ? Math.round(this.latencies.reduce((acc, v) => acc + v, 0) / count)
        : null;
    return {
      completedCount: count,
      lastLatencyMs: this.lastLatencyMs,
      avgLatencyMs,
      p95LatencyMs: computeP95(this.latencies),
      lastProcessingMs: this.lastProcessingMs,
    };
  }

  public enqueue(item: QueuedAudioItem<TMeta>): EnqueueResult {
    if (this.pending.length >= this.maxPendingCount) {
      this.rejectedCount += 1;
      const reason = `Cola saturada (${this.pending.length}/${this.maxPendingCount} fragmentos pendientes). Haz una breve pausa al hablar o descarta los pendientes.`;
      this.warningMessage = reason;
      return {
        accepted: false,
        saturatedNow: true,
        reason,
        snapshot: this.getSnapshot(),
      };
    }

    if (this.pendingDurationMs + item.audioDurationMs > this.maxPendingDurationMs) {
      this.rejectedCount += 1;
      const reason = `Se alcanzó el límite de ${Math.round(
        this.maxPendingDurationMs / 1000
      )} s de audio acumulado en cola. Haz una breve pausa para que Whisper termine de traducir.`;
      this.warningMessage = reason;
      return {
        accepted: false,
        saturatedNow: true,
        reason,
        snapshot: this.getSnapshot(),
      };
    }

    this.pending.push(item);
    this.pendingDurationMs += item.audioDurationMs;

    const saturatedNow = this.isAtCapacity();
    if (saturatedNow) {
      this.warningMessage = `Cola llena (${this.pending.length}/${this.maxPendingCount} fragmentos en espera, ${(
        this.pendingDurationMs / 1000
      ).toFixed(1)} s). Pausa un momento hasta que avance la traducción.`;
    } else {
      this.warningMessage = null;
    }

    return {
      accepted: true,
      saturatedNow,
      reason: null,
      snapshot: this.getSnapshot(),
    };
  }

  public dequeueNext(): QueuedAudioItem<TMeta> | null {
    if (this.isProcessing || this.pending.length === 0) {
      return null;
    }
    const next = this.pending.shift() ?? null;
    if (!next) return null;

    this.pendingDurationMs = Math.max(0, this.pendingDurationMs - next.audioDurationMs);
    this.isProcessing = true;

    if (!this.isAtCapacity()) {
      this.warningMessage = null;
    }

    return next;
  }

  public markFinished(latencyMs?: number, processingMs?: number): void {
    this.isProcessing = false;

    if (typeof latencyMs === 'number' && Number.isFinite(latencyMs)) {
      const clamped = Math.max(0, Math.round(latencyMs));
      this.latencies.push(clamped);
      this.lastLatencyMs = clamped;
    }

    if (typeof processingMs === 'number' && Number.isFinite(processingMs)) {
      this.lastProcessingMs = Math.max(0, Math.round(processingMs));
    }

    if (!this.isAtCapacity()) {
      this.warningMessage = null;
    }

    this.resolveDrainIfIdle();
  }

  public clearPending(): number {
    const count = this.pending.length;
    this.pending = [];
    this.pendingDurationMs = 0;
    this.warningMessage = null;
    this.resolveDrainIfIdle();
    return count;
  }

  public resetMetrics(): void {
    this.latencies = [];
    this.lastLatencyMs = null;
    this.lastProcessingMs = null;
    this.rejectedCount = 0;
  }

  public resetAll(): void {
    this.pending = [];
    this.pendingDurationMs = 0;
    this.isProcessing = false;
    this.warningMessage = null;
    this.resetMetrics();
    this.resolveDrainIfIdle();
  }

  public waitUntilIdle(): Promise<void> {
    if (!this.isProcessing && this.pending.length === 0) {
      return Promise.resolve();
    }
    return new Promise((resolve) => {
      this.drainResolvers.push(resolve);
    });
  }

  private resolveDrainIfIdle(): void {
    if (this.isProcessing || this.pending.length > 0) {
      return;
    }
    const resolvers = this.drainResolvers;
    this.drainResolvers = [];
    for (const resolve of resolvers) {
      resolve();
    }
  }
}
