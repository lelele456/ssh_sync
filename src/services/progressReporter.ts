import { Logger } from "../utils/logger";

type ProgressMode = "initial-scan" | "watch";

interface ProgressState {
  mode: ProgressMode;
  total: number;
  completed: number;
  synced: number;
  skipped: number;
  failed: number;
  pending: number;
  currentPath?: string;
}

function shortenPath(value: string, maxLength = 48): string {
  if (value.length <= maxLength) {
    return value;
  }

  return `...${value.slice(-(maxLength - 3))}`;
}

function renderBar(completed: number, total: number, width = 24): string {
  if (total <= 0) {
    return "-".repeat(width);
  }

  const ratio = Math.max(0, Math.min(completed / total, 1));
  const filled = Math.round(ratio * width);
  return `${"#".repeat(filled)}${"-".repeat(Math.max(width - filled, 0))}`;
}

function formatProgressLine(state: ProgressState): string {
  const label = state.mode === "initial-scan" ? "初始化同步" : "实时同步";
  const bar = renderBar(state.completed, state.total);
  const pathSuffix = state.currentPath ? ` ${shortenPath(state.currentPath)}` : "";

  return `${label} [${bar}] ${state.completed}/${state.total} synced:${state.synced} skipped:${state.skipped} failed:${state.failed} pending:${state.pending}${pathSuffix}`;
}

export class ProgressReporter {
  private state?: ProgressState;

  constructor(private readonly logger: Logger) {}

  begin(mode: ProgressMode, total: number): void {
    this.state = {
      mode,
      total,
      completed: 0,
      synced: 0,
      skipped: 0,
      failed: 0,
      pending: total
    };
    this.render();
  }

  ensureWatchBatch(): void {
    if (this.state?.mode === "watch") {
      return;
    }

    this.begin("watch", 0);
  }

  addPending(count = 1): void {
    if (!this.state) {
      return;
    }

    this.state.total += count;
    this.state.pending += count;
    this.render();
  }

  setActivePath(currentPath: string, pending: number): void {
    if (!this.state) {
      return;
    }

    this.state.currentPath = currentPath;
    this.state.pending = pending;
    this.render();
  }

  recordSuccess(currentPath: string, pending: number): void {
    if (!this.state) {
      return;
    }

    this.state.currentPath = currentPath;
    this.state.completed += 1;
    this.state.synced += 1;
    this.state.pending = pending;
    this.render();
  }

  recordSkipped(currentPath: string, pending: number): void {
    if (!this.state) {
      return;
    }

    this.state.currentPath = currentPath;
    this.state.completed += 1;
    this.state.skipped += 1;
    this.state.pending = pending;
    this.render();
  }

  recordFailure(currentPath: string, pending: number): void {
    if (!this.state) {
      return;
    }

    this.state.currentPath = currentPath;
    this.state.failed += 1;
    this.state.pending = pending;
    this.render();
  }

  finish(): void {
    if (!this.state) {
      return;
    }

    const summary = {
      mode: this.state.mode,
      total: this.state.total,
      synced: this.state.synced,
      skipped: this.state.skipped,
      failed: this.state.failed
    };

    Logger.setTransientRenderer(undefined);
    this.logger.info(this.state.mode === "initial-scan" ? "初始化同步完成" : "实时同步批次完成", summary);
    this.state = undefined;
  }

  private render(): void {
    if (!process.stdout.isTTY || !this.state) {
      return;
    }

    Logger.setTransientRenderer(() => {
      if (!this.state) {
        return undefined;
      }

      return formatProgressLine(this.state);
    });
  }
}
