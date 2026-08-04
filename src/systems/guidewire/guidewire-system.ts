import type { Locator } from '@playwright/test';
import type { UserCredentials } from '../../config/users';
import { BaseSystem } from '../base-system';

/**
 * Shared behavior for all GuideWire InsuranceSuite centers (PC/CC/BC).
 * The default locators match the stock GuideWire login screen
 * (Login-LoginScreen-LoginDV-*); override the protected getters in a
 * subclass if a center has a customized login page.
 *
 * Note: GuideWire enforces one active session per user by default — a second
 * login can invalidate the first session's cookies. When running in parallel
 * with `storageState: 'fresh'`, use `perWorker: true` with a worker-indexed
 * user pool (see src/config/users.ts) to avoid tests kicking each other out.
 */
export abstract class GuideWireSystem extends BaseSystem {
  protected get usernameInput(): Locator {
    return this.page.locator('input[name$="username"]');
  }

  protected get passwordInput(): Locator {
    return this.page.locator('input[name$="password"]');
  }

  protected get submitButton(): Locator {
    return this.page.locator('[id$="submit"]');
  }

  /** The tab bar only renders for an authenticated session. */
  protected get loggedInMarker(): Locator {
    return this.page.locator('[id*="TabBar"]');
  }

  async login(user: UserCredentials): Promise<void> {
    await this.logger.step(`${this.name}: login as ${user.role} (${user.username})`, async () => {
      await this.page.goto(this.config.baseUrl);
      await this.usernameInput.fill(user.username);
      await this.passwordInput.fill(user.password);
      await this.submitButton.click();
      await this.loggedInMarker.waitFor({ state: 'visible' });
    });
  }

  async isLoggedIn(): Promise<boolean> {
    return (await this.loggedInMarker.count()) > 0;
  }
}
