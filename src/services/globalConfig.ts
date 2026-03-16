import { promises as fs } from "fs";
import os from "os";
import path from "path";

const GLOBAL_CONFIG_DIR_NAME = ".ssh_sync";
const GLOBAL_CONFIG_FILE_NAME = "config.yml";

const DEFAULT_GLOBAL_CONFIG_CONTENT = `# ssh-sync 全局默认配置
# 仅在第一次运行时自动创建一次，后续不会覆盖你的修改。
# remoteDir 更推荐写到各项目自己的 .ssh-sync.yml 中；
# 如果你在这里设置 remoteDir，它会成为所有项目的默认值。

debounceMs: 1000
hashAlgorithm: md5
logLevel: info

# 你也可以在这里写默认 host / user / port / identityFile
# host: my-server
# remoteDir: /tmp
# user: deploy
# port: 22
# identityFile: ~/.ssh/id_rsa

# ignore:
#   - "*.log"
`;

export interface GlobalConfigFileResult {
  path: string;
  created: boolean;
}

export function getGlobalConfigDir(): string {
  return path.join(os.homedir(), GLOBAL_CONFIG_DIR_NAME);
}

export function getGlobalConfigPath(): string {
  return path.join(getGlobalConfigDir(), GLOBAL_CONFIG_FILE_NAME);
}

export async function ensureGlobalConfigFile(): Promise<GlobalConfigFileResult> {
  const configDir = getGlobalConfigDir();
  const configPath = getGlobalConfigPath();

  await fs.mkdir(configDir, { recursive: true });

  try {
    await fs.access(configPath);
    return {
      path: configPath,
      created: false
    };
  } catch {
    await fs.writeFile(configPath, DEFAULT_GLOBAL_CONFIG_CONTENT, "utf8");
    return {
      path: configPath,
      created: true
    };
  }
}
