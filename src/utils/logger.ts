import { LogLevel } from "../types";

const LEVEL_ORDER: Record<LogLevel, number> = {
  debug: 10,
  info: 20,
  warn: 30,
  error: 40
};

type TransientRenderer = () => string | undefined;

function serialize(meta?: Record<string, unknown>): string {
  if (!meta || Object.keys(meta).length === 0) {
    return "";
  }

  return ` ${JSON.stringify(meta)}`;
}

export class Logger {
  private static transientRenderer?: TransientRenderer;
  private static transientWidth = 0;

  constructor(private readonly level: LogLevel) {}

  static setTransientRenderer(renderer?: TransientRenderer): void {
    Logger.transientRenderer = renderer;
    Logger.refreshTransient();
  }

  static refreshTransient(): void {
    if (!process.stdout.isTTY) {
      return;
    }

    Logger.clearTransient();
    Logger.renderTransient();
  }

  private static clearTransient(): void {
    if (!process.stdout.isTTY || Logger.transientWidth === 0) {
      return;
    }

    process.stdout.write(`\r${" ".repeat(Logger.transientWidth)}\r`);
    Logger.transientWidth = 0;
  }

  private static renderTransient(): void {
    if (!process.stdout.isTTY || !Logger.transientRenderer) {
      return;
    }

    const rawLine = Logger.transientRenderer();
    if (!rawLine) {
      return;
    }

    const columns = process.stdout.columns ?? rawLine.length;
    const normalizedLine =
      rawLine.length >= columns ? rawLine.slice(0, Math.max(columns - 1, 1)) : rawLine;
    process.stdout.write(`\r${normalizedLine}`);
    Logger.transientWidth = normalizedLine.length;
  }

  private shouldLog(level: LogLevel): boolean {
    return LEVEL_ORDER[level] >= LEVEL_ORDER[this.level];
  }

  private write(level: LogLevel, message: string, meta?: Record<string, unknown>): void {
    if (!this.shouldLog(level)) {
      return;
    }

    Logger.clearTransient();
    const line = `${new Date().toISOString()} ${level.toUpperCase()} ${message}${serialize(meta)}`;
    if (level === "error") {
      console.error(line);
      Logger.renderTransient();
      return;
    }

    console.log(line);
    Logger.renderTransient();
  }

  debug(message: string, meta?: Record<string, unknown>): void {
    this.write("debug", message, meta);
  }

  info(message: string, meta?: Record<string, unknown>): void {
    this.write("info", message, meta);
  }

  warn(message: string, meta?: Record<string, unknown>): void {
    this.write("warn", message, meta);
  }

  error(message: string, meta?: Record<string, unknown>): void {
    this.write("error", message, meta);
  }
}
