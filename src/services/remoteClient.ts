import SftpClient from "ssh2-sftp-client";

import { ResolvedConfig } from "../types";
import { hashStream } from "../utils/hash";
import { Logger } from "../utils/logger";

export class RemoteClient {
  private readonly client = new SftpClient();

  constructor(
    private readonly config: ResolvedConfig,
    private readonly logger: Logger
  ) {}

  async connect(): Promise<void> {
    this.logger.info("正在连接远程主机", {
      host: this.config.ssh.host,
      user: this.config.ssh.username,
      port: this.config.ssh.port
    });

    await this.client.connect({
      host: this.config.ssh.host,
      port: this.config.ssh.port,
      username: this.config.ssh.username,
      privateKey: this.config.ssh.privateKey,
      agent: this.config.ssh.agent,
      password: this.config.ssh.password,
      readyTimeout: 20000
    });
  }

  async disconnect(): Promise<void> {
    try {
      await this.client.end();
    } catch (error) {
      this.logger.debug("关闭远程连接时收到非致命错误", {
        error: error instanceof Error ? error.message : String(error)
      });
    }
  }

  async exists(remotePath: string): Promise<boolean> {
    const result = await this.client.exists(remotePath);
    return Boolean(result);
  }

  async ensureRemoteDir(remoteDir: string): Promise<void> {
    await this.client.mkdir(remoteDir, true);
  }

  async hashRemoteFile(remotePath: string): Promise<string | null> {
    const exists = await this.exists(remotePath);
    if (!exists) {
      return null;
    }

    const stream = this.client.createReadStream(remotePath);
    return hashStream(stream, this.config.hashAlgorithm);
  }

  async uploadFile(localPath: string, remotePath: string): Promise<void> {
    await this.client.fastPut(localPath, remotePath);
  }
}
