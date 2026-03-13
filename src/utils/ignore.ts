import path from "path";

import picomatch from "picomatch";

import { normalizeRelativePath } from "./path";

export const DEFAULT_IGNORE_PATTERNS = [
  ".git/",
  "node_modules/",
  ".ssh-sync.ignore",
  ".DS_Store",
  "*.swp",
  "*~"
];

export class IgnoreMatcher {
  private readonly matchers: Array<(value: string) => boolean>;

  constructor(
    private readonly root: string,
    readonly patterns: string[]
  ) {
    this.matchers = patterns.map((pattern) =>
      picomatch(pattern, {
        dot: true,
        basename: true
      })
    );
  }

  shouldIgnore(absolutePath: string, isDirectory = false): boolean {
    if (absolutePath === this.root) {
      return false;
    }

    const relativePath = normalizeRelativePath(this.root, path.resolve(absolutePath));
    if (!relativePath) {
      return false;
    }

    const candidate = isDirectory ? `${relativePath}/` : relativePath;
    return this.matchers.some((matcher) => matcher(relativePath) || matcher(candidate));
  }
}
