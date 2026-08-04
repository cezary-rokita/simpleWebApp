import { expect, test } from '../../src/fixtures';

test.describe('Salesforce smoke', () => {
  test('home is reachable with a reused session', async ({ sf }) => {
    await sf.open('/lightning/page/home');
    expect(await sf.isLoggedIn()).toBe(true);
  });
});

// Auth-method override: mint the session via the SOAP + frontdoor.jsp API
// flow instead of the UI login form (faster, MFA-friendly for API users).
// The cached state is kept separate from UI-login state automatically.
test.describe('Salesforce via frontdoor session', () => {
  test.use({ sfAuth: { user: 'default', method: 'sf-frontdoor' } });

  test('API-minted session reaches home', async ({ sf }) => {
    await sf.open('/lightning/page/home');
    expect(await sf.isLoggedIn()).toBe(true);
  });
});
