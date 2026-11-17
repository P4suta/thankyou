set positional-arguments

pnpm := "mise x -- pnpm"
# The id that cloudflare.config.ts gives the local D1 database, and the state directory that `cf dev` uses.
local_database := "00000000-0000-4000-8000-000000000001"
local_state := ".cloudflare/state"

# List the available recipes.
default:
    @just --list

# Install dependencies from the lockfile.
install:
    {{ pnpm }} install --frozen-lockfile

# Run the Worker with stand-ins for GitHub, the bot check, and the screening model, so the whole loop works without any account.
preview *args:
    mise x -- node tools/preview.ts "$@"

# Apply the D1 migrations to the local database that `just dev` serves.
migrate-local:
    {{ pnpm }} exec cf d1 migrations apply {{ local_database }} --local --persist-to {{ local_state }}

# Run the Worker locally against the real GitHub and Turnstile hosts; the secrets come from the environment or .dev.vars.
dev: migrate-local
    {{ pnpm }} run dev

# Run the browser tests against the preview server at desktop and narrow widths, passing extra arguments to Playwright.
e2e *args:
    {{ pnpm }} exec playwright test "$@"

# Install the browsers that `just e2e` drives.
e2e-install *args:
    {{ pnpm }} exec playwright install "$@" chromium firefox webkit

# Run the Vitest projects, passing extra arguments to Vitest.
test *args:
    {{ pnpm }} run test "$@"

# Mutate src/core and check that the core tests notice; the release gate reads the thresholds in stryker.config.mjs.
mutation:
    {{ pnpm }} exec stryker run

# Check TypeScript.
typecheck:
    {{ pnpm }} run typecheck

# Lint and verify formatting with Biome.
lint:
    {{ pnpm }} run lint

# Apply Biome formatting and safe lint fixes.
fix:
    {{ pnpm }} run fix

# Scan history, staged files, and modified tracked files for credentials.
secrets-check directory=".":
    mise x -- gitleaks git --redact --no-banner --no-color --ignore-gitleaks-allow --log-opts=--all -- "$1"
    mise x -- gitleaks git --redact --no-banner --no-color --ignore-gitleaks-allow --pre-commit --staged -- "$1"
    mise x -- gitleaks git --redact --no-banner --no-color --ignore-gitleaks-allow --pre-commit -- "$1"

# Check workflow syntax and workflow security.
workflow-check:
    mise x -- actionlint
    mise x -- zizmor --offline --pedantic .github/workflows

# Run the full local gate, including the browser checks of every screen: Biome also refuses an import from src/core to anything outside it and any import cycle.
check: secrets-check workflow-check lint typecheck test e2e

# The release gate: the fast gate, then the mutation campaign.
release-gate: check mutation
