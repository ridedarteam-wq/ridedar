import { expect, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * Browser tests against the real system: React app + Express API + SQLite + WebSocket.
 * Scenario letters follow the project brief (A commuter, B driver, C administrator, D security,
 * E responsiveness, F map & connectivity).
 */

/** Approximate point for Pinamasagan, San Fernando: on the route, ahead of J-014. */
const PINAMASAGAN = { latitude: 13.5795, longitude: 123.1605, accuracy: 20 };
const ADMIN_SECTIONS = ['Dashboard', 'Jeepneys', 'Active Trips', 'Routes', 'Drivers', 'Trip History', 'Violations', 'Reports', 'Notifications', 'Settings'];

async function resetDatabase(request: APIRequestContext) {
  const res = await request.post('/api/dev/reset', { headers: { 'x-ridedar-client': 'web' } });
  expect(res.ok()).toBe(true);
}

function watchErrors(page: Page, errors: string[]) {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    if (m.type() === 'error') errors.push(`console: ${m.text()}`);
  });
}

async function login(page: Page, path: string, id: string, password: string) {
  await page.goto(path);
  await page.getByLabel(/Driver ID|Username|Email address/).fill(id);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

async function noHorizontalOverflow(page: Page) {
  const overflow = await page.evaluate(() => document.documentElement.scrollWidth - window.innerWidth);
  expect(overflow, `horizontal overflow on ${page.url()}`).toBeLessThanOrEqual(0);
}

test.beforeEach(async ({ request }) => resetDatabase(request));

test('A + B: commuter registers, sends and cancels “I’m Waiting”; only J-014’s driver is notified; trip end reaches the admin', async ({ browser }) => {
  const errors: string[] = [];
  const context = await browser.newContext({ geolocation: PINAMASAGAN, permissions: ['geolocation'], viewport: { width: 390, height: 844 } });
  const commuter = await context.newPage();
  watchErrors(commuter, errors);

  // Public landing → Get Started → Register (with validation) → logged in.
  await commuter.goto('/');
  await expect(commuter.getByRole('heading', { name: 'RideDar', level: 1 })).toBeVisible();
  await commuter.getByRole('link', { name: /Get Started/ }).first().click();
  await expect(commuter).toHaveURL(/\/register$/);
  await commuter.getByLabel('Full name').fill('Test Commuter');
  await commuter.getByLabel('Email address').fill(`e2e${Date.now()}@test.ph`);
  await commuter.getByLabel('Password', { exact: true }).fill('weak');
  await commuter.getByLabel('Confirm password').fill('weak');
  await commuter.getByRole('button', { name: 'Create Account' }).click();
  await expect(commuter.getByText('Use at least 8 characters.')).toBeVisible();
  await commuter.getByLabel('Password', { exact: true }).fill('secret123');
  await commuter.getByLabel('Confirm password').fill('secret123');
  await commuter.getByRole('checkbox').check();
  await commuter.getByRole('button', { name: 'Create Account' }).click();
  await expect(commuter).toHaveURL(/\/app\/home$/);
  await noHorizontalOverflow(commuter);

  // Log out and log back in (account persisted on the server).
  const email = await commuter.evaluate(async () => (await (await fetch('/api/commuter/auth/status')).json()).value.user.login as string);
  await commuter.goto('/app/profile');
  await commuter.getByRole('button', { name: 'Log out' }).click();
  await commuter.getByRole('dialog').getByRole('button', { name: 'Log out' }).click();
  await expect(commuter).toHaveURL(/\/$/);
  await login(commuter, '/login', email, 'secret123');
  await expect(commuter).toHaveURL(/\/app\/home$/);

  // San Fernando → Outbound → only outbound jeepneys.
  await commuter.getByRole('link', { name: /Select Route/ }).click();
  await commuter.getByRole('link', { name: /San Fernando ↔ Naga City/ }).click();
  await commuter.getByTestId('direction-outbound').click();
  await expect(commuter).toHaveURL(/routes\/san-fernando\/outbound$/);
  const outList = commuter.getByTestId('active-jeepney-list');
  await expect(outList.getByTestId('jeepney-card-J-014')).toBeVisible();
  await expect(outList.getByTestId('jeepney-card-J-016')).toHaveCount(0); // J-016 is inbound
  await expect(outList.getByTestId('jeepney-card-J-014')).toContainText('Simulated GPS');
  // Driver identification for commuters: name + plate (public details only).
  await expect(outList.getByTestId('jeepney-card-J-014')).toContainText('DEMO-014');
  await expect(outList.getByTestId('jeepney-card-J-014')).toContainText('Joelan Simp Dalangin');

  // Select J-014 → Track Trip → Allow location → Confirm.
  await outList.getByTestId('jeepney-card-J-014').getByRole('link', { name: 'Track Trip' }).click();
  await expect(commuter.getByRole('heading', { name: 'Jeepney J-014' })).toBeVisible();
  const info = commuter.getByTestId('jeepney-information');
  await expect(info).toContainText('DEMO-014');
  await expect(info).toContainText('Joelan Simp Dalangin');
  await expect(info).toContainText('San Fernando Transport Cooperative');
  await expect(info).not.toContainText('DEMO-LIC');
  await commuter.getByRole('link', { name: /I’m Waiting/ }).click();
  await commuter.getByRole('button', { name: /Allow location & continue/ }).click();
  await expect(commuter.getByText('Near Pinamasagan, San Fernando')).toBeVisible();
  await expect(commuter.getByText('±20 m')).toBeVisible();
  await commuter.getByRole('button', { name: /Confirm — I’m Waiting for J-014/ }).click();
  await expect(commuter).toHaveURL(/\/app\/tracking\//);
  await expect(commuter.getByTestId('waiting-active')).toContainText('Visible only to the driver of J-014');

  // Duplicate prevention.
  const trackingUrl = commuter.url();
  await commuter.goto(trackingUrl.replace('/tracking/', '/track/') + '/wait');
  await expect(commuter.getByText('You already have an active waiting signal for this jeepney')).toBeVisible();
  await commuter.goto(trackingUrl);

  // B: J-014's driver (separate staff session in the same browser) receives it.
  const driver = await context.newPage();
  watchErrors(driver, errors);
  await login(driver, '/driver/login', 'DRV-014', 'driver123');
  await expect(driver).toHaveURL(/\/driver\/dashboard$/);
  const alert = driver.getByTestId('driver-waiting-alert');
  await expect(alert).toContainText('Commuter Waiting Nearby');
  await expect(alert).toContainText('A commuter has sent a waiting signal along your route. Area: Near Pinamasagan, San Fernando');
  await driver.getByTestId('driver-alert-view-map').click();
  await expect(driver).toHaveURL(/\/driver\/trip\?focus=/);
  await expect(driver.getByTestId('driver-waiting-count')).toHaveText('2'); // + the sample signal
  await expect(driver.getByTestId('driver-waiting-list')).toContainText('Near Pinamasagan, San Fernando');
  await expect(driver.getByText('Your jeepney J-014').first()).toBeVisible();

  // Another driver (on their own phone) never receives this commuter's signal.
  const otherContext = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const otherDriver = await otherContext.newPage();
  await login(otherDriver, '/driver/login', 'DRV-016', 'driver123');
  await expect(otherDriver.getByTestId('driver-waiting-alert')).toHaveCount(0);
  await otherDriver.goto('/driver/trip');
  await expect(otherDriver.getByTestId('driver-waiting-count')).toHaveText('0');

  // A: commuter cancels → the driver's map updates live (WebSocket push).
  await commuter.getByRole('button', { name: /Cancel waiting signal/ }).click();
  await commuter.getByRole('dialog').getByRole('button', { name: 'Cancel signal' }).click();
  await expect(commuter.getByText('Waiting signal cancelled', { exact: true })).toBeVisible();
  await expect(driver.getByTestId('driver-waiting-count')).toHaveText('1');

  // Driver ends the trip → history + totals update.
  await driver.goto('/driver/dashboard');
  const legsBefore = Number(await driver.getByTestId('today-legs').textContent());
  await driver.goto('/driver/trip');
  await driver.getByTestId('open-end-trip').click();
  await driver.getByTestId('confirm-end-trip').click();
  await expect(driver).toHaveURL(/\/driver\/summary$/);
  await driver.goto('/driver/dashboard');
  await expect(driver.getByTestId('today-legs')).toHaveText(String(legsBefore + 1));
  await driver.goto('/driver/history');
  await expect(driver.getByTestId('driver-history-list')).toContainText('Naga City → San Fernando');

  // Administrator sees the completed trip and LCC arrival information.
  const admin = await context.newPage();
  watchErrors(admin, errors);
  await admin.setViewportSize({ width: 1366, height: 900 });
  await login(admin, '/admin/login', 'admin', 'admin123');
  await expect(admin.getByTestId('lcc-arrivals')).toContainText('J-022');
  await expect(admin.getByTestId('lcc-arrivals')).toContainText(/Arrived 1[234] min ago/);
  await expect(admin.getByTestId('lcc-arrivals')).toContainText('Next departure not confirmed');
  await admin.getByRole('link', { name: 'Trip History' }).click();
  await expect(admin.getByTestId('admin-trip-history').locator('tr').first()).toContainText('J-014');
  await admin.getByRole('link', { name: /^Notifications/ }).click();
  await expect(admin.getByText('J-014 completed outbound trip')).toBeVisible();

  // Inbound: J-016 ends → actual LCC arrival recorded, return trip "Not confirmed".
  await otherDriver.getByTestId('open-end-trip').click();
  await otherDriver.getByTestId('confirm-end-trip').click();
  await admin.getByRole('link', { name: 'Dashboard' }).click();
  const firstArrival = admin.getByTestId('lcc-arrivals').locator('tr').first();
  await expect(firstArrival).toContainText('J-016');
  await expect(firstArrival).toContainText('Arrived 0 min ago');
  await expect(firstArrival).toContainText('Next departure not confirmed');

  expect(errors, errors.join('\n')).toEqual([]);
  await otherContext.close();
  await context.close();
});

test('C: admin registers a jeepney, creates a driver who must change the temporary password, monitors the trip and reports it', async ({ browser }) => {
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const admin = await context.newPage();
  watchErrors(admin, errors);
  await login(admin, '/admin/login', 'admin', 'admin123');

  // Register jeepney J-031 on the Pamplona route.
  await admin.getByRole('link', { name: 'Jeepneys' }).click();
  await admin.getByRole('button', { name: 'Register jeepney' }).click();
  const vDialog = admin.getByRole('dialog');
  await vDialog.getByLabel('Unit number').fill('J-031');
  await vDialog.getByLabel('Plate number').fill('TST-031');
  await vDialog.getByLabel('Route', { exact: true }).selectOption({ label: 'Pamplona ↔ Naga City' });
  await vDialog.getByLabel('Not yet recorded').check();
  await vDialog.getByRole('button', { name: 'Register jeepney' }).click();
  await expect(admin.getByRole('cell', { name: 'J-031' })).toBeVisible();

  // Create driver DRV-031 assigned to J-031.
  await admin.getByRole('link', { name: 'Drivers' }).click();
  await admin.getByRole('button', { name: 'Create driver account' }).click();
  const dDialog = admin.getByRole('dialog');
  await dDialog.getByLabel('Driver ID').fill('DRV-031');
  await dDialog.getByLabel('Full name').fill('Evaluation Driver');
  await dDialog.getByLabel('Assigned jeepney').selectOption('J-031');
  await dDialog.getByLabel('Temporary password').fill('Temp1234');
  await dDialog.getByRole('button', { name: 'Create account' }).click();
  await expect(admin.getByRole('dialog', { name: 'Driver account created' })).toContainText('DRV-031');
  await admin.getByRole('button', { name: 'Done' }).click();
  await expect(admin.getByText('Temporary password not yet changed')).toBeVisible();

  // The new driver signs in, must change the password, then starts a trip.
  const driver = await context.newPage();
  watchErrors(driver, errors);
  await driver.setViewportSize({ width: 390, height: 844 });
  await login(driver, '/driver/login', 'DRV-031', 'Temp1234');
  await expect(driver.getByRole('heading', { name: 'Set your password' })).toBeVisible();
  await driver.getByLabel('Current password').fill('Temp1234');
  await driver.getByLabel('New password', { exact: true }).fill('Driver2026');
  await driver.getByLabel('Confirm new password').fill('Driver2026');
  await driver.getByRole('button', { name: 'Save and continue' }).click();
  await expect(driver.getByRole('heading', { name: 'Evaluation Driver' })).toBeVisible();
  await driver.getByRole('link', { name: /Start Trip/ }).click();
  await expect(driver.getByTestId('open-start-confirm')).toBeDisabled(); // direction required
  await driver.getByTestId('driver-direction-outbound').click();
  await driver.getByTestId('open-start-confirm').click();
  await driver.getByTestId('confirm-start-trip').click();
  await expect(driver).toHaveURL(/\/driver\/trip$/);
  await expect(driver.getByText('In Transit').first()).toBeVisible();

  // Admin monitors it live on Active Trips.
  await admin.getByRole('link', { name: 'Active Trips' }).click();
  await expect(admin.getByTestId('admin-active-trips')).toContainText('J-031');
  await expect(admin.getByTestId('admin-active-trips')).toContainText('Evaluation Driver');

  // Driver ends it → admin trip history + reports.
  await driver.getByTestId('open-end-trip').click();
  await driver.getByTestId('confirm-end-trip').click();
  await expect(driver).toHaveURL(/\/driver\/summary$/);
  await expect(admin.getByTestId('admin-active-trips')).not.toContainText('J-031');
  await admin.getByRole('link', { name: 'Trip History' }).click();
  await expect(admin.getByTestId('admin-trip-history').locator('tr').first()).toContainText('J-031');
  await admin.getByRole('link', { name: 'Reports' }).click();
  await expect(admin.getByRole('heading', { name: /^Trips \(\d+\)$/ })).toBeVisible();
  await admin.getByLabel('Jeepney').selectOption('J-031');
  await expect(admin.getByText('Trips (1)')).toBeVisible();
  const download = admin.waitForEvent('download');
  await admin.getByRole('button', { name: 'Export CSV' }).click();
  expect((await download).suggestedFilename()).toMatch(/^ridedar-trips_.*\.csv$/);

  // Accountability: the audit log recorded the administrator's actions.
  await admin.getByRole('link', { name: 'Settings' }).click();
  const audit = admin.getByTestId('audit-log');
  await expect(audit).toContainText('driver.create');
  await expect(audit).toContainText('vehicle.create');
  await expect(audit).toContainText('driver.password_changed');

  expect(errors, errors.join('\n')).toEqual([]);
  await context.close();
});

test('D: a commuter cannot reach driver or administrator pages or APIs; the public site has no staff role picker', async ({ browser }) => {
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  await page.goto('/');
  await expect(page.getByRole('link', { name: /driver|administrator|staff/i })).toHaveCount(0);
  await expect(page.getByText(/demo mode/i)).toHaveCount(0);
  await expect(page.getByRole('link', { name: 'Log In' }).first()).toBeVisible();

  await login(page, '/login', 'commuter@ridedar.demo', 'commuter123');
  for (const path of ['/admin', '/admin/drivers', '/admin/settings']) {
    await page.goto(path);
    await expect(page).toHaveURL(/\/admin\/login$/);
  }
  await page.goto('/driver/trip');
  await expect(page).toHaveURL(/\/driver\/login$/);

  // The server itself refuses, regardless of what the browser shows.
  const headers = { 'x-ridedar-client': 'web' };
  expect((await page.request.get('/api/admin/state')).status()).toBe(401);
  expect((await page.request.post('/api/admin/drivers', { headers, data: { id: 'DRV-099' } })).status()).toBe(401);
  expect((await page.request.post('/api/driver/trips', { headers, data: { direction: 'outbound' } })).status()).toBe(401);
  // Tampering with browser storage grants nothing.
  await page.evaluate(() => {
    localStorage.setItem('role', 'admin');
    sessionStorage.setItem('ridedar.session', JSON.stringify({ role: 'admin', userId: 'U-ADMIN' }));
  });
  await page.goto('/admin');
  await expect(page).toHaveURL(/\/admin\/login$/);
  await context.close();
});

test('E: responsive layouts — phones fill the screen, desktop shows the phone preview, admin works at desktop and tablet widths', async ({ browser }) => {
  test.setTimeout(240_000);
  const errors: string[] = [];
  const context = await browser.newContext();
  const page = await context.newPage();
  watchErrors(page, errors);
  await login(page, '/login', 'commuter@ridedar.demo', 'commuter123');

  for (const vp of [{ width: 360, height: 740 }, { width: 390, height: 844 }, { width: 412, height: 915 }]) {
    await page.setViewportSize(vp);
    for (const path of ['/app/home', '/app/routes', '/app/routes/pasacao', '/app/routes/pasacao/inbound', '/app/sharing', '/app/notifications', '/app/profile']) {
      await page.goto(path);
      await expect(page.locator('h1').first()).toBeVisible();
      await noHorizontalOverflow(page);
    }
    // Real phone: the app fills the viewport (no decorative frame).
    const width = await page.locator('main').first().evaluate((el) => el.getBoundingClientRect().width);
    expect(width).toBeGreaterThan(vp.width - 2);
  }

  // Desktop: the same screen inside a centred ~400px phone frame.
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/app/home');
  const frameWidth = await page.locator('main').first().evaluate((el) => el.getBoundingClientRect().width);
  expect(frameWidth).toBeLessThan(420);
  await expect(page.getByRole('navigation', { name: 'Main navigation' })).toBeInViewport();

  const driver = await context.newPage();
  watchErrors(driver, errors);
  await driver.setViewportSize({ width: 360, height: 740 });
  await login(driver, '/driver/login', 'DRV-021', 'driver123');
  for (const path of ['/driver/dashboard', '/driver/trip', '/driver/history', '/driver/summary', '/driver/notifications', '/driver/trip/start', '/driver/profile']) {
    await driver.goto(path);
    await expect(driver.locator('h1').first()).toBeVisible();
    await noHorizontalOverflow(driver);
  }

  const admin = await context.newPage();
  watchErrors(admin, errors);
  await login(admin, '/admin/login', 'admin', 'admin123');
  await expect(admin.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
  for (const vp of [{ width: 1440, height: 900 }, { width: 1024, height: 768 }]) {
    await admin.setViewportSize(vp);
    const nav = admin.getByRole('navigation', { name: 'Administrator' });
    await expect(nav).toBeVisible(); // the sidebar is permanent from 1024 px
    for (const label of ADMIN_SECTIONS) {
      if (vp.width >= 1024) await nav.getByRole('link', { name: new RegExp(`^${label}`) }).click();
      else {
        await admin.getByRole('button', { name: 'Open navigation' }).click();
        await admin.getByRole('dialog', { name: 'Navigation' }).getByRole('link', { name: new RegExp(`^${label}`) }).click();
      }
      await expect(admin.getByRole('heading', { level: 1, name: label })).toBeVisible();
      await expect(admin.getByText('Something went wrong')).toHaveCount(0);
      await noHorizontalOverflow(admin);
    }
  }
  // Tablet portrait: drawer navigation.
  await admin.setViewportSize({ width: 768, height: 1024 });
  await admin.getByRole('button', { name: 'Open navigation' }).click();
  await admin.getByRole('dialog', { name: 'Navigation' }).getByRole('link', { name: /^Violations/ }).click();
  await expect(admin.getByRole('heading', { level: 1, name: 'Violations' })).toBeVisible();
  await noHorizontalOverflow(admin);

  expect(errors, errors.join('\n')).toEqual([]);
  await context.close();
});

test('F: denied location, stale GPS, empty route, missing Mapbox token, unknown route, lost connection, and Trusted Contact link', async ({ browser }) => {
  const errors: string[] = [];
  // No geolocation permission granted.
  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await context.newPage();
  watchErrors(page, errors);
  await login(page, '/login', 'commuter@ridedar.demo', 'commuter123');

  // Missing Mapbox token: a helpful panel, never a blank map.
  await page.goto('/app/routes/san-fernando/outbound');
  await expect(page.getByText('Mapbox token not configured').first()).toBeVisible();

  // Denied permission → guidance, no confirm button.
  await page.getByTestId('jeepney-card-J-014').getByRole('link', { name: 'Track Trip' }).click();
  await page.getByRole('link', { name: /I’m Waiting/ }).click();
  await page.getByRole('button', { name: /Allow location & continue/ }).click();
  await expect(page.getByText(/Location permission was denied/)).toBeVisible();
  await expect(page.getByRole('button', { name: /Confirm — I’m Waiting/ })).toHaveCount(0);

  // Stale GPS is labelled; never shown as live.
  await page.goto('/app/routes/minalabac/inbound');
  await expect(page.getByTestId('jeepney-card-J-023')).toContainText('GPS Unavailable');
  await expect(page.getByTestId('jeepney-card-J-023')).toContainText('Last known position');

  // Empty state and unknown route.
  await page.goto('/app/routes/pamplona/outbound');
  await expect(page.getByText('No active jeepneys right now')).toBeVisible();
  await page.goto('/app/routes/does-not-exist/outbound');
  await expect(page).toHaveURL(/\/app\/routes$/);

  // Lost connection → visible status, recovers when back online.
  await page.goto('/app/home');
  await expect(page.getByRole('heading', { name: /Hi, Juan/ })).toBeVisible();
  await context.setOffline(true);
  await expect(page.getByTestId('connection-banner')).toBeVisible();
  await context.setOffline(false);
  await expect(page.getByTestId('connection-banner')).toHaveCount(0, { timeout: 20_000 });

  // Trusted Contact: works without an account, shows only chosen fields, stops when revoked.
  await page.goto('/app/routes/san-fernando/inbound');
  await page.getByTestId('jeepney-card-J-016').getByRole('link', { name: 'Track Trip' }).click();
  await page.getByRole('link', { name: /Trip Companion/ }).click();
  await page.getByLabel('Contact label (optional)').fill('Mama');
  await page.getByRole('button', { name: /Generate private link/ }).click();
  const link = await page.getByLabel('Private sharing link').inputValue();
  expect(link).toMatch(/\/share\/[0-9a-f]{32}$/);
  const contactContext = await browser.newContext({ viewport: { width: 390, height: 844 } }); // a different "device"
  const contact = await contactContext.newPage();
  watchErrors(contact, errors);
  await contact.goto(link);
  await expect(contact.getByText('Shared jeepney trip')).toBeVisible();
  await expect(contact.getByText('J-016').first()).toBeVisible();
  // Shared trip details identify the jeepney and driver for safety, never private records.
  await expect(contact.getByText('Ramon Villanueva')).toBeVisible();
  await expect(contact.getByText('DEMO-016')).toBeVisible();
  await expect(contact.getByText(/DEMO-LIC|License/)).toHaveCount(0);
  await page.getByRole('button', { name: /Stop sharing/ }).click();
  await expect(contact.getByText('The commuter has stopped sharing.')).toBeVisible();

  // Filter out the expected failures caused by deliberately going offline and revoking the link.
  const unexpected = errors.filter((e) => !/ERR_INTERNET_DISCONNECTED|WebSocket|status of 410/.test(e));
  expect(unexpected, unexpected.join('\n')).toEqual([]);
  await contactContext.close();
  await context.close();
});
