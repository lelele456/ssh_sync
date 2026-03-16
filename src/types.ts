export type LogLevel = "debug" | "info" | "warn" | "error";

export type HashAlgorithm = "md5";

export type SyncReason =
  | "initial-scan"
  | "local-add"
  | "local-change"
  | "local-rename";

export interface WatchCommandOptions {
  host?: string;
  remoteDir?: string;
  root?: string;
  config?: string;
  debounce?: string;
  logLevel?: LogLevel;
  hash?: HashAlgorithm;
  port?: string;
  user?: string;
  identity?: string;
}

export interface IgnoreCommandOptions {
  root?: string;
}

export interface InitCommandOptions {
  root?: string;
  host?: string;
  remoteDir?: string;
}

export interface ConfigFileShape {
  host?: string;
  remoteDir?: string;
  root?: string;
  debounceMs?: number;
  logLevel?: LogLevel;
  hashAlgorithm?: HashAlgorithm;
  ignore?: string[];
  user?: string;
  port?: number;
  identityFile?: string;
}

export interface ResolvedSSHConfig {
  alias: string;
  host: string;
  username: string;
  port: number;
  privateKey?: Buffer;
  privateKeyPath?: string;
  agent?: string;
  password?: string;
}

export interface ResolvedConfig {
  hostInputMode: "alias" | "direct";
  hostAlias: string;
  remoteDir: string;
  remoteRootDir: string;
  root: string;
  debounceMs: number;
  logLevel: LogLevel;
  hashAlgorithm: HashAlgorithm;
  ignore: string[];
  configPath?: string;
  globalConfigPath: string;
  globalConfigCreated: boolean;
  projectIgnorePath: string;
  projectIgnoreCreated: boolean;
  ssh: ResolvedSSHConfig;
}
