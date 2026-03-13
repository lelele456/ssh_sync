import { promises as fs } from "fs";
import path from "path";

import { ResolvedConfig, SyncReason } from "../types";
import { walkFiles } from "../utils/fileWalker";
import { hashFile } from "../utils/hash";
import { IgnoreMatcher } from "../utils/ignore";
import { Logger } from "../utils/logger";
import { joinRemotePath, normalizeRelativePath } from "../utils/path";
import { ProgressReporter } from "./progressReporter";
import { RemoteClient } from "./remoteClient";

export class SyncService {
  private readonly queue = new Map<string, SyncReason>();
  private readonly retryCounts = new Map<string, number>();
  private readonly retryTimers = new Map<string, NodeJS.Timeout>();
  private readonly lastSyncedHashes = new Map<string, string>();
  private readonly idleWaiters = new Set<() => void>();
  private readonly progress: ProgressReporter;
  private watchBatchActive = false;
  private processing = false;

  constructor(
    private readonly config: ResolvedConfig,
    private readonly logger: Logger,
    private readonly ignoreMatcher: IgnoreMatcher,
    private readonly remoteClient: RemoteClient
  ) {
    this.progress = new ProgressReporter(logger);
  }

  async initialScan(): Promise<void> {
    const files = await walkFiles(this.config.root, (absolutePath, isDirectory) =>
      this.ignoreMatcher.shouldIgnore(absolutePath, isDirectory)
    );

    this.logger.info("首次扫描完成，开始建立同步基线", {
      root: this.config.root,
      fileCount: files.length
    });
    this.progress.begin("initial-scan", files.length);

    for (const filePath of files) {
      this.enqueue(filePath, "initial-scan");
    }

    await this.waitUntilIdle();
    this.progress.finish();
  }

  enqueue(absolutePath: string, reason: SyncReason): void {
    const normalizedPath = path.resolve(absolutePath);
    if (this.ignoreMatcher.shouldIgnore(normalizedPath)) {
      this.logger.debug("命中 ignore，跳过排队", { path: normalizedPath });
      return;
    }

    const alreadyQueued = this.queue.has(normalizedPath);
    this.queue.set(normalizedPath, reason);
    if (reason !== "initial-scan" && !alreadyQueued) {
      if (!this.watchBatchActive) {
        this.progress.begin("watch", 0);
        this.watchBatchActive = true;
      }
      this.progress.addPending(1);
    }
    void this.processQueue();
  }

  async waitUntilIdle(): Promise<void> {
    if (!this.processing && this.queue.size === 0) {
      return;
    }

    await new Promise<void>((resolve) => {
      this.idleWaiters.add(resolve);
    });
  }

  private notifyIdle(): void {
    if (this.processing || this.queue.size > 0) {
      return;
    }

    if (this.watchBatchActive) {
      this.progress.finish();
      this.watchBatchActive = false;
    }

    for (const waiter of this.idleWaiters) {
      waiter();
    }
    this.idleWaiters.clear();
  }

  private clearRetry(absolutePath: string): void {
    const timer = this.retryTimers.get(absolutePath);
    if (timer) {
      clearTimeout(timer);
      this.retryTimers.delete(absolutePath);
    }
    this.retryCounts.delete(absolutePath);
  }

  private scheduleRetry(absolutePath: string, reason: SyncReason, error: unknown): void {
    const nextAttempt = (this.retryCounts.get(absolutePath) ?? 0) + 1;
    this.retryCounts.set(absolutePath, nextAttempt);

    const delayMs = Math.min(2000 * 2 ** (nextAttempt - 1), 60000);
    const message = error instanceof Error ? error.message : String(error);
    const relativePath = normalizeRelativePath(this.config.root, absolutePath);
    this.progress.recordFailure(relativePath, this.queue.size + 1);
    this.logger.warn("同步失败，稍后重试", {
      path: absolutePath,
      reason,
      attempt: nextAttempt,
      delayMs,
      error: message
    });

    const previousTimer = this.retryTimers.get(absolutePath);
    if (previousTimer) {
      clearTimeout(previousTimer);
    }

    const timer = setTimeout(() => {
      this.retryTimers.delete(absolutePath);
      this.enqueue(absolutePath, reason);
    }, delayMs);
    this.retryTimers.set(absolutePath, timer);
  }

  private async processQueue(): Promise<void> {
    if (this.processing) {
      return;
    }

    this.processing = true;
    try {
      while (this.queue.size > 0) {
        const nextEntry = this.queue.entries().next().value;
        if (!nextEntry) {
          break;
        }

        const [absolutePath, reason] = nextEntry;
        this.queue.delete(absolutePath);

        try {
          await this.syncOne(absolutePath, reason);
          this.clearRetry(absolutePath);
        } catch (error) {
          this.scheduleRetry(absolutePath, reason, error);
        }
      }
    } finally {
      this.processing = false;
      this.notifyIdle();
    }
  }

  private async syncOne(absolutePath: string, reason: SyncReason): Promise<void> {
    let stat;
    const relativePath = normalizeRelativePath(this.config.root, absolutePath);
    this.progress.setActivePath(relativePath, this.queue.size + 1);
    try {
      stat = await fs.stat(absolutePath);
    } catch (error) {
      this.progress.recordSkipped(relativePath, this.queue.size);
      this.logger.info("本地文件已不存在，按产品规则跳过远程删除", {
        path: absolutePath,
        reason,
        error: error instanceof Error ? error.message : String(error)
      });
      return;
    }

    if (!stat.isFile()) {
      this.progress.recordSkipped(relativePath, this.queue.size);
      this.logger.debug("非普通文件，跳过同步", { path: absolutePath });
      return;
    }

    const remotePath = joinRemotePath(this.config.remoteRootDir, relativePath);
    const localHash = await hashFile(absolutePath, this.config.hashAlgorithm);
    const remoteHash = await this.remoteClient.hashRemoteFile(remotePath);

    if (remoteHash && remoteHash === localHash) {
      this.lastSyncedHashes.set(relativePath, localHash);
      this.progress.recordSkipped(relativePath, this.queue.size);
      this.logger.debug("哈希一致，跳过同步", {
        path: relativePath,
        reason
      });
      return;
    }

    const lastSyncedHash = this.lastSyncedHashes.get(relativePath);
    if (
      remoteHash &&
      lastSyncedHash &&
      remoteHash !== lastSyncedHash &&
      localHash !== lastSyncedHash
    ) {
      this.logger.warn("检测到本地和远程均已变化，将按产品规则使用本地版本覆盖远程", {
        path: relativePath
      });
    }

    await this.remoteClient.ensureRemoteDir(path.posix.dirname(remotePath));
    await this.remoteClient.uploadFile(absolutePath, remotePath);
    this.lastSyncedHashes.set(relativePath, localHash);
    this.progress.recordSuccess(relativePath, this.queue.size);
    this.logger.debug("同步完成", {
      path: relativePath,
      remotePath,
      reason
    });
  }
}
