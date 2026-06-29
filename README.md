# simpleWebApp

Playwright end-to-end tests that **log in once** and reuse the session (cookies +
localStorage) across all tests, so the login UI runs a single time per test run.

## How it works

Playwright supports this natively via [`storageState`](https://playwright.dev/docs/auth):

1. A dedicated **`setup` project** (`tests/auth.setup.ts`) logs in through the UI
   and writes the authenticated session to `playwright/.auth/user.json`.
2. The real test projects (`chromium`, `firefox`) declare `dependencies: ['setup']`
   so the login runs first, and set `storageState: 'playwright/.auth/user.json'`.
   Every test then starts **already logged in** — no login code in the specs.

```
tests/
  auth.setup.ts      <- logs in once, saves cookies/localStorage
  dashboard.spec.ts  <- reuses the saved session, no login needed
playwright.config.ts <- wires setup -> test projects via storageState
```

## Setup

```bash
npm install
npx playwright install   # download browsers
```

## Run

```bash
# Credentials and target URL are read from env vars (see auth.setup.ts / config)
export BASE_URL=http://localhost:3000
export TEST_USERNAME=you@example.com
export TEST_PASSWORD=your-password

npm test            # run all tests
npm run test:headed # watch it in a browser
npm run report      # open the HTML report
```

## Adapting to your app

In `tests/auth.setup.ts`, replace the selectors and the success check with the
ones that match your real login page (the `getByLabel` / `getByRole` calls and
the post-login `waitForURL` / assertion).

> **Note:** `playwright/.auth/` is git-ignored — the saved session contains live
> credentials and must never be committed.
