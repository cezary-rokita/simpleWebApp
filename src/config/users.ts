/**
 * User/credential resolution.
 *
 * Tests reference users by ROLE (e.g. "underwriter", "adjuster", "admin").
 * Credentials are resolved from environment variables by convention, most
 * specific first:
 *
 *   <SYSTEM>_<ENV>_<ROLE>_W<workerIndex>_USERNAME / _PASSWORD   (per-worker pool)
 *   <SYSTEM>_<ENV>_<ROLE>_USERNAME / _PASSWORD
 *   <SYSTEM>_<ROLE>_W<workerIndex>_USERNAME / _PASSWORD
 *   <SYSTEM>_<ROLE>_USERNAME / _PASSWORD
 *
 * The per-worker pool matters for systems (like GuideWire) that enforce a
 * single active session per user: give each parallel worker its own account
 * (e.g. PC_UNDERWRITER_W0_*, PC_UNDERWRITER_W1_*) and enable `perWorker`
 * in the fixture's auth options.
 */

import type { SystemId } from './environments';

export interface UserCredentials {
  /** Stable identity used to key storage-state files (role + username). */
  id: string;
  role: string;
  username: string;
  password: string;
}

export function getUser(
  system: SystemId,
  envName: string,
  role: string,
  workerIndex?: number,
): UserCredentials {
  const sys = system.toUpperCase();
  const env = envName.toUpperCase();
  const rol = role.toUpperCase().replace(/[^A-Z0-9]/g, '_');

  const prefixes = [
    workerIndex !== undefined ? `${sys}_${env}_${rol}_W${workerIndex}` : undefined,
    `${sys}_${env}_${rol}`,
    workerIndex !== undefined ? `${sys}_${rol}_W${workerIndex}` : undefined,
    `${sys}_${rol}`,
  ].filter((p): p is string => p !== undefined);

  for (const prefix of prefixes) {
    const username = process.env[`${prefix}_USERNAME`];
    const password = process.env[`${prefix}_PASSWORD`];
    if (username && password) {
      return { id: `${role}-${username}`.toLowerCase(), role, username, password };
    }
  }

  throw new Error(
    `No credentials found for role "${role}" on system "${system}" (env "${envName}"). ` +
      `Define one of: ${prefixes.map((p) => `${p}_USERNAME/_PASSWORD`).join(', ')}`,
  );
}
