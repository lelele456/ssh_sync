import readline from "readline";
import { Writable } from "stream";

class HiddenOutput extends Writable {
  muted = false;

  _write(
    chunk: Buffer | string,
    encoding: BufferEncoding,
    callback: (error?: Error | null) => void
  ): void {
    if (!this.muted) {
      const text = typeof chunk === "string" ? chunk : chunk.toString(encoding);
      process.stdout.write(text);
    }

    callback();
  }
}

export function canPromptPassword(): boolean {
  return Boolean(process.stdin.isTTY && process.stdout.isTTY);
}

export async function promptPassword(question: string): Promise<string> {
  if (!canPromptPassword()) {
    return "";
  }

  const output = new HiddenOutput();
  const rl = readline.createInterface({
    input: process.stdin,
    output,
    terminal: true
  });

  process.stdout.write(question);
  output.muted = true;

  try {
    const answer = await new Promise<string>((resolve, reject) => {
      rl.question("", (value) => {
        resolve(value);
      });
      rl.on("SIGINT", () => {
        reject(new Error("用户取消了密码输入。"));
      });
    });

    process.stdout.write("\n");
    return answer;
  } finally {
    output.muted = false;
    rl.close();
  }
}
