import { promises as fs } from "fs";
import path from "path";

export async function walkFiles(
  root: string,
  shouldIgnore: (absolutePath: string, isDirectory: boolean) => boolean
): Promise<string[]> {
  const results: string[] = [];

  async function visit(currentPath: string): Promise<void> {
    const entries = await fs.readdir(currentPath, { withFileTypes: true });

    for (const entry of entries) {
      const absolutePath = path.join(currentPath, entry.name);
      if (shouldIgnore(absolutePath, entry.isDirectory())) {
        continue;
      }

      if (entry.isDirectory()) {
        await visit(absolutePath);
        continue;
      }

      if (entry.isFile()) {
        results.push(absolutePath);
      }
    }
  }

  await visit(root);
  return results;
}
