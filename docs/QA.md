# SkillBridge QA & Test Workflow

This repository retains the existing Angular, Express/Mongoose, Python FastAPI/Scikit-learn and Gemini architecture. The QA setup uses the testing dependencies already declared in the repository.

## Automated quality gates

GitHub Actions runs these checks on pushes to main, master, feature branches, redesign branches and QA branches, and on pull requests targeting main or master:

1. Backend regression: the existing Node test suite, including auth, authorization, database-backed API flows, security helpers and regression cases.
2. Frontend production build: compiles the Angular 19 application in production mode.
3. Cross-platform checks: runs the existing PWA, responsive breakpoint, safe-area, touch-target and device-capability verification.
4. ML service tests: installs ml-service requirements and runs the Python tests against the committed trained models.
5. Browser E2E: starts Express with USE_MEMORY_DB=true, starts the Python ML service and Angular app, then runs Playwright against the real routes and seeded student login. It checks student feature routes, role protection, browser/network errors and horizontal overflow at 320–1920px.
6. Lighthouse: generates a JSON report for performance, accessibility, best practices and SEO.

The browser job uploads test-results and service logs as the skillbridge-qa-artifacts workflow artifact, including when a test fails.

## Run locally

Use separate terminals from the repository root.

### 1. Install dependencies

Root browser QA dependencies:

    npm ci

Backend:

    cd backend
    npm install

Note: the currently committed backend lockfile is missing transitive packages required by the backend package manifest, so use `npm install` until the lockfile is regenerated and committed.

Frontend:

    cd frontend
    npm ci

ML service (Python 3.12 recommended):

    cd ml-service
    python -m venv .venv
    # Activate the virtual environment, then:
    python -m pip install --upgrade pip
    pip install -r requirements.txt

### 2. Run unit, API and ML tests

Backend regression tests use an in-memory MongoDB. In PowerShell:

    $env:NODE_ENV = "test"
    $env:USE_MEMORY_DB = "true"
    $env:JWT_SECRET = "skillbridge_local_test_secret_key_change_before_production"
    $env:GEMINI_API_KEY = ""
    npm test --prefix backend

Cross-platform verification:

    npm run test:cross-platform

ML tests:

    cd ml-service
    python -m pytest -q tests

Angular production build:

    npm run build --prefix frontend -- --configuration production

### 3. Run browser E2E locally

Start the backend in a terminal with NODE_ENV=test, USE_MEMORY_DB=true, a test-only JWT_SECRET, GEMINI_API_KEY empty, and ML_SERVICE_URL pointing to the ML service. Start the ML service on port 8000 and Angular on port 4200.

Install the Playwright browser once:

    npx playwright install chromium

Then from the repository root:

    npm run test:browser

The script writes test-results/qa-report.json and failure screenshots under test-results/screenshots/.

## Safety rules

- Never point QA tests at production MongoDB or production API endpoints.
- Never put real API keys, JWT secrets, user passwords or database credentials in test files or workflow YAML.
- The browser E2E login uses the deterministic demo student created by the backend seed runner in the isolated in-memory test database.
- CI failures must be investigated and fixed at the source. Do not delete tests, weaken assertions, suppress exceptions or remove features to make CI green.
- A passing CI run confirms only the automated scenarios covered here; it is not proof that every possible user journey or production integration is defect-free.
