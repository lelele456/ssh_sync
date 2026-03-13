import { createHash } from "crypto";
import { createReadStream, ReadStream } from "fs";

import { HashAlgorithm } from "../types";

export function hashStream(stream: NodeJS.ReadableStream, algorithm: HashAlgorithm): Promise<string> {
  return new Promise((resolve, reject) => {
    const hash = createHash(algorithm);

    stream.on("data", (chunk) => {
      hash.update(chunk);
    });
    stream.on("end", () => {
      resolve(hash.digest("hex"));
    });
    stream.on("error", reject);
  });
}

export async function hashFile(filePath: string, algorithm: HashAlgorithm): Promise<string> {
  const stream: ReadStream = createReadStream(filePath);
  return hashStream(stream, algorithm);
}
