import { promises as fs } from "fs";
import os from "os";
import path from "path";

const GLOBAL_CONFIG_DIR_NAME = ".ssh_sync";
const GLOBAL_CONFIG_FILE_NAME = "config.yml";

const DEFAULT_GLOBAL_CONFIG_CONTENT = `# ssh-sync 全局默认配置
# 仅在第一次运行时自动创建一次，后续不会覆盖你的修改。

remoteDir: /tmp
debounceMs: 1000
hashAlgorithm: md5
logLevel: info

# 你也可以在这里写默认 host / user / port / identityFile
# host: my-server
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
