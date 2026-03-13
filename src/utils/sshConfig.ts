import { promises as fs } from "fs";
import os from "os";
import path from "path";

import picomatch from "picomatch";

import { Logger } from "./logger";
import { ResolvedSSHConfig } from "../types";

interface SshConfigValue {
  sourcePath: string;
  value: string;
}

interface SshConfigSection {
  patterns: string[];
  options: Record<string, SshConfigValue[]>;
}

function expandHome(inputPath: string): string {
  if (inputPath.startsWith("~/")) {
    return path.join(os.homedir(), inputPath.slice(2));
  }

  return inputPath;
}

function stripInlineComment(line: string): string {
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let index = 0; index < line.length; index += 1) {
    const char = line[index];
    if (char === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      continue;
    }

    if (char === "\"" && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }

    if (char === "#" && !inSingleQuote && !inDoubleQuote) {
      return line.slice(0, index).trim();
    }
  }

  return line.trim();
}

function splitTokens(value: string): string[] {
  const tokens: string[] = [];
  let current = "";
  let inSingleQuote = false;
  let inDoubleQuote = false;

  for (let index = 0; index < value.length; index += 1) {
    const char = value[index];
    if (char === "'" && !inDoubleQuote) {
      inSingleQuote = !inSingleQuote;
      continue;
    }

    if (char === "\"" && !inSingleQuote) {
      inDoubleQuote = !inDoubleQuote;
      continue;
    }

    if (char !== undefined && /\s/.test(char) && !inSingleQuote && !inDoubleQuote) {
      if (current) {
        tokens.push(current);
        current = "";
      }
      continue;
    }

    current += char;
  }

  if (current) {
    tokens.push(current);
  }

  return tokens;
}

function parseConfigLine(line: string): { key: string; value: string } | null {
  const trimmed = stripInlineComment(line);
  if (!trimmed) {
    return null;
  }

  const equalsMatch = trimmed.match(/^([^=\s]+)\s*=\s*(.*)$/);
  if (equalsMatch?.[1] && equalsMatch[2] !== undefined) {
    return {
      key: equalsMatch[1].toLowerCase(),
      value: equalsMatch[2].trim()
    };
  }

  const whitespaceMatch = trimmed.match(/^(\S+)\s+(.*)$/);
  if (whitespaceMatch?.[1] && whitespaceMatch[2] !== undefined) {
    return {
      key: whitespaceMatch[1].toLowerCase(),
      value: whitespaceMatch[2].trim()
    };
  }

  return null;
}

function createSection(patterns: string[]): SshConfigSection {
  return {
    patterns,
    options: {}
  };
}

function pushOption(
  section: SshConfigSection,
  key: string,
  value: string,
  sourcePath: string
): void {
  const normalizedValue = value.trim();
  if (!normalizedValue) {
    return;
  }

  const optionValues = section.options[key] ?? [];
  optionValues.push({
    sourcePath,
    value: normalizedValue
  });
  section.options[key] = optionValues;
}

function hasGlob(value: string): boolean {
  return /[*?\[]/.test(value);
}

async function pathExists(candidatePath: string): Promise<boolean> {
  try {
    await fs.access(candidatePath);
    return true;
  } catch {
    return false;
  }
}

async function expandGlobPattern(patternPath: string): Promise<string[]> {
  const resolvedPattern = path.resolve(patternPath);
  const parsed = path.parse(resolvedPattern);
  const remainder = resolvedPattern.slice(parsed.root.length);
  const segments = remainder.split(path.sep).filter(Boolean);

  async function walk(currentPath: string, segmentIndex: number): Promise<string[]> {
    if (segmentIndex >= segments.length) {
      return [currentPath];
    }

    const segment = segments[segmentIndex];
    if (!segment) {
      return [];
    }

    if (!hasGlob(segment)) {
      const nextPath = path.join(currentPath, segment);
      const exists = await pathExists(nextPath);
      if (!exists) {
        return [];
      }

      return walk(nextPath, segmentIndex + 1);
    }

    let entries;
    try {
      entries = await fs.readdir(currentPath, { withFileTypes: true });
    } catch {
      return [];
    }

    const matcher = picomatch(segment, { dot: true, nocase: true });
    const matches = await Promise.all(
      entries
        .filter((entry) => matcher(entry.name))
        .map((entry) => walk(path.join(currentPath, entry.name), segmentIndex + 1))
    );

    return matches.flat();
  }

  const roots = await walk(parsed.root || ".", 0);
  return roots.sort((left, right) => left.localeCompare(right));
}

async function resolveIncludePaths(rawValue: string, sourcePath: string): Promise<string[]> {
  const baseDir = path.dirname(sourcePath);
  const includePatterns = splitTokens(rawValue);
  const resolvedPaths = new Set<string>();

  for (const includePattern of includePatterns) {
    const expandedPattern = expandHome(includePattern);
    const absolutePattern = path.isAbsolute(expandedPattern)
      ? expandedPattern
      : path.resolve(baseDir, expandedPattern);

    if (hasGlob(absolutePattern)) {
      const matches = await expandGlobPattern(absolutePattern);
      for (const match of matches) {
        resolvedPaths.add(match);
      }
      continue;
    }

    resolvedPaths.add(absolutePattern);
  }

  return Array.from(resolvedPaths);
}

async function loadSshConfigSections(
  configPath: string,
  logger: Logger,
  visited = new Set<string>()
): Promise<SshConfigSection[]> {
  const expandedConfigPath = expandHome(configPath);
  const normalizedConfigPath = path.resolve(expandedConfigPath);
  if (visited.has(normalizedConfigPath)) {
    return [];
  }

  visited.add(normalizedConfigPath);

  let raw: string;
  try {
    raw = await fs.readFile(normalizedConfigPath, "utf8");
  } catch (error) {
    logger.debug("读取 SSH 配置文件失败，跳过当前文件", {
      configPath: normalizedConfigPath,
      error: error instanceof Error ? error.message : String(error)
    });
    return [];
  }

  const sections: SshConfigSection[] = [];
  let currentSection: SshConfigSection | undefined;

  for (const line of raw.split(/\r?\n/)) {
    const parsedLine = parseConfigLine(line);
    if (!parsedLine) {
      continue;
    }

    if (parsedLine.key === "include") {
      const includePaths = await resolveIncludePaths(parsedLine.value, normalizedConfigPath);
      for (const includePath of includePaths) {
        const nestedSections = await loadSshConfigSections(includePath, logger, visited);
        sections.push(...nestedSections);
      }
      continue;
    }

    if (parsedLine.key === "host") {
      currentSection = createSection(splitTokens(parsedLine.value));
      sections.push(currentSection);
      continue;
    }

    if (!currentSection) {
      currentSection = createSection(["*"]);
      sections.push(currentSection);
    }

    pushOption(currentSection, parsedLine.key, parsedLine.value, normalizedConfigPath);
  }

  return sections;
}

export function parseSshConfig(raw: string, sourcePath = "<memory>"): SshConfigSection[] {
  const sections: SshConfigSection[] = [];
  let currentSection: SshConfigSection | undefined;

  for (const line of raw.split(/\r?\n/)) {
    const parsedLine = parseConfigLine(line);
    if (!parsedLine) {
      continue;
    }

    if (parsedLine.key === "include") {
      continue;
    }

    if (parsedLine.key === "host") {
      currentSection = createSection(splitTokens(parsedLine.value));
      sections.push(currentSection);
      continue;
    }

    if (!currentSection) {
      currentSection = createSection(["*"]);
      sections.push(currentSection);
    }

    pushOption(currentSection, parsedLine.key, parsedLine.value, sourcePath);
  }

  return sections;
}

function matchesHostPatterns(alias: string, patterns: string[]): boolean {
  let matchedPositivePattern = false;

  for (const pattern of patterns) {
    if (pattern.startsWith("!")) {
      const negatedPattern = pattern.slice(1);
      if (negatedPattern && picomatch(negatedPattern, { nocase: true })(alias)) {
        return false;
      }
      continue;
    }

    if (picomatch(pattern, { nocase: true })(alias)) {
      matchedPositivePattern = true;
    }
  }

  return matchedPositivePattern;
}

function resolveSectionOptions(
  alias: string,
  sections: SshConfigSection[]
): Record<string, SshConfigValue[]> {
  const resolved: Record<string, SshConfigValue[]> = {};

  for (const section of sections) {
    if (!matchesHostPatterns(alias, section.patterns)) {
      continue;
    }

    for (const [key, values] of Object.entries(section.options)) {
      if (key === "identityfile") {
        resolved[key] = [...(resolved[key] ?? []), ...values];
        continue;
      }

      if (resolved[key] === undefined && values[0]) {
        resolved[key] = [values[0]];
      }
    }
  }

  return resolved;
}

function getFirstValue(
  options: Record<string, SshConfigValue[]>,
  key: string
): SshConfigValue | undefined {
  return options[key]?.[0];
}

function expandSshTokens(
  rawValue: string,
  context: {
    alias: string;
    host: string;
    port: string;
    user: string;
    localUser: string;
  }
): string {
  const expandedHome = expandHome(rawValue);
  return expandedHome.replace(/%%|%[dhnpru]/g, (token) => {
    switch (token) {
      case "%%":
        return "%";
      case "%d":
        return os.homedir();
      case "%h":
        return context.host;
      case "%n":
        return context.alias;
      case "%p":
        return context.port;
      case "%r":
        return context.user;
      case "%u":
        return context.localUser;
      default:
        return token;
    }
  });
}

function resolveConfigPath(
  optionValue: SshConfigValue,
  context: {
    alias: string;
    host: string;
    port: string;
    user: string;
    localUser: string;
  }
): string {
  const tokenExpanded = expandSshTokens(optionValue.value, context);
  if (path.isAbsolute(tokenExpanded)) {
    return tokenExpanded;
  }

  return path.resolve(path.dirname(optionValue.sourcePath), tokenExpanded);
}

async function loadPrivateKeyFromCandidates(
  candidates: SshConfigValue[],
  context: {
    alias: string;
    host: string;
    port: string;
    user: string;
    localUser: string;
  },
  logger: Logger
): Promise<{ privateKey?: Buffer; privateKeyPath?: string }> {
  for (const candidate of candidates) {
    const candidatePath = resolveConfigPath(candidate, context);
    try {
      const privateKey = await fs.readFile(candidatePath);
      return {
        privateKey,
        privateKeyPath: candidatePath
      };
    } catch (error) {
      logger.debug("读取 IdentityFile 失败，继续尝试下一个候选项", {
        path: candidatePath,
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  return {};
}

export async function resolveSSHConfig(params: {
  alias: string;
  explicitUser?: string;
  explicitPort?: string;
  explicitIdentityFile?: string;
  logger: Logger;
}): Promise<ResolvedSSHConfig> {
  const configPath = path.join(os.homedir(), ".ssh", "config");
  let merged: Record<string, SshConfigValue[]> = {};

  try {
    const sections = await loadSshConfigSections(configPath, params.logger);
    merged = resolveSectionOptions(params.alias, sections);
  } catch (error) {
    params.logger.debug("未读取到 SSH config，继续使用命令参数和默认值", {
      configPath,
      error: error instanceof Error ? error.message : String(error)
    });
  }

  const localUser = process.env.USER ?? process.env.USERNAME ?? "root";
  const rawHost = getFirstValue(merged, "hostname")?.value ?? params.alias;
  const username =
    params.explicitUser ??
    getFirstValue(merged, "user")?.value ??
    localUser;
  const rawPort = params.explicitPort ?? getFirstValue(merged, "port")?.value ?? "22";

  const preliminaryContext = {
    alias: params.alias,
    host: params.alias,
    port: rawPort,
    user: username,
    localUser
  };

  const host = expandSshTokens(rawHost, preliminaryContext);
  const resolvedUser = expandSshTokens(username, {
    ...preliminaryContext,
    host
  });
  const resolvedPortRaw = expandSshTokens(rawPort, {
    ...preliminaryContext,
    host,
    user: resolvedUser
  });
  const port = Number(resolvedPortRaw) || 22;

  const resolvedContext = {
    alias: params.alias,
    host,
    port: String(port),
    user: resolvedUser,
    localUser
  };

  const explicitIdentityFile = params.explicitIdentityFile
    ? path.resolve(process.cwd(), expandHome(params.explicitIdentityFile))
    : undefined;
  let privateKey: Buffer | undefined;
  let privateKeyPath: string | undefined;

  if (explicitIdentityFile) {
    privateKeyPath = explicitIdentityFile;
    privateKey = await fs.readFile(explicitIdentityFile);
  } else {
    const identityCandidates = merged.identityfile ?? [];
    const loadedIdentity = await loadPrivateKeyFromCandidates(
      identityCandidates,
      resolvedContext,
      params.logger
    );
    privateKey = loadedIdentity.privateKey;
    privateKeyPath = loadedIdentity.privateKeyPath;
  }

  const configuredAgentRaw = getFirstValue(merged, "identityagent")?.value;
  let agent: string | undefined;
  if (configuredAgentRaw?.toLowerCase() === "none") {
    agent = undefined;
  } else if (configuredAgentRaw) {
    agent = resolveConfigPath(
      {
        sourcePath: getFirstValue(merged, "identityagent")?.sourcePath ?? configPath,
        value: configuredAgentRaw
      },
      resolvedContext
    );
  } else {
    agent = process.env.SSH_AUTH_SOCK;
  }

  return {
    alias: params.alias,
    host,
    username: resolvedUser,
    port,
    privateKey,
    privateKeyPath,
    agent
  };
}
