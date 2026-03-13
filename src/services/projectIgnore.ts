import { promises as fs } from "fs";
import path from "path";

export const PROJECT_IGNORE_FILE_NAME = ".ssh-sync.ignore";

const PROJECT_IGNORE_FILE_HEADER = `# ssh-sync project ignore rules
# One pattern per line.

`;

async function fileExists(filePath: string): Promise<boolean> {
  try {
    await fs.access(filePath);
    return true;
  } catch {
    return false;
  }
}

function normalizePatterns(patterns: string[]): string[] {
  const unique = new Set<string>();

  for (const pattern of patterns) {
    const trimmed = pattern.trim();
    if (!trimmed) {
      continue;
    }

    unique.add(trimmed);
  }

  return Array.from(unique);
}

export function getProjectIgnoreFilePath(root: string): string {
  return path.join(root, PROJECT_IGNORE_FILE_NAME);
}

export async function ensureProjectIgnoreFile(root: string): Promise<{
  path: string;
  created: boolean;
}> {
  const filePath = getProjectIgnoreFilePath(root);
  const exists = await fileExists(filePath);
  if (exists) {
    return {
      path: filePath,
      created: false
    };
  }

  await fs.mkdir(root, { recursive: true });
  await fs.writeFile(filePath, PROJECT_IGNORE_FILE_HEADER, "utf8");
  return {
    path: filePath,
    created: true
  };
}

export async function readProjectIgnoreFile(root: string): Promise<{
  path: string;
  created: boolean;
  patterns: string[];
}> {
  const ensured = await ensureProjectIgnoreFile(root);
  const raw = await fs.readFile(ensured.path, "utf8");
  const patterns = raw
    .split(/\r?\n/)
    .map((line) => line.trim())
    .filter((line) => line.length > 0 && !line.startsWith("#"));

  return {
    path: ensured.path,
    created: ensured.created,
    patterns
  };
}

export async function appendProjectIgnorePatterns(
  root: string,
  patterns: string[]
): Promise<{
  path: string;
  created: boolean;
  added: string[];
  skipped: string[];
}> {
  const normalizedPatterns = normalizePatterns(patterns);
  const ignoreFile = await readProjectIgnoreFile(root);
  const existingPatterns = new Set(ignoreFile.patterns);

  const added: string[] = [];
  const skipped: string[] = [];

  for (const pattern of normalizedPatterns) {
    if (existingPatterns.has(pattern)) {
      skipped.push(pattern);
      continue;
    }

    existingPatterns.add(pattern);
    added.push(pattern);
  }

  if (added.length > 0) {
    const currentContent = await fs.readFile(ignoreFile.path, "utf8");
    const needsLeadingNewline =
      currentContent.length > 0 && !currentContent.endsWith("\n");
    const appendedContent = `${needsLeadingNewline ? "\n" : ""}${added.join("\n")}\n`;
    await fs.appendFile(ignoreFile.path, appendedContent, "utf8");
  }

  return {
    path: ignoreFile.path,
    created: ignoreFile.created,
    added,
    skipped
  };
}
