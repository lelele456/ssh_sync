import { promises as fs } from "fs";
import path from "path";

import { stringify } from "yaml";

import { ConfigFileShape } from "../types";

const PROJECT_CONFIG_FILE_NAMES = [
  "ssh-sync.yml",
  "ssh-sync.yaml",
  ".ssh-sync.yml",
  ".ssh-sync.yaml"
];
const DEFAULT_PROJECT_CONFIG_FILE_NAME = ".ssh-sync.yml";

const PROJECT_CONFIG_FILE_HEADER = `# ssh-sync 项目级配置
# 当前文件只对当前项目生效，推荐把 remoteDir 放在这里，而不是写到全局配置里。
# 未填写的字段会继续回退到 ~/.ssh_sync/config.yml 或内置默认值。
#
# 可选字段示例：
# host: dev-box
# remoteDir: /srv/your-project
# root: .
# debounceMs: 1000
# hashAlgorithm: md5
# logLevel: info
# ignore:
#   - "dist/"
`;

export interface ProjectConfigFileResult {
  path: string;
  created: boolean;
}

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function buildProjectConfigContent(initialConfig: ConfigFileShape): string {
  const config: ConfigFileShape = {};

  if (initialConfig.host) {
    config.host = initialConfig.host;
  }

  if (initialConfig.remoteDir) {
    config.remoteDir = initialConfig.remoteDir;
  }

  if (initialConfig.root) {
    config.root = initialConfig.root;
  }

  if (initialConfig.debounceMs) {
    config.debounceMs = initialConfig.debounceMs;
  }

  if (initialConfig.hashAlgorithm) {
    config.hashAlgorithm = initialConfig.hashAlgorithm;
  }

  if (initialConfig.logLevel) {
    config.logLevel = initialConfig.logLevel;
  }

  if (initialConfig.ignore && initialConfig.ignore.length > 0) {
    config.ignore = initialConfig.ignore;
  }

  const serialized = stringify(config, {
    lineWidth: 0
  }).trim();

  if (!serialized) {
    return `${PROJECT_CONFIG_FILE_HEADER}\n`;
  }

  return `${PROJECT_CONFIG_FILE_HEADER}\n${serialized}\n`;
}

export async function findProjectConfigPath(root: string): Promise<string | undefined> {
  for (const name of PROJECT_CONFIG_FILE_NAMES) {
    const candidate = path.join(root, name);
    if (await fileExists(candidate)) {
      return candidate;
    }
  }

  return undefined;
}

export async function ensureProjectConfigFile(
  root: string,
  initialConfig: ConfigFileShape = {}
): Promise<ProjectConfigFileResult> {
  const existingPath = await findProjectConfigPath(root);
  if (existingPath) {
    return {
      path: existingPath,
      created: false
    };
  }

  const configPath = path.join(root, DEFAULT_PROJECT_CONFIG_FILE_NAME);
  const content = buildProjectConfigContent(initialConfig);

  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(configPath, content, "utf8");

  return {
    path: configPath,
    created: true
  };
}
