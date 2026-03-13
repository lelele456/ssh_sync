declare module "picomatch" {
  interface PicomatchOptions {
    dot?: boolean;
    basename?: boolean;
    nocase?: boolean;
  }

  type Matcher = (input: string) => boolean;

  export default function picomatch(pattern: string, options?: PicomatchOptions): Matcher;
}

declare module "ssh2-sftp-client" {
  class SftpClient {
    connect(config: {
      host: string;
      port?: number;
      username?: string;
      privateKey?: Buffer;
      agent?: string;
      password?: string;
      readyTimeout?: number;
    }): Promise<void>;
    end(): Promise<void>;
    exists(remotePath: string): Promise<string | false>;
    mkdir(remoteDir: string, recursive?: boolean): Promise<void>;
    createReadStream(remotePath: string): NodeJS.ReadableStream;
    fastPut(localPath: string, remotePath: string): Promise<void>;
  }

  export default SftpClient;
}
