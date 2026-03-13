import { promises as fs } from "fs";
import path from "path";

import { parse } from "yaml";

import {
  ConfigFileShape,
  HashAlgorithm,
  LogLevel,
  ResolvedConfig,
  WatchCommandOptions
} from "../types";
import { parseHostInput } from "../utils/hostInput";
import { readProjectIgnoreFile } from "./projectIgnore";
import { ensureGlobalConfigFile } from "./globalConfig";
import { DEFAULT_IGNORE_PATTERNS } from "../utils/ignore";
import { Logger } from "../utils/logger";
import { resolveRemoteRootDir } from "../utils/path";
import { resolveSSHConfig } from "../utils/sshConfig";

const DEFAULT_CONFIG_NAMES = [
  "ssh-sync.yml",
  "ssh-sync.yaml",
  ".ssh-sync.yml",
  ".ssh-sync.yaml"
];

async function findConfigPath(cwd: string): Promise<string | undefined> {
  for (const name of DEFAULT_CONFIG_NAMES) {
    const candidate = path.join(cwd, name);
    try {
      await fs.access(candidate);
      return candidate;
    } catch {
      continue;
    }
  }

  return undefined;
}

async function loadConfigFile(configPath?: string): Promise<ConfigFileShape> {
  if (!configPath) {
    return {};
  }

  const raw = await fs.readFile(configPath, "utf8");
  const parsed = parse(raw);
  if (!parsed || typeof parsed !== "object") {
    return {};
  }

  return parsed as ConfigFileShape;
}

interface LoadedConfigFile {
  path: string;
  config: ConfigFileShape;
}

function resolveNumber(rawValue: string | number | undefined, fallback: number): number {
  if (rawValue === undefined) {
    return fallback;
  }

  const numeric = typeof rawValue === "number" ? rawValue : Number(rawValue);
  return Number.isFinite(numeric) && numeric > 0 ? numeric : fallback;
}

function resolveLogLevel(value: LogLevel | undefined): LogLevel {
  return value ?? "info";
}

function resolveHashAlgorithm(value: HashAlgorithm | undefined): HashAlgorithm {
  return value ?? "md5";
}

function pickConfigValue<K extends keyof ConfigFileShape>(
  key: K,
  localConfig: LoadedConfigFile | undefined,
  globalConfig: LoadedConfigFile
): {
  value: ConfigFileShape[K] | undefined;
  sourcePath?: string;
} {
  const localValue = localConfig?.config[key];
  if (localValue !== undefined) {
    return {
      value: localValue,
      sourcePath: localConfig?.path
    };
  }

  const globalValue = globalConfig.config[key];
  if (globalValue !== undefined) {
    return {
      value: globalValue,
      sourcePath: globalConfig.path
    };
  }

  return {
    value: undefined
  };
}

export async function resolveConfig(
  options: WatchCommandOptions,
  bootstrapLogger: Logger
): Promise<ResolvedConfig> {
  const cwd = process.cwd();
  const globalConfigResult = await ensureGlobalConfigFile();
  const globalConfigFile: LoadedConfigFile = {
    path: globalConfigResult.path,
    config: await loadConfigFile(globalConfigResult.path)
  };
  const discoveredConfigPath = options.config
    ? path.resolve(cwd, options.config)
    : await findConfigPath(cwd);
  const localConfigFile = discoveredConfigPath
    ? {
        path: discoveredConfigPath,
        config: await loadConfigFile(discoveredConfigPath)
      }
    : undefined;
  const rootFromConfig = pickConfigValue("root", localConfigFile, globalConfigFile);
  const rootInput = options.root
    ? path.resolve(cwd, options.root)
    : rootFromConfig.value
      ? path.resolve(path.dirname(rootFromConfig.sourcePath ?? cwd), rootFromConfig.value)
      : cwd;
  const hostFromConfig = pickConfigValue("host", localConfigFile, globalConfigFile);
  const rawHostInput = options.host ?? hostFromConfig.value;
  if (!rawHostInput) {
    throw new Error("缺少 SSH 目标，请通过 --host 或配置文件提供 host。");
  }
  const parsedHostInput = parseHostInput(rawHostInput);
  const hostAlias = parsedHostInput.hostAlias;

  const remoteDir = options.remoteDir ?? pickConfigValue("remoteDir", localConfigFile, globalConfigFile).value ?? "/tmp";
  const remoteRootDir = resolveRemoteRootDir(remoteDir, rootInput);
  const debounceMs = resolveNumber(
    options.debounce ?? pickConfigValue("debounceMs", localConfigFile, globalConfigFile).value,
    1000
  );
  const logLevel = resolveLogLevel(
    options.logLevel ?? pickConfigValue("logLevel", localConfigFile, globalConfigFile).value
  );
  const hashAlgorithm = resolveHashAlgorithm(
    options.hash ?? pickConfigValue("hashAlgorithm", localConfigFile, globalConfigFile).value
  );
  const projectIgnore = await readProjectIgnoreFile(rootInput);
  const ignore = Array.from(
    new Set([
      ...DEFAULT_IGNORE_PATTERNS,
      ...(globalConfigFile.config.ignore ?? []),
      ...(localConfigFile?.config.ignore ?? []),
      ...projectIgnore.patterns
    ])
  );
  const userFromConfig = pickConfigValue("user", localConfigFile, globalConfigFile);
  const portFromConfig = pickConfigValue("port", localConfigFile, globalConfigFile);
  const identityFileFromConfig = pickConfigValue("identityFile", localConfigFile, globalConfigFile);

  const ssh = await resolveSSHConfig({
    alias: hostAlias,
    explicitUser: options.user ?? userFromConfig.value ?? parsedHostInput.inlineUser,
    explicitPort: options.port ? String(options.port) : portFromConfig.value?.toString(),
    explicitIdentityFile: options.identity
      ? path.resolve(cwd, options.identity)
      : identityFileFromConfig.value
        ? path.resolve(
            path.dirname(identityFileFromConfig.sourcePath ?? cwd),
            identityFileFromConfig.value
          )
        : undefined,
    logger: bootstrapLogger
  });

  return {
    hostInputMode: parsedHostInput.mode,
    hostAlias,
    remoteDir,
    remoteRootDir,
    root: rootInput,
    debounceMs,
    logLevel,
    hashAlgorithm,
    ignore,
    configPath: discoveredConfigPath,
    globalConfigPath: globalConfigResult.path,
    globalConfigCreated: globalConfigResult.created,
    projectIgnorePath: projectIgnore.path,
    projectIgnoreCreated: projectIgnore.created,
    ssh
  };
}
