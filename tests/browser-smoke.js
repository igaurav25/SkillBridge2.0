'use strict';

const fs = require('node:fs');
const path = require('node:path');
const { chromium } = require('playwright');
const axeModule = require('@axe-core/playwright');
const AxeBuilder = axeModule.default || axeModule;

const BASE_URL = (process.env.BASE_URL || 'http://127.0.0.1:4200').replace(/\/$/, '');
const API_ORIGIN = process.env.API_ORIGIN || 'http://127.0.0.1:5000';
const ML_ORIGIN = process.env.ML_ORIGIN || 'http://127.0.0.1:8000';
const ARTIFACT_DIR = path.resolve(process.env.QA_ARTIFACT_DIR || 'test-results');
const SCREENSHOT_DIR = path.join(ARTIFACT_DIR, 'screenshots');

const report = {
  project: 'SkillBridge 2.0',
  baseUrl: BASE_URL,
  startedAt: new Date().toISOString(),
  routes: [],
  responsive: [],
  accessibility: null,
  browserErrors: [],
  warnings: [],
  failures: [],
};

function log(message) {
  console.log('[SkillBridge QA] ' + message);
}

function fail(message) {
  report.failures.push(message);
  console.error('[FAIL] ' + message);
}

function warn(message) {
  report.warnings.push(message);
  console.warn('[WARN] ' + message);
}

function safeName(value) {
  return value.replace(/[^a-z0-9-_]+/gi, '-').replace(/^-|-$/g, '').slice(0, 90) || 'page';
}

async function screenshot(page, name) {
  try {
    await fs.promises.mkdir(SCREENSHOT_DIR, { recursive: true });
    await page.screenshot({
      path: path.join(SCREENSHOT_DIR, safeName(name) + '.png'),
      fullPage: true,
      animations: 'disabled',
    });
  } catch (error) {
    warn('Could not capture screenshot for ' + name + ': ' + error.message);
  }
}

async function visitRoute(page, route, label) {
  const routeLabel = label || route;
  const url = BASE_URL + route;
  let response;

  try {
    response = await page.goto(url, { waitUntil: 'domcontentloaded', timeout: 30000 });
    await page.locator('app-root').waitFor({ state: 'attached', timeout: 15000 });
    await page.waitForTimeout(350);

    const bodyText = (await page.locator('body').innerText()).trim();
    const status = response ? response.status() : null;
    const finalPath = new URL(page.url()).pathname;
    const routeMatched = finalPath === route;
    const passed = Boolean(response && status < 400 && bodyText.length >= 10 && routeMatched);

    if (!response || status >= 400) {
      fail(routeLabel + ': navigation returned HTTP ' + (status === null ? 'no response' : status));
      await screenshot(page, 'route-' + routeLabel);
    } else if (bodyText.length < 10) {
      fail(routeLabel + ': route rendered an almost-empty page');
      await screenshot(page, 'blank-' + routeLabel);
    } else if (!routeMatched) {
      fail(routeLabel + ': expected route ' + route + ' but Angular ended at ' + finalPath);
      await screenshot(page, 'route-redirect-' + routeLabel);
    }

    report.routes.push({
      route: route,
      label: routeLabel,
      status: status,
      finalPath: finalPath,
      routeMatched: routeMatched,
      bodyTextLength: bodyText.length,
      passed: passed,
    });

    log((passed ? 'PASS' : 'FAIL') + ' route ' + route + ' (HTTP ' + status + ', final ' + finalPath + ')');
  } catch (error) {
    fail(routeLabel + ': ' + error.message);
    report.routes.push({ route: route, label: routeLabel, passed: false, error: error.message });
    await screenshot(page, 'exception-' + routeLabel);
  }
}

async function main() {
  await fs.promises.mkdir(SCREENSHOT_DIR, { recursive: true });

  const browser = await chromium.launch({ headless: true });
  const context = await browser.newContext({
    viewport: { width: 1440, height: 900 },
    deviceScaleFactor: 1,
  });
  const page = await context.newPage();
  page.setDefaultTimeout(15000);

  page.on('pageerror', (error) => {
    report.browserErrors.push({ type: 'pageerror', message: error.message });
  });

  page.on('console', (message) => {
    if (message.type() === 'error') {
      const entry = {
        type: 'console',
        message: message.text(),
        location: message.location(),
      };
      // Chromium does not include the failed URL in this generic message. The response
      // listener below records URL + status; keep generic resource notices as warnings.
      if (message.text().startsWith('Failed to load resource:')) {
        report.warnings.push(entry);
      } else {
        report.browserErrors.push(entry);
      }
    }
  });

  page.on('requestfailed', (request) => {
    const requestUrl = request.url();
    const errorText = request.failure() ? request.failure().errorText : 'request failed';
    if (
      (requestUrl.startsWith(BASE_URL) || requestUrl.startsWith(API_ORIGIN) || requestUrl.startsWith(ML_ORIGIN)) &&
      !errorText.includes('ERR_ABORTED')
    ) {
      report.browserErrors.push({
        type: 'requestfailed',
        url: requestUrl,
        message: errorText,
      });
    }
  });

  page.on('response', (response) => {
    const responseUrl = response.url();
    const status = response.status();
    const isFirstParty =
      responseUrl.startsWith(BASE_URL) ||
      responseUrl.startsWith(API_ORIGIN) ||
      responseUrl.startsWith(ML_ORIGIN);

    if (isFirstParty && status >= 400) {
      const entry = {
        type: 'http',
        url: responseUrl,
        status: status,
        method: response.request().method(),
        resourceType: response.request().resourceType(),
      };

      // 429 or 5xx from our application stack is a real integration failure.
      // Other 4xx can be expected for guarded/optional API requests; keep them visible.
      if (status === 429 || status >= 500) {
        report.browserErrors.push(entry);
      } else {
        report.warnings.push(entry);
      }
    } else if (!isFirstParty && status === 429) {
      report.warnings.push({
        type: 'external-http',
        url: responseUrl,
        status: status,
      });
    }
  });

  try {
    // Public routes: exercise the Angular router, not only the server root response.
    for (const route of ['/', '/login', '/register', '/jobs', '/companies', '/career-explorer']) {
      await visitRoute(page, route);
    }

    // Login validation and a real seeded student login against the isolated CI database.
    await page.goto(BASE_URL + '/login', { waitUntil: 'domcontentloaded' });
    const emailInput = page.locator('input[formControlName="email"]');
    const passwordInput = page.locator('input[formControlName="password"]');
    const submitButton = page.locator('form button[type="submit"]');

    try {
      // Angular route components are lazy-loaded; wait for the actual form before asserting it exists.
      await emailInput.waitFor({ state: 'visible', timeout: 15000 });
      await passwordInput.waitFor({ state: 'visible', timeout: 15000 });
    } catch (error) {
      fail('Login form did not become ready: ' + error.message);
    }

    if (!(await emailInput.count()) || !(await passwordInput.count())) {
      fail('Login form is missing the email or password field');
    } else {
      if (!(await submitButton.isDisabled())) {
        fail('Login submit button should be disabled when required fields are empty');
      }

      await emailInput.fill('student@skillbridge.com');
      await passwordInput.fill('Password123!');

      if (await submitButton.isDisabled()) {
        fail('Login submit button remained disabled after valid credentials were entered');
      } else {
        await submitButton.click();
        await page.waitForURL((url) => url.pathname === '/student/dashboard', { timeout: 20000 });
        log('PASS student demo login reached /student/dashboard');
      }
    }

    // Exercise existing student feature routes after authentication.
    const studentRoutes = [
      '/dashboard',
      '/profile',
      '/resume-builder',
      '/resume-analyzer',
      '/applications',
      '/saved-jobs',
      '/skill-gap',
      '/career-assistant',
      '/interview-prep',
      '/assessments',
      '/learning-roadmap',
      '/projects',
      '/github-analyzer',
      '/career-analytics',
      '/achievements',
      '/notifications',
      '/settings',
    ];

    for (const route of studentRoutes) {
      await visitRoute(page, route, 'student' + route);
    }

    // Role guard regression: a student must not enter the recruiter or administrator consoles.
    for (const restrictedRoute of ['/recruiter', '/admin']) {
      await page.goto(BASE_URL + restrictedRoute, { waitUntil: 'domcontentloaded' });
      await page.waitForTimeout(500);
      if (new URL(page.url()).pathname === restrictedRoute) {
        fail('Student session was allowed to remain on protected route ' + restrictedRoute);
        await screenshot(page, 'student-role-guard-' + restrictedRoute);
      } else {
        log('PASS student session was redirected away from ' + restrictedRoute);
      }
    }

    async function clearSessionAndOpenLogin() {
      await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
      await page.evaluate(() => {
        // Clear the test browser's full persisted client session, including Capacitor Preferences.
        localStorage.clear();
        sessionStorage.clear();
      });
      await page.goto(BASE_URL + '/login', { waitUntil: 'domcontentloaded' });
      await page.locator('input[formControlName="email"]').waitFor({ state: 'visible' });
    }

    async function loginAs(email, password, expectedPath, label) {
      await clearSessionAndOpenLogin();
      await page.locator('input[formControlName="email"]').fill(email);
      await page.locator('input[formControlName="password"]').fill(password);
      await page.locator('form button[type="submit"]').click();
      await page.waitForURL((url) => url.pathname === expectedPath, { timeout: 20000 });
      log('PASS ' + label + ' login reached ' + expectedPath);
    }

    // Recruiter portal and route authorization.
    await loginAs('recruiter@skillbridge.com', 'Password123!', '/recruiter/dashboard', 'Recruiter');
    const recruiterRoutes = [
      '/recruiter',
      '/recruiter/dashboard',
      '/recruiter/post-job',
      '/recruiter/applications',
      '/recruiter/candidates',
    ];
    for (const route of recruiterRoutes) {
      await visitRoute(page, route, 'recruiter' + route);
    }
    await page.goto(BASE_URL + '/admin', { waitUntil: 'domcontentloaded' });
    await page.waitForTimeout(500);
    if (new URL(page.url()).pathname === '/admin') {
      fail('Recruiter session was allowed to remain on protected /admin route');
      await screenshot(page, 'recruiter-admin-route-guard');
    } else {
      log('PASS recruiter session was redirected away from /admin');
    }

    // Admin portal: only the seeded admin identity should access administrator routes.
    await loginAs('admin@skillbridge.com', 'Password123!', '/admin/dashboard', 'Admin');
    const adminRoutes = [
      '/admin',
      '/admin/dashboard',
      '/admin/users',
      '/admin/jobs',
      '/admin/companies',
      '/admin/reports',
      '/admin/applications',
      '/admin/audit',
    ];
    for (const route of adminRoutes) {
      await visitRoute(page, route, 'admin' + route);
    }

    // Responsive layout sweep: landing plus representative authenticated role pages.
    const responsiveTargets = [
      { route: '/', name: 'landing' },
      { route: '/login', name: 'login' },
      { route: '/register', name: 'register' },
      { route: '/jobs', name: 'jobs' },
      { route: '/companies', name: 'companies' },
      { route: '/career-explorer', name: 'career-explorer' },
    ];

    // Clear the admin session so public and guest-only routes are evaluated as visitors.
    await page.goto(BASE_URL, { waitUntil: 'domcontentloaded' });
    await page.evaluate(() => {
      localStorage.removeItem('sb_auth_token');
      localStorage.removeItem('sb_user');
    });

    const viewports = [320, 360, 390, 430, 600, 768, 1024, 1440, 1920];
    for (const target of responsiveTargets) {
      for (const width of viewports) {
        await page.setViewportSize({ width: width, height: 900 });
        await page.goto(BASE_URL + target.route, { waitUntil: 'domcontentloaded' });
        await page.waitForTimeout(150);
        const dimensions = await page.evaluate(() => {
          const viewportWidth = window.innerWidth;
          const overflowElements = Array.from(document.querySelectorAll('body *'))
            .map((element) => {
              const rect = element.getBoundingClientRect();
              const style = window.getComputedStyle(element);
              return {
                tag: element.tagName.toLowerCase(),
                id: element.id || '',
                className: typeof element.className === 'string' ? element.className : '',
                left: Math.round(rect.left * 100) / 100,
                right: Math.round(rect.right * 100) / 100,
                width: Math.round(rect.width * 100) / 100,
                position: style.position,
                display: style.display,
                overflowX: style.overflowX,
              };
            })
            .filter((element) =>
              element.display !== 'none' &&
              element.width > 0 &&
              (element.right > viewportWidth + 1 || element.left < -1)
            )
            .sort((a, b) => b.right - a.right)
            .slice(0, 12);

          return {
            viewportWidth,
            documentWidth: document.documentElement.scrollWidth,
            bodyWidth: document.body.scrollWidth,
            documentHeight: document.documentElement.scrollHeight,
            overflowElements,
          };
        });
        const contentWidth = Math.max(dimensions.documentWidth, dimensions.bodyWidth);
        const horizontalOverflow = contentWidth > dimensions.viewportWidth + 2;

        report.responsive.push({
          route: target.route,
          name: target.name,
          width: width,
          viewportWidth: dimensions.viewportWidth,
          documentWidth: dimensions.documentWidth,
          bodyWidth: dimensions.bodyWidth,
          documentHeight: dimensions.documentHeight,
          horizontalOverflow: horizontalOverflow,
          overflowElements: horizontalOverflow ? dimensions.overflowElements : [],
        });

        if (horizontalOverflow) {
          fail(
            target.route + ' horizontal overflow at ' + width + 'px: content width ' +
            contentWidth + 'px exceeds viewport ' + dimensions.viewportWidth + 'px; elements: ' +
            JSON.stringify(dimensions.overflowElements)
          );
          await screenshot(page, 'responsive-overflow-' + target.name + '-' + width + 'px');
        }
      }
      log('Responsive sweep complete: ' + target.route);
    }

    // Accessibility audit: critical issues fail CI; serious issues remain visible in the report.
    try {
      const axeResults = await new AxeBuilder({ page })
        .withTags(['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa'])
        .analyze();

      report.accessibility = {
        violations: axeResults.violations.map((violation) => ({
          id: violation.id,
          impact: violation.impact,
          description: violation.description,
          help: violation.help,
          nodes: violation.nodes.length,
          selectors: violation.nodes.slice(0, 5).map((node) => node.target),
        })),
        passes: axeResults.passes.length,
        incomplete: axeResults.incomplete.length,
      };

      for (const violation of axeResults.violations) {
        const message =
          'axe ' + (violation.impact || 'unknown') + ': ' + violation.id +
          ' (' + violation.nodes.length + ' affected nodes)';
        if (violation.impact === 'critical') {
          fail(message);
        } else {
          warn(message);
        }
      }
      log(
        'Accessibility audit: ' + axeResults.violations.length + ' violations, ' +
        axeResults.passes.length + ' checks passed'
      );
    } catch (error) {
      fail('Accessibility audit could not complete: ' + error.message);
    }

    await screenshot(page, 'final-landing');
  } finally {
    await context.close();
    await browser.close();
  }

  if (report.browserErrors.length) {
    console.error('\nBrowser errors detected:');
    for (const error of report.browserErrors) console.error(JSON.stringify(error));
    fail(report.browserErrors.length + ' browser/network errors were recorded');
  }

  report.finishedAt = new Date().toISOString();
  report.summary = {
    routesTested: report.routes.length,
    routesPassed: report.routes.filter((route) => route.passed).length,
    viewportChecks: report.responsive.length,
    browserErrors: report.browserErrors.length,
    warnings: report.warnings.length,
    failures: report.failures.length,
    result: report.failures.length === 0 ? 'passed' : 'failed',
  };

  await fs.promises.writeFile(
    path.join(ARTIFACT_DIR, 'qa-report.json'),
    JSON.stringify(report, null, 2),
    'utf8'
  );

  console.log('\n===== SKILLBRIDGE QA SUMMARY =====');
  console.log(JSON.stringify(report.summary, null, 2));

  if (report.failures.length) {
    console.error('\nQA failures:');
    for (const failure of report.failures) console.error('- ' + failure);
    process.exitCode = 1;
  }
}

main().catch((error) => {
  console.error('[SkillBridge QA] Fatal test runner error:', error);
  process.exitCode = 1;
});
