import * as fs from 'fs';
import * as path from 'path';
import type { TestInfo } from '@playwright/test';
import { formatEntry, LogEntry, Logger, LogSink } from './logger';

/** Writes to stdout/stderr; the default sink. */
export class ConsoleSink implements LogSink {
  constructor(private readonly minLevel: 'debug' | 'info' = 'info') {}

  write(entry: LogEntry): void {
    if (this.minLevel === 'info' && entry.level === 'debug') return;
    const line = formatEntry(entry);
    if (entry.level === 'error') console.error(line);
    else if (entry.level === 'warn') console.warn(line);
    else console.log(line);
  }
}

/** Appends to a log file (one file per worker process by default). */
export class FileSink implements LogSink {
  private readonly stream: fs.WriteStream;

  constructor(filePath?: string) {
    const target =
      filePath ??
      path.join('logs', `worker-${process.env.TEST_PARALLEL_INDEX ?? process.pid}.log`);
    fs.mkdirSync(path.dirname(target), { recursive: true });
    this.stream = fs.createWriteStream(target, { flags: 'a' });
  }

  write(entry: LogEntry): void {
    this.stream.write(formatEntry(entry) + '\n');
  }
}

/**
 * Buffers entries and attaches them to the Playwright test report, so each
 * test's HTML report carries its own log. Requires a TestInfo, therefore it
 * is created per test by the logger fixture.
 */
export class ReportAttachmentSink implements LogSink {
  private readonly lines: string[] = [];

  constructor(private readonly testInfo: TestInfo) {}

  write(entry: LogEntry): void {
    this.lines.push(formatEntry(entry));
  }

  async flush(): Promise<void> {
    if (this.lines.length === 0) return;
    await this.testInfo.attach('framework-log', {
      body: this.lines.join('\n'),
      contentType: 'text/plain',
    });
  }
}

export type SinkFactory = (ctx: { testInfo?: TestInfo }) => LogSink;

const sinkRegistry = new Map<string, SinkFactory>([
  ['console', () => new ConsoleSink()],
  ['console-debug', () => new ConsoleSink('debug')],
  ['file', () => new FileSink()],
  [
    'report',
    ({ testInfo }) => {
      if (!testInfo) throw new Error('The "report" sink can only be used inside a test.');
      return new ReportAttachmentSink(testInfo);
    },
  ],
]);

/** Register a custom sink (e.g. Splunk/ELK forwarder) under a name usable in logSinks. */
export function registerSink(name: string, factory: SinkFactory): void {
  sinkRegistry.set(name, factory);
}

export function createLogger(
  sinkNames: string[],
  ctx: { testInfo?: TestInfo; context?: string },
): { logger: Logger; sinks: LogSink[] } {
  const sinks = sinkNames.map((name) => {
    const factory = sinkRegistry.get(name);
    if (!factory) {
      throw new Error(
        `Unknown log sink "${name}". Known sinks: ${[...sinkRegistry.keys()].join(', ')}`,
      );
    }
    return factory(ctx);
  });
  return { logger: new Logger(sinks, ctx.context ?? ''), sinks };
}

export function defaultSinkNames(): string[] {
  return (process.env.LOG_SINKS ?? 'console')
    .split(',')
    .map((s) => s.trim())
    .filter(Boolean);
}
