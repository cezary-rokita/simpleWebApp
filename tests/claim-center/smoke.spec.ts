import { expect, test } from '../../src/fixtures';

test('ClaimCenter desktop is reachable with a reused session', async ({ cc }) => {
  await cc.open('/');
  expect(await cc.isLoggedIn()).toBe(true);
});
