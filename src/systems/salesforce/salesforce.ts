import type { SystemId } from '../../config/environments';
import type { UserCredentials } from '../../config/users';
import { BaseSystem } from '../base-system';

/**
 * Salesforce Lightning instance.
 *
 * UI login works for the backbone, but real Salesforce orgs usually add MFA
 * or SSO. For those, replace `login` with an API-based flow (SOAP login /
 * OAuth to obtain a session id, then navigate through frontdoor.jsp) — the
 * fixture and storage-state machinery do not care how the session is minted,
 * only that cookies end up in the context.
 */
export class Salesforce extends BaseSystem {
  readonly id: SystemId = 'sf';
  readonly name = 'Salesforce';

  async login(user: UserCredentials): Promise<void> {
    await this.logger.step(`${this.name}: login as ${user.role} (${user.username})`, async () => {
      await this.page.goto(this.config.baseUrl);
      await this.page.locator('#username').fill(user.username);
      await this.page.locator('#password').fill(user.password);
      await this.page.locator('#Login').click();
      await this.page.waitForURL((url) => !url.pathname.includes('login'), {
        waitUntil: 'domcontentloaded',
      });
    });
  }

  async isLoggedIn(): Promise<boolean> {
    return !this.page.url().includes('login');
  }
}
