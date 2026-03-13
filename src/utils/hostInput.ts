export interface ParsedHostInput {
  mode: "alias" | "direct";
  hostAlias: string;
  inlineUser?: string;
}

function isDirectHostTarget(value: string): boolean {
  return (
    value === "localhost" ||
    /^\d{1,3}(?:\.\d{1,3}){3}$/.test(value) ||
    /^\[[0-9a-fA-F:]+\]$/.test(value) ||
    /^[0-9a-fA-F:]+$/.test(value) ||
    value.includes(".")
  );
}

export function parseHostInput(rawHost: string): ParsedHostInput {
  const trimmedHost = rawHost.trim();
  const atIndex = trimmedHost.lastIndexOf("@");
  const hostPart = atIndex >= 0 ? trimmedHost.slice(atIndex + 1).trim() : trimmedHost;

  if (atIndex === -1) {
    return {
      mode: isDirectHostTarget(trimmedHost) ? "direct" : "alias",
      hostAlias: trimmedHost
    };
  }

  if (atIndex <= 0 || atIndex === trimmedHost.length - 1) {
    throw new Error("`--host` 格式不正确。支持 `alias`、`ip --user user` 或 `user@ip`。");
  }

  if (!isDirectHostTarget(hostPart)) {
    throw new Error(
      "`--host user@alias` 不受支持。请改用 `--host alias --user user`，或使用 `--host user@ip`。"
    );
  }

  return {
    mode: "direct",
    hostAlias: hostPart,
    inlineUser: trimmedHost.slice(0, atIndex)
  };
}
