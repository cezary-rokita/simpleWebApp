/**
 * Pluggable authentication strategies.
 *
 * A strategy is "how a session gets established" — UI form, SSO via an IdP,
 * API-minted session, etc. It is orthogonal to storage-state handling: the
 * fixture invokes the resolved strategy whenever a session must be created
 * (minting cached state in 'reuse' mode, or logging in directly in 'fresh'
 * mode), and the storage-state machinery only cares that cookies end up in
 * the context.
 *
 * The method is resolved per system, most specific first:
 *   1. per-test override:            test.use({ pcAuth: { method: 'okta-sso' } })
 *   2. per-environment env var:      PC_UAT_AUTH_METHOD=okta-sso
 *   3. per-system env var:           PC_AUTH_METHOD=okta-sso
 *   4. fallback:                     'default' (the system class's own login())
 *
 * Custom strategies register by name:
 *   registerAuthStrategy('my-sso', new MySsoStrategy(...));
 */

import { expect } from '@playwright/test';
import type { SystemId } from '../config/environments';
import type { UserCredentials } from '../config/users';
import type { BaseSystem } from '../systems/base-system';

export interface AuthStrategy {
  /**
   * Establish an authenticated session in `system.page`'s context.
   * Must leave the page in a logged-in state (session cookies set).
   */
  authenticate(system: BaseSystem, user: UserCredentials): Promise<void>;
}

/** Delegates to the system class's native UI login (GW login DV, SF form, ...). */
export class DefaultUiLoginStrategy implements AuthStrategy {
  async authenticate(system: BaseSystem, user: UserCredentials): Promise<void> {
    await system.login(user);
  }
}

/**
 * TEMPLATE: SSO via an Okta-hosted sign-in page.
 *
 * Flow: open the app → get redirected to the IdP → submit credentials on the
 * IdP form → get redirected back with a session. Selectors match the current
 * Okta sign-in widget; pass custom ones for an older widget or a different
 * IdP (ADFS, Azure AD), or subclass for multi-step flows (MFA prompts).
 */
export class OktaSsoStrategy implements AuthStrategy {
  constructor(
    private readonly selectors = {
      username: 'input[name="identifier"]',
      password: 'input[name="credentials.passcode"]',
      submit: 'input[type="submit"]',
    },
  ) {}

  async authenticate(system: BaseSystem, user: UserCredentials): Promise<void> {
    const { page, config, logger } = system;
    await logger.step(`${system.name}: SSO login as ${user.role} (${user.username})`, async () => {
      await page.goto(config.baseUrl); // app redirects to the IdP
      await page.locator(this.selectors.username).fill(user.username);
      // Okta's identifier-first flow may need a "Next" click before the
      // password field renders; the fill below auto-waits either way.
      await page.locator(this.selectors.password).fill(user.password);
      await page.locator(this.selectors.submit).click();
      // Back on the app with a live session.
      await page.waitForURL((url) => config.baseUrl.startsWith(url.origin), {
        waitUntil: 'domcontentloaded',
      });
      await expect.poll(() => system.isLoggedIn(), { timeout: 15_000 }).toBe(true);
    });
  }
}

/**
 * Salesforce API-minted session: SOAP login for a session id, then
 * frontdoor.jsp to convert it into browser cookies. Much faster than the UI
 * form and immune to login-page changes; works for API-enabled users. For
 * OAuth-only or MFA-enforced orgs, swap the SOAP call for an OAuth
 * username-password / JWT bearer token request — frontdoor.jsp accepts
 * access tokens the same way.
 */
export class SalesforceFrontdoorStrategy implements AuthStrategy {
  constructor(private readonly apiVersion = '60.0') {}

  async authenticate(system: BaseSystem, user: UserCredentials): Promise<void> {
    const { page, config, logger } = system;
    await logger.step(`${system.name}: frontdoor login as ${user.role}`, async () => {
      const escape = (v: string) =>
        v.replace(/&/g, '&amp;').replace(/</g, '&lt;').replace(/>/g, '&gt;');
      const response = await page.request.post(
        `${config.baseUrl}/services/Soap/u/${this.apiVersion}`,
        {
          headers: { 'Content-Type': 'text/xml; charset=UTF-8', SOAPAction: 'login' },
          data:
            `<?xml version="1.0" encoding="utf-8"?>` +
            `<env:Envelope xmlns:env="http://schemas.xmlsoap.org/soap/envelope/" xmlns:urn="urn:partner.soap.sforce.com">` +
            `<env:Body><urn:login><urn:username>${escape(user.username)}</urn:username>` +
            `<urn:password>${escape(user.password)}</urn:password></urn:login></env:Body></env:Envelope>`,
        },
      );
      const body = await response.text();
      const sessionId = /<sessionId>([^<]+)<\/sessionId>/.exec(body)?.[1];
      const serverUrl = /<serverUrl>([^<]+)<\/serverUrl>/.exec(body)?.[1];
      if (!sessionId || !serverUrl) {
        const fault = /<faultstring>([^<]*)<\/faultstring>/.exec(body)?.[1];
        throw new Error(`Salesforce SOAP login failed${fault ? `: ${fault}` : ''}`);
      }
      const instanceOrigin = new URL(serverUrl).origin;
      await page.goto(
        `${instanceOrigin}/secur/frontdoor.jsp?sid=${encodeURIComponent(sessionId)}`,
        { waitUntil: 'domcontentloaded' },
      );
      await expect.poll(() => system.isLoggedIn(), { timeout: 15_000 }).toBe(true);
    });
  }
}

const strategyRegistry = new Map<string, AuthStrategy>([
  ['default', new DefaultUiLoginStrategy()],
  ['okta-sso', new OktaSsoStrategy()],
  ['sf-frontdoor', new SalesforceFrontdoorStrategy()],
]);

/** Register a custom strategy (or replace a built-in) under a name usable as auth method. */
export function registerAuthStrategy(name: string, strategy: AuthStrategy): void {
  strategyRegistry.set(name, strategy);
}

export function resolveAuthMethod(
  systemId: SystemId,
  envName: string,
  override?: string,
): string {
  const sys = systemId.toUpperCase();
  return (
    override ??
    process.env[`${sys}_${envName.toUpperCase()}_AUTH_METHOD`] ??
    process.env[`${sys}_AUTH_METHOD`] ??
    'default'
  );
}

export function getAuthStrategy(method: string): AuthStrategy {
  const strategy = strategyRegistry.get(method);
  if (!strategy) {
    throw new Error(
      `Unknown auth method "${method}". Known methods: ${[...strategyRegistry.keys()].join(', ')}`,
    );
  }
  return strategy;
}
