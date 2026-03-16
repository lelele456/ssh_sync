import path from "path";

import { ensureGlobalConfigFile } from "../services/globalConfig";
import { ensureProjectIgnoreFile } from "../services/projectIgnore";
import { ensureProjectConfigFile } from "../services/projectConfig";
import { InitCommandOptions } from "../types";
import { Logger } from "../utils/logger";

export async function runInitCommand(options: InitCommandOptions): Promise<void> {
  const logger = new Logger("info");
  const root = path.resolve(process.cwd(), options.root ?? ".");
  const globalConfig = await ensureGlobalConfigFile();
  const projectConfig = await ensureProjectConfigFile(root, {
    host: options.host,
    remoteDir: options.remoteDir
  });
  const projectIgnore = await ensureProjectIgnoreFile(root);

  if (globalConfig.created) {
    logger.info("已初始化全局默认配置文件", {
      path: globalConfig.path
    });
  }

  if (projectConfig.created) {
    logger.info("已创建项目级配置文件", {
      path: projectConfig.path
    });
  } else {
    logger.info("项目级配置文件已存在，未覆盖", {
      path: projectConfig.path
    });
  }

  if (projectIgnore.created) {
    logger.info("已创建项目级 ignore 文件", {
      path: projectIgnore.path
    });
  } else {
    logger.info("项目级 ignore 文件已存在，未覆盖", {
      path: projectIgnore.path
    });
  }
}
