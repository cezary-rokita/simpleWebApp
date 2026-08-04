import { expect, test } from '../../src/fixtures';

// Two systems in ONE test: each fixture owns a separate browser context,
// so PC and SF sessions coexist without sharing cookies or storage.
test('policy data is consistent between PolicyCenter and Salesforce', async ({ pc, sf }) => {
  await pc.open('/');
  await sf.open('/lightning/page/home');

  expect(await pc.isLoggedIn()).toBe(true);
  expect(await sf.isLoggedIn()).toBe(true);

  // From here: create a policy in PC, assert the synced record in SF, etc.
});
