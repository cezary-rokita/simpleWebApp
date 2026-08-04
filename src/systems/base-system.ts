import type { Page } from '@playwright/test';
import type { SystemConfig, SystemId } from '../config/environments';
import type { UserCredentials } from '../config/users';
import type { Logger } from '../logging/logger';

/**
 * A "system" is one application under test (PolicyCenter, Salesforce, ...).
 * Each system fixture hands the test an instance of a BaseSystem subclass,
 * bound to a dedicated browser context/page. Page objects for the system
 * should hang off this class (or be created from it) so a test always talks
 * to one system through one entry point.
 */
export abstract class BaseSystem {
  abstract readonly id: SystemId;
  abstract readonly name: string;

  constructor(
    readonly page: Page,
    readonly config: SystemConfig,
    readonly logger: Logger,
  ) {}

  /** UI login used both to mint storage state and for `storageState: 'fresh' | 'none'` runs. */
  abstract login(user: UserCredentials): Promise<void>;

  /** Cheap check for a live session; used to detect expired reused state. */
  abstract isLoggedIn(): Promise<boolean>;

  async open(relativePath = '/'): Promise<void> {
    await this.logger.step(`${this.name}: open ${relativePath}`, async () => {
      await this.page.goto(new URL(relativePath, this.config.baseUrl).toString());
    });
  }
}
