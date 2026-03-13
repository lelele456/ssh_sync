import path from "path";

export function toPosixPath(value: string): string {
  return value.replace(/\\/g, "/");
}

function trimTrailingPosixSlashes(value: string): string {
  if (value === "/") {
    return value;
  }

  return value.replace(/\/+$/, "");
}

export function getLocalRootName(localRoot: string): string {
  const normalizedRoot = path.resolve(localRoot);
  const basename = path.basename(normalizedRoot);
  if (basename) {
    return basename;
  }

  const parsed = path.parse(normalizedRoot);
  if (parsed.name) {
    return parsed.name.replace(/[:\\/]/g, "") || "root";
  }

  return "root";
}

export function resolveRemoteRootDir(remoteDir: string, localRoot: string): string {
  const normalizedRemoteDir = trimTrailingPosixSlashes(toPosixPath(remoteDir)) || "/";
  const localRootName = getLocalRootName(localRoot);

  if (path.posix.basename(normalizedRemoteDir) === localRootName) {
    return normalizedRemoteDir;
  }

  return path.posix.join(normalizedRemoteDir, localRootName);
}

export function normalizeRelativePath(root: string, absolutePath: string): string {
  const relativePath = path.relative(root, absolutePath);
  return toPosixPath(relativePath).replace(/^\.\//, "");
}

export function joinRemotePath(remoteRoot: string, relativePath: string): string {
  return path.posix.join(remoteRoot, relativePath);
}
