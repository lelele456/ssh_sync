#!/usr/bin/env node
import { Command } from "commander";

import { runIgnoreAddCommand } from "./commands/ignore";
import { runInitCommand } from "./commands/init";
import { runWatchCommand } from "./commands/watch";
import { LogLevel } from "./types";

async function main(): Promise<void> {
  const program = new Command();

  program.name("ssh-sync").description("Watch local files and sync meaningful changes to a remote SSH target.");

  program
    .command("init")
    .description("Initialize project level config files in the current directory.")
    .option("--root <dir>", "Project root directory. Defaults to the current working directory")
    .option("--host <host>", "Write a default host into the new project config file")
    .option("--remote-dir <dir>", "Write a remote parent directory into the new project config file")
    .action(async (options: Record<string, string>) => {
      try {
        await runInitCommand({
          root: options.root,
          host: options.host,
          remoteDir: options.remoteDir
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`ssh-sync init 执行失败: ${message}`);
        process.exit(1);
      }
    });

  program
    .command("watch")
    .description("Watch the current directory and sync changed files to a remote host.")
    .option("--host <host>", "SSH alias, direct host, or user@ip")
    .option(
      "--remote-dir <dir>",
      "Remote parent directory. Files sync to <dir>/<local-root-name>. Defaults to /tmp"
    )
    .option("--root <dir>", "Local root directory. Defaults to the current working directory")
    .option("--config <path>", "Optional path to the YAML config file")
    .option("--debounce <ms>", "Debounce delay in milliseconds", "1000")
    .option("--log-level <level>", "Log level: debug, info, warn, error", "info")
    .option("--hash <algorithm>", "Hash algorithm for diff detection", "md5")
    .option("--port <port>", "Override SSH port")
    .option("--user <user>", "Override SSH username")
    .option("--identity <path>", "Override SSH private key path")
    .action(async (options: Record<string, string>) => {
      try {
        await runWatchCommand({
          host: options.host,
          remoteDir: options.remoteDir,
          root: options.root,
          config: options.config,
          debounce: options.debounce,
          logLevel: options.logLevel as LogLevel,
          hash: options.hash === "md5" ? "md5" : "md5",
          port: options.port,
          user: options.user,
          identity: options.identity
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`ssh-sync 启动失败: ${message}`);
        process.exit(1);
      }
    });

  const ignoreProgram = program
    .command("ignore")
    .description("Manage project specific ignore patterns.");

  ignoreProgram
    .command("add")
    .description("Add one or more ignore patterns to the project ignore file.")
    .argument("<patterns...>", "Ignore patterns to append")
    .option("--root <dir>", "Project root directory. Defaults to the current working directory")
    .action(async (patterns: string[], options: { root?: string }) => {
      try {
        await runIgnoreAddCommand(patterns, {
          root: options.root
        });
      } catch (error) {
        const message = error instanceof Error ? error.message : String(error);
        console.error(`ssh-sync ignore add 执行失败: ${message}`);
        process.exit(1);
      }
    });

  await program.parseAsync(process.argv);
}

void main();
