import { Logger } from "../utils/logger";
import { IgnoreMatcher } from "../utils/ignore";
import { resolveConfig } from "../services/configLoader";
import { RemoteClient } from "../services/remoteClient";
import { SyncService } from "../services/syncService";
import { WatcherService } from "../services/watcherService";
import { WatchCommandOptions } from "../types";
import { canPromptPassword, promptPassword } from "../utils/passwordPrompt";
import { isAuthenticationError } from "../utils/sshError";

const MAX_PASSWORD_ATTEMPTS = 5;

export async function runWatchCommand(options: WatchCommandOptions): Promise<void> {
  const bootstrapLogger = new Logger(options.logLevel ?? "info");
  const config = await resolveConfig(options, bootstrapLogger);
  const logger = new Logger(config.logLevel);
  const ignoreMatcher = new IgnoreMatcher(config.root, config.ignore);
  const remoteClient = new RemoteClient(config, logger);
  const syncService = new SyncService(config, logger, ignoreMatcher, remoteClient);
  const watcherService = new WatcherService(config, logger, ignoreMatcher, syncService);

  if (config.projectIgnoreCreated) {
    logger.info("已在项目目录初始化 ignore 文件", {
      path: config.projectIgnorePath
    });
  }

  if (config.globalConfigCreated) {
    logger.info("已初始化全局默认配置文件", {
      path: config.globalConfigPath
    });
  }

  logger.info("已解析运行配置", {
    hostInputMode: config.hostInputMode,
    hostAlias: config.hostAlias,
    remoteHost: config.ssh.host,
    sshUser: config.ssh.username,
    sshPort: config.ssh.port,
    identityFile: config.ssh.privateKeyPath ?? "none",
    sshAgent: config.ssh.agent ?? "none",
    passwordPromptEnabled: canPromptPassword(),
    remoteDir: config.remoteDir,
    remoteRootDir: config.remoteRootDir,
    root: config.root,
    debounceMs: config.debounceMs,
    configPath: config.configPath ?? "none",
    globalConfigPath: config.globalConfigPath,
    projectIgnorePath: config.projectIgnorePath
  });

  const promptEnabled = canPromptPassword();
  let lastConnectError: unknown;

  for (let attempt = 1; attempt <= MAX_PASSWORD_ATTEMPTS; attempt += 1) {
    if (promptEnabled) {
      const password = await promptPassword(
        `请输入 ${config.ssh.username}@${config.ssh.host}:${config.ssh.port} 的 SSH 密码（第 ${attempt}/${MAX_PASSWORD_ATTEMPTS} 次，直接回车跳过）: `
      );
      config.ssh.password = password || undefined;
    }

    try {
      await remoteClient.connect();
      lastConnectError = undefined;
      break;
    } catch (error) {
      lastConnectError = error;
      await remoteClient.disconnect();

      if (!promptEnabled || !isAuthenticationError(error) || attempt === MAX_PASSWORD_ATTEMPTS) {
        throw error;
      }

      logger.warn("SSH 认证失败，请重新输入密码", {
        attempt,
        remainingAttempts: MAX_PASSWORD_ATTEMPTS - attempt
      });
    }
  }

  if (lastConnectError) {
    throw lastConnectError;
  }

  await syncService.initialScan();
  await watcherService.start();

  logger.info("监听已启动", {
    root: config.root,
    remoteDir: config.remoteDir,
    remoteRootDir: config.remoteRootDir,
    host: config.ssh.host
  });

  const shutdown = async (signal: string) => {
    logger.info("收到退出信号，准备停止监听并关闭连接", { signal });
    await watcherService.stop();
    await remoteClient.disconnect();
    process.exit(0);
  };

  process.once("SIGINT", () => {
    void shutdown("SIGINT");
  });
  process.once("SIGTERM", () => {
    void shutdown("SIGTERM");
  });
}
