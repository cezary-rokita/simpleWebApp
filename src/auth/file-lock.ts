import * as fs from 'fs';

/**
 * Minimal cross-process mutex based on atomic `mkdir`.
 *
 * Playwright workers are separate OS processes, so an in-memory mutex is not
 * enough to serialize logins for a shared storage-state file. `fs.mkdirSync`
 * is atomic on all platforms: exactly one process wins. Locks older than
 * `staleMs` are treated as leftovers from a crashed worker and are broken.
 */
export interface FileLockOptions {
  /** How long to keep retrying before giving up. */
  timeoutMs?: number;
  /** Age after which an existing lock is considered abandoned. */
  staleMs?: number;
  /** Delay between acquisition attempts. */
  pollMs?: number;
}

const sleep = (ms: number) => new Promise((resolve) => setTimeout(resolve, ms));

export async function withFileLock<T>(
  lockPath: string,
  fn: () => Promise<T>,
  { timeoutMs = 120_000, staleMs = 180_000, pollMs = 250 }: FileLockOptions = {},
): Promise<T> {
  const deadline = Date.now() + timeoutMs;

  for (;;) {
    try {
      fs.mkdirSync(lockPath, { recursive: false });
      break;
    } catch (error: unknown) {
      if ((error as NodeJS.ErrnoException).code !== 'EEXIST') throw error;
      try {
        const age = Date.now() - fs.statSync(lockPath).mtimeMs;
        if (age > staleMs) {
          fs.rmSync(lockPath, { recursive: true, force: true });
          continue;
        }
      } catch {
        // Lock vanished between mkdir and stat; retry immediately.
        continue;
      }
      if (Date.now() > deadline) {
        throw new Error(`Timed out waiting for lock ${lockPath} after ${timeoutMs}ms`);
      }
      await sleep(pollMs);
    }
  }

  try {
    return await fn();
  } finally {
    fs.rmSync(lockPath, { recursive: true, force: true });
  }
}
