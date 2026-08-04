import * as fs from 'fs';
import * as path from 'path';
import { withFileLock } from './file-lock';

/**
 * Owns authenticated storage-state files, one per (system, environment, user
 * [, worker]) combination, stored under `.auth/`.
 *
 * Isolation model
 * ---------------
 * - A state file is only ever *written* while holding a cross-process file
 *   lock, so parallel workers needing the same user trigger exactly one login;
 *   everyone else waits and then reuses the file.
 * - Playwright *copies* the storage state into each new browser context, so
 *   tests can never corrupt each other's sessions through the file — each test
 *   works on its own in-memory copy inside its own context.
 * - Files expire after `maxAgeMinutes` (mtime-based) and are recreated on
 *   next use, which handles server-side session timeouts.
 */
export interface StateKey {
  system: string;
  env: string;
  /** Stable user identity, e.g. "underwriter-uw01". */
  user: string;
  /** Extra discriminator, e.g. "w3" when each worker keeps its own session. */
  suffix?: string;
}

export class StorageStateManager {
  constructor(
    private readonly baseDir: string = '.auth',
    private readonly defaultMaxAgeMinutes: number = 30,
  ) {}

  filePath(key: StateKey): string {
    const sanitize = (value: string) => value.replace(/[^a-zA-Z0-9._-]/g, '_');
    const parts = [key.system, key.env, key.user, key.suffix].filter(Boolean) as string[];
    return path.join(this.baseDir, `${parts.map(sanitize).join('--')}.json`);
  }

  /**
   * Returns the path to a valid storage-state file for `key`, invoking
   * `create` (under a cross-process lock) if none exists or it has expired.
   */
  async ensure(
    key: StateKey,
    create: (statePath: string) => Promise<void>,
    maxAgeMinutes?: number,
  ): Promise<string> {
    fs.mkdirSync(this.baseDir, { recursive: true });
    const statePath = this.filePath(key);
    const maxAgeMs = (maxAgeMinutes ?? this.defaultMaxAgeMinutes) * 60_000;

    await withFileLock(`${statePath}.lock`, async () => {
      if (!this.isFresh(statePath, maxAgeMs)) {
        const tempPath = `${statePath}.tmp`;
        await create(tempPath);
        fs.renameSync(tempPath, statePath); // atomic swap; readers never see a partial file
      }
    });

    return statePath;
  }

  /** Drop a cached state, forcing re-login on next use (e.g. after a logout test). */
  invalidate(key: StateKey): void {
    fs.rmSync(this.filePath(key), { force: true });
  }

  private isFresh(statePath: string, maxAgeMs: number): boolean {
    try {
      return Date.now() - fs.statSync(statePath).mtimeMs < maxAgeMs;
    } catch {
      return false;
    }
  }
}
