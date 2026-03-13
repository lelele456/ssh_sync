import chokidar, { FSWatcher } from "chokidar";
import path from "path";

import { ResolvedConfig, SyncReason } from "../types";
import { IgnoreMatcher } from "../utils/ignore";
import { Logger } from "../utils/logger";
import { SyncService } from "./syncService";

export class WatcherService {
  private watcher?: FSWatcher;
  private readonly debounceTimers = new Map<string, NodeJS.Timeout>();

  constructor(
    private readonly config: ResolvedConfig,
    private readonly logger: Logger,
    private readonly ignoreMatcher: IgnoreMatcher,
    private readonly syncService: SyncService
  ) {}

  async start(): Promise<void> {
    this.watcher = chokidar.watch(this.config.root, {
      persistent: true,
      ignoreInitial: true,
      ignored: (inputPath, stats) => {
        const isDirectory = stats?.isDirectory() ?? false;
        return this.ignoreMatcher.shouldIgnore(path.resolve(inputPath), isDirectory);
      }
    });

    this.watcher.on("add", (filePath) => this.schedule(filePath, "local-add"));
    this.watcher.on("change", (filePath) => this.schedule(filePath, "local-change"));
    this.watcher.on("unlink", (filePath) => {
      this.clearTimer(filePath);
      this.logger.info("检测到本地删除事件，按产品规则不删除远程文件", {
        path: filePath
      });
    });
    this.watcher.on("error", (error) => {
      this.logger.error("文件监听器发生错误", {
        error: error instanceof Error ? error.message : String(error)
      });
    });
  }

  async stop(): Promise<void> {
    for (const timer of this.debounceTimers.values()) {
      clearTimeout(timer);
    }
    this.debounceTimers.clear();

    if (this.watcher) {
      await this.watcher.close();
    }
  }

  private clearTimer(filePath: string): void {
    const resolvedPath = path.resolve(filePath);
    const timer = this.debounceTimers.get(resolvedPath);
    if (timer) {
      clearTimeout(timer);
      this.debounceTimers.delete(resolvedPath);
    }
  }

  private schedule(filePath: string, reason: SyncReason): void {
    const resolvedPath = path.resolve(filePath);
    if (this.ignoreMatcher.shouldIgnore(resolvedPath)) {
      this.logger.debug("命中 ignore，跳过监听事件", { path: resolvedPath });
      return;
    }

    this.clearTimer(resolvedPath);
    const timer = setTimeout(() => {
      this.debounceTimers.delete(resolvedPath);
      this.syncService.enqueue(resolvedPath, reason);
    }, this.config.debounceMs);

    this.debounceTimers.set(resolvedPath, timer);
  }
}
