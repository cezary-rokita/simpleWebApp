# Multi-System Playwright Framework

Playwright + TypeScript test framework for GuideWire InsuranceSuite centers
(PolicyCenter, ClaimCenter, BillingCenter) and Salesforce, designed for
parallel execution across multiple environments and users.

## Architecture

```
src/
├── config/
│   ├── environments.ts   TEST_ENV selection; base URLs resolved by convention
│   └── users.ts          role → credentials resolution, per-worker user pools
├── logging/
│   ├── logger.ts         Logger facade (levels + steps), fans out to sinks
│   └── sinks.ts          console / file / report sinks + registry for custom ones
├── auth/
│   ├── auth-strategies.ts  pluggable login methods (UI form / SSO / API) + registry
│   ├── file-lock.ts      cross-process mutex (mkdir-based, stale-safe)
│   └── storage-state-manager.ts  cached auth state per (system, env, user)
├── systems/
│   ├── base-system.ts    abstract System: page + config + logger + login()
│   ├── guidewire/        GuideWireSystem base + PC / CC / BC subclasses
│   └── salesforce/       Salesforce system
└── fixtures/
    └── index.ts          `test` with pc / cc / bc / sf fixtures + auth options
tests/
├── policy-center/  claim-center/  billing-center/  salesforce/  cross-system/
```

## Core concepts

### One fixture per system, one context per fixture

Each system fixture (`pc`, `cc`, `bc`, `sf`) provisions its own **browser
context**. A test may use several systems at once (see
`tests/cross-system/`) and their cookies/sessions never mix. Adding a new
system = subclass `BaseSystem` (or `GuideWireSystem`), add one fixture block
in `src/fixtures/index.ts`, add a project in `playwright.config.ts`.

### Storage state without test interference

`StorageStateManager` caches authenticated storage state in `.auth/`, keyed
by `system--env--user[--worker]`. The interference problem is solved on three
levels:

1. **Write path is serialized**: state files are only written while holding a
   cross-process file lock, so N parallel workers needing the same user
   produce exactly **one** login; the rest wait briefly and reuse the file.
   Writes go to a temp file and are atomically renamed, so a reader can never
   observe a half-written state.
2. **Read path is copy-on-use**: Playwright copies the state into each new
   context, so a test can log out, expire, or trash its session without
   affecting any other test.
3. **Expiry**: files older than `maxAgeMinutes` (default 30) are re-minted,
   handling server-side session timeouts.

Auth behavior is a per-system test *option*, override it at any level:

```ts
// whole file or describe block
test.use({ pcAuth: { user: 'underwriter' } });                         // different user, cached
test.use({ pcAuth: { user: 'underwriter', storageState: 'fresh' } });  // real UI login, no cache
test.use({ pcAuth: { user: 'default', storageState: 'none' } });       // unauthenticated
```

| mode | behavior |
|---|---|
| `reuse` (default) | login once per (system, env, user) across all workers, share cached state |
| `fresh` | UI login inside the test's own context; never touches the shared cache |
| `none` | start unauthenticated (login page / negative tests) |

### Auth strategies (how sessions are established)

Orthogonal to storage-state handling: whenever a session must be created,
the fixture invokes an `AuthStrategy` — the storage-state machinery doesn't
care how cookies are minted. Built-in strategies:

- `default` — the system class's native UI login (GW login DV / SF form)
- `okta-sso` — template for an Okta-hosted IdP redirect flow (tune selectors
  or subclass for MFA steps; adaptable to ADFS / Azure AD)
- `sf-frontdoor` — Salesforce SOAP login + `frontdoor.jsp`, an API-minted
  session that skips the UI form entirely (swap in OAuth for MFA-only orgs)

The method resolves per system, most specific first: per-test override →
`<SYSTEM>_<ENV>_AUTH_METHOD` → `<SYSTEM>_AUTH_METHOD` → `default`. So QA can
use local form login while UAT goes through SSO, with no test changes:

```bash
PC_UAT_AUTH_METHOD=okta-sso
SF_AUTH_METHOD=sf-frontdoor
```

```ts
// or per test/block:
test.use({ sfAuth: { user: 'default', method: 'sf-frontdoor' } });
```

Custom strategies register by name:

```ts
registerAuthStrategy('azure-sso', new MyAzureStrategy());
```

Sessions minted by different methods carry different cookies, so the method
is part of the state-file identity — SSO state and form-login state never
mix in the cache. Note for SSO: align `maxAgeMinutes` with the IdP session
lifetime, and use `perWorker` if the IdP limits concurrent sessions.

**Single-session systems**: GuideWire kills a user's first session when the
same user logs in again. For parallel `fresh` logins (or to isolate sessions
entirely), set `perWorker: true` and define a worker-indexed user pool
(`PC_QA_UNDERWRITER_W0_USERNAME`, `..._W1_...`): each worker then gets its own
account and state file.

### Environments & users

`TEST_ENV` picks the environment; everything else resolves from environment
variables by convention (see `.env.example`):

- URLs: `PC_QA_BASE_URL` → fallback `PC_BASE_URL`
- Credentials: `PC_QA_UNDERWRITER_USERNAME/_PASSWORD` → fallback `PC_UNDERWRITER_*`

Tests only ever reference **roles** ("underwriter"), never concrete
credentials, so the same suite runs unchanged against any environment.

### Logging

All framework and test logging goes through the `logger` fixture, which fans
out to pluggable sinks:

- `console` / `console-debug` — stdout
- `file` — one log file per worker under `logs/`
- `report` — attaches the test's log to the Playwright HTML report
- custom — `registerSink('splunk', (ctx) => new MySplunkSink(...))`

Select globally with `LOG_SINKS=console,report` or per test/project with
`test.use({ logSinks: ['file'] })`. `logger.step(title, fn)` doubles as a
Playwright report step with timing.

## Running

```bash
cp .env.example .env   # fill in URLs + credentials
npm install
npx playwright install chromium

npm test                          # everything
npm run test:pc                   # one system
TEST_ENV=uat npm run test:pc      # another environment
```

## Extending

- **New GuideWire center**: subclass `GuideWireSystem`, register a fixture + project.
- **Salesforce MFA/SSO**: replace `Salesforce.login` with an API session
  (OAuth/SOAP + `frontdoor.jsp`); the storage-state machinery is agnostic to
  how cookies are minted.
- **Page objects**: hang them off the system classes so a test reaches
  everything through its system fixture.
