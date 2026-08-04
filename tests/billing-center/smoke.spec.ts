import { expect, test } from '../../src/fixtures';

test('BillingCenter desktop is reachable with a reused session', async ({ bc }) => {
  await bc.open('/');
  expect(await bc.isLoggedIn()).toBe(true);
});
