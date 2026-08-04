/**
 * Logging facade with pluggable sinks.
 *
 * The framework logs through a single `Logger` which fans out to any number
 * of `LogSink` implementations. Sinks are chosen at runtime:
 *   - globally via the LOG_SINKS env var (comma-separated, default "console")
 *   - per project/test via `test.use({ logSinks: ['console', 'file'] })`
 *   - custom sinks can be added with `registerSink()` and referenced by name.
 */

import { test as base } from '@playwright/test';

export type LogLevel = 'debug' | 'info' | 'warn' | 'error';

export interface LogEntry {
  timestamp: Date;
  level: LogLevel;
  context: string;
  message: string;
}

export interface LogSink {
  write(entry: LogEntry): void;
}

export class Logger {
  constructor(
    private readonly sinks: LogSink[],
    private readonly context: string = '',
  ) {}

  child(context: string): Logger {
    const merged = this.context ? `${this.context} > ${context}` : context;
    return new Logger(this.sinks, merged);
  }

  debug(message: string): void {
    this.write('debug', message);
  }

  info(message: string): void {
    this.write('info', message);
  }

  warn(message: string): void {
    this.write('warn', message);
  }

  error(message: string): void {
    this.write('error', message);
  }

  /**
   * Wraps an action as a named step: shows up in the Playwright report
   * (when a test is active) and is logged to all sinks with its duration.
   */
  async step<T>(title: string, body: () => Promise<T>): Promise<T> {
    const started = Date.now();
    this.debug(`step started: ${title}`);
    try {
      const result = await this.inPlaywrightStep(title, body);
      this.info(`step done: ${title} (${Date.now() - started}ms)`);
      return result;
    } catch (error) {
      this.error(`step failed: ${title} (${Date.now() - started}ms): ${error}`);
      throw error;
    }
  }

  private async inPlaywrightStep<T>(title: string, body: () => Promise<T>): Promise<T> {
    try {
      // test.step is only usable while a test is running; fall back otherwise
      // (e.g. logging from global setup or a worker-scoped fixture).
      base.info();
    } catch {
      return body();
    }
    return base.step(title, body);
  }

  private write(level: LogLevel, message: string): void {
    const entry: LogEntry = { timestamp: new Date(), level, context: this.context, message };
    for (const sink of this.sinks) {
      sink.write(entry);
    }
  }
}

export function formatEntry(entry: LogEntry): string {
  const time = entry.timestamp.toISOString();
  const context = entry.context ? ` [${entry.context}]` : '';
  return `${time} ${entry.level.toUpperCase().padEnd(5)}${context} ${entry.message}`;
}
