import { expect, test } from '../../src/fixtures';

test.describe('Salesforce smoke', () => {
  test('home is reachable with a reused session', async ({ sf }) => {
    await sf.open('/lightning/page/home');
    expect(await sf.isLoggedIn()).toBe(true);
  });
});
