/**
 * Framework fixtures.
 *
 * One fixture per system (`pc`, `cc`, `bc`, `sf`), each backed by its OWN
 * browser context — a test can use several systems at once and their
 * sessions never bleed into each other. Auth behavior is a per-system test
 * OPTION (`pcAuth`, `sfAuth`, ...), overridable at any level:
 *
 *   // whole file / describe block:
 *   test.use({ pcAuth: { user: 'manager', storageState: 'fresh' } });
 *
 * Storage-state modes:
 *   'reuse' (default) — log in once per (system, env, user) across all
 *       workers, cache the state under .auth/, share it. Cross-process
 *       locking guarantees a single login; contexts get their own copy.
 *   'fresh' — always perform a UI login inside this test's context; nothing
 *       is read from or written to the shared cache.
 *   'none'  — start unauthenticated (login-page tests, negative tests).
 */

import { test as base, expect } from '@playwright/test';
import { getAuthStrategy, resolveAuthMethod } from '../auth/auth-strategies';
import { StorageStateManager } from '../auth/storage-state-manager';
import { EnvironmentConfig, getEnvironment, requireSystem, SystemId } from '../config/environments';
import { getUser } from '../config/users';
import { createLogger, defaultSinkNames, ReportAttachmentSink } from '../logging/sinks';
import type { Logger } from '../logging/logger';
import { BaseSystem } from '../systems/base-system';
import { BillingCenter } from '../systems/guidewire/billing-center';
import { ClaimCenter } from '../systems/guidewire/claim-center';
import { PolicyCenter } from '../systems/guidewire/policy-center';
import { Salesforce } from '../systems/salesforce/salesforce';

export type StorageStateMode = 'reuse' | 'fresh' | 'none';

export interface SystemAuthOptions {
  /** Role name resolved to credentials via env vars (see src/config/users.ts). */
  user: string;
  /** Default 'reuse'. */
  storageState?: StorageStateMode;
  /**
   * How the session is established: 'default' (the system's native UI
   * login), 'okta-sso', 'sf-frontdoor', or any name registered via
   * registerAuthStrategy(). Falls back to <SYSTEM>_<ENV>_AUTH_METHOD /
   * <SYSTEM>_AUTH_METHOD env vars, then 'default'.
   */
  method?: string;
  /** Overrides the manager's default state expiry for this system. */
  maxAgeMinutes?: number;
  /**
   * Give each parallel worker its own session/state file (and, when a
   * worker-indexed user pool is configured, its own account). Use for
   * systems that terminate a session when the same user logs in twice.
   */
  perWorker?: boolean;
}

interface FrameworkOptions {
  logSinks: string[];
  pcAuth: SystemAuthOptions;
  ccAuth: SystemAuthOptions;
  bcAuth: SystemAuthOptions;
  sfAuth: SystemAuthOptions;
}

interface FrameworkWorkerFixtures {
  environment: EnvironmentConfig;
  storageStateManager: StorageStateManager;
}

interface FrameworkFixtures {
  logger: Logger;
  pc: PolicyCenter;
  cc: ClaimCenter;
  bc: BillingCenter;
  sf: Salesforce;
}

type SystemCtor<T extends BaseSystem> = new (
  page: BaseSystem['page'],
  config: BaseSystem['config'],
  logger: Logger,
) => T;

interface ProvisionArgs<T extends BaseSystem> {
  systemId: SystemId;
  SystemClass: SystemCtor<T>;
  auth: SystemAuthOptions;
  browser: import('@playwright/test').Browser;
  environment: EnvironmentConfig;
  storageStateManager: StorageStateManager;
  logger: Logger;
  testInfo: import('@playwright/test').TestInfo;
}

/**
 * Shared provisioning flow for every system fixture:
 * resolve config/user → ensure storage state (locked, if 'reuse') →
 * open a dedicated context → hand the system object to the test.
 */
async function provisionSystem<T extends BaseSystem>(
  args: ProvisionArgs<T>,
  use: (system: T) => Promise<void>,
): Promise<void> {
  const { systemId, SystemClass, auth, browser, environment, storageStateManager, testInfo } = args;

  const systemConfig = requireSystem(environment, systemId);
  const mode: StorageStateMode = auth.storageState ?? 'reuse';
  const workerIndex = auth.perWorker ? testInfo.parallelIndex : undefined;
  const logger = args.logger.child(systemId);
  const user = mode === 'none' ? undefined : getUser(systemId, environment.name, auth.user, workerIndex);
  const method = resolveAuthMethod(systemId, environment.name, auth.method);
  const strategy = getAuthStrategy(method);

  // Sessions minted by different methods are not interchangeable (an SSO
  // session carries IdP cookies a form login doesn't), so the method is part
  // of the state-file identity alongside the worker discriminator.
  const suffix =
    [method !== 'default' ? method : undefined, auth.perWorker ? `w${testInfo.parallelIndex}` : undefined]
      .filter(Boolean)
      .join('--') || undefined;

  let storageStatePath: string | undefined;
  if (mode === 'reuse' && user) {
    storageStatePath = await storageStateManager.ensure(
      {
        system: systemId,
        env: environment.name,
        user: user.id,
        suffix,
      },
      async (statePath) => {
        logger.info(`minting storage state for ${systemId}/${user.id} via "${method}"`);
        const context = await browser.newContext({ baseURL: systemConfig.baseUrl });
        try {
          const page = await context.newPage();
          const system = new SystemClass(page, systemConfig, logger);
          await strategy.authenticate(system, user);
          await context.storageState({ path: statePath });
        } finally {
          await context.close();
        }
      },
      auth.maxAgeMinutes,
    );
  }

  const context = await browser.newContext({
    baseURL: systemConfig.baseUrl,
    storageState: storageStatePath,
  });
  try {
    const page = await context.newPage();
    const system = new SystemClass(page, systemConfig, logger);
    if (mode === 'fresh' && user) {
      await strategy.authenticate(system, user);
    }
    await use(system);
  } finally {
    await context.close();
  }
}

export const test = base.extend<FrameworkOptions & FrameworkFixtures, FrameworkWorkerFixtures>({
  // ---- options (overridable via test.use / project config) ----
  logSinks: [defaultSinkNames(), { option: true }],
  pcAuth: [{ user: 'default' }, { option: true }],
  ccAuth: [{ user: 'default' }, { option: true }],
  bcAuth: [{ user: 'default' }, { option: true }],
  sfAuth: [{ user: 'default' }, { option: true }],

  // ---- infrastructure ----
  environment: [
    async ({}, use) => {
      await use(getEnvironment());
    },
    { scope: 'worker' },
  ],

  storageStateManager: [
    async ({}, use) => {
      await use(new StorageStateManager());
    },
    { scope: 'worker' },
  ],

  logger: async ({ logSinks }, use, testInfo) => {
    const { logger, sinks } = createLogger(logSinks, { testInfo, context: testInfo.title });
    await use(logger);
    for (const sink of sinks) {
      if (sink instanceof ReportAttachmentSink) await sink.flush();
    }
  },

  // ---- systems ----
  pc: async ({ browser, environment, storageStateManager, logger, pcAuth }, use, testInfo) => {
    await provisionSystem(
      { systemId: 'pc', SystemClass: PolicyCenter, auth: pcAuth, browser, environment, storageStateManager, logger, testInfo },
      use,
    );
  },

  cc: async ({ browser, environment, storageStateManager, logger, ccAuth }, use, testInfo) => {
    await provisionSystem(
      { systemId: 'cc', SystemClass: ClaimCenter, auth: ccAuth, browser, environment, storageStateManager, logger, testInfo },
      use,
    );
  },

  bc: async ({ browser, environment, storageStateManager, logger, bcAuth }, use, testInfo) => {
    await provisionSystem(
      { systemId: 'bc', SystemClass: BillingCenter, auth: bcAuth, browser, environment, storageStateManager, logger, testInfo },
      use,
    );
  },

  sf: async ({ browser, environment, storageStateManager, logger, sfAuth }, use, testInfo) => {
    await provisionSystem(
      { systemId: 'sf', SystemClass: Salesforce, auth: sfAuth, browser, environment, storageStateManager, logger, testInfo },
      use,
    );
  },
});

export { expect };
