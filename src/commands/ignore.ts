import path from "path";

import { ensureGlobalConfigFile } from "../services/globalConfig";
import { appendProjectIgnorePatterns } from "../services/projectIgnore";
import { IgnoreCommandOptions } from "../types";
import { Logger } from "../utils/logger";

export async function runIgnoreAddCommand(
  patterns: string[],
  options: IgnoreCommandOptions
): Promise<void> {
  const logger = new Logger("info");
  const globalConfig = await ensureGlobalConfigFile();
  const root = path.resolve(process.cwd(), options.root ?? ".");
  const result = await appendProjectIgnorePatterns(root, patterns);

  if (globalConfig.created) {
    logger.info("已初始化全局默认配置文件", {
      path: globalConfig.path
    });
  }

  if (result.created) {
    logger.info("已创建项目级 ignore 文件", {
      path: result.path
    });
  }

  if (result.added.length > 0) {
    logger.info("已写入 ignore 规则", {
      path: result.path,
      added: result.added
    });
  }

  if (result.skipped.length > 0) {
    logger.info("以下 ignore 规则已存在，已跳过重复写入", {
      path: result.path,
      skipped: result.skipped
    });
  }

  if (result.added.length === 0 && result.skipped.length === 0) {
    logger.warn("没有可写入的 ignore 规则", {
      path: result.path
    });
  }
}
