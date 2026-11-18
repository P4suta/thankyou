set positional-arguments

pnpm := "mise x -- pnpm"

# List the available recipes.
default:
    @just --list

# Install dependencies from the lockfile.
install:
    {{ pnpm }} install --frozen-lockfile

# Run the Worker with stand-ins for GitHub, the bot check, the screening model, and the translating model, and fill it with sample projects and notes; `--no-seed` starts it empty, and `--translating` turns on the translation that ships off.
preview *args:
    mise x -- node tools/preview.ts "$@"

# Put the sample makers, projects, and notes into the running preview again, which brings back any sample row someone deleted.
seed:
    mise x -- node tools/seed.ts

# Run the browser tests in three engines and an installed Chrome, against a preview as the service ships and a second one with translation on, passing extra arguments to Playwright.
e2e *args:
    {{ pnpm }} exec playwright test "$@"

# Install the browsers that `just e2e` drives; Playwright leaves a Chrome that the machine already has as it is.
e2e-install *args:
    {{ pnpm }} exec playwright install "$@" chromium firefox webkit chrome

# Run the Vitest projects, passing extra arguments to Vitest.
test *args:
    {{ pnpm }} run test "$@"

# Mutate the core, the adapters, and the markup's branches, and check that their tests notice; the release gate reads the thresholds in the three Stryker configurations.
mutation:
    {{ pnpm }} exec stryker run
    {{ pnpm }} exec stryker run stryker.worker.config.mjs
    {{ pnpm }} exec stryker run stryker.views.config.mjs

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

# Build the Worker as a deploy would and check the result, without an upload, an account, or a live fact.
build:
    {{ pnpm }} exec cf deploy --dry-run --mode e2e

# Run the full local gate, including the build and the browser checks of every screen: Biome also refuses an import from src/core to anything outside it and any import cycle.
check: secrets-check workflow-check lint typecheck test build e2e

# Audit ten pages of a seeded preview with Lighthouse, and fail on any finding the project hasn't accepted in tools/lighthouse-verdict.ts.
lighthouse:
    mise x -- node tools/lighthouse.ts

# The release gate: the fast gate, then the mutation campaign and the Lighthouse audit.
release-gate: check mutation lighthouse

# Rehearse the live deploy: one production build that uploads nothing and asks Cloudflare nothing; it refuses while tools/live.ts lacks a fact.
deploy-rehearsal:
    mise x -- node tools/deploy.ts --dry-run

# Deploy the live service after the release gate: the database gets its migrations, then the Worker goes out; docs/deploying.md lists what a person does first.
deploy *args: release-gate
    mise x -- node tools/deploy.ts "$@"

# Read the public pages of a running service and say what is wrong with them, as in `just smoke https://thanks.example`.
smoke origin:
    mise x -- node tools/smoke.ts "$1"
