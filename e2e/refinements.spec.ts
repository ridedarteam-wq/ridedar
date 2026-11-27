import { expect, request as pwRequest, test, type APIRequestContext, type Page } from '@playwright/test';

/**
 * HCI final refinements, end to end in Chrome against the real server (tests A–H of the brief):
 * A red-border login errors · B live password match · C persistent "I'm Waiting" bar ·
 * D incoming-to-LCC monitoring · E jeepney registration with operator · F driver profile links ·
 * G substitute driver · H keyboard access and focus stability.
 */

const PINAMASAGAN = { latitude: 13.5795, longitude: 123.1605, accuracy: 20 };
const RED = 'rgb(220, 38, 38)';
const GREEN = 'rgb(22, 163, 74)';

async function resetDatabase(request: APIRequestContext) {
  const res = await request.post('/api/dev/reset', { headers: { 'x-ridedar-client': 'web' } });
  expect(res.ok()).toBe(true);
}

function watchErrors(page: Page, errors: string[]) {
  page.on('pageerror', (e) => errors.push(`pageerror: ${e.message}`));
  page.on('console', (m) => {
    // A refused login legitimately logs the browser's own "401" resource error.
    if (m.type() === 'error' && !/status of 40[19]/.test(m.text())) errors.push(`console: ${m.text()}`);
  });
}

async function login(page: Page, path: string, id: string, password: string) {
  await page.goto(path);
  await page.getByLabel(/Driver ID|Username|Email address/).fill(id);
  await page.getByLabel('Password', { exact: true }).fill(password);
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page).not.toHaveURL(/\/login$/);
}

const borderColor = (page: Page, label: string) => page.getByLabel(label, { exact: true }).evaluate((el) => getComputedStyle(el).borderTopColor);

test.beforeEach(async ({ request }) => resetDatabase(request));

test('A: incorrect credentials turn both inputs red with one accessible message, without moving focus', async ({ page }) => {
  for (const [path, idLabel, id] of [
    ['/login', 'Email address', 'commuter@ridedar.demo'],
    ['/driver/login', 'Driver ID', 'DRV-014'],
    ['/admin/login', 'Username', 'admin'],
  ] as const) {
    await page.goto(path);
    await page.getByLabel(idLabel).fill(id);
    const pw = page.getByLabel('Password', { exact: true });
    await pw.fill('WrongPass99');
    await pw.press('Enter'); // submit from the keyboard
    await expect(page.getByRole('alert')).toBeVisible();
    await expect(page.getByTestId('credentials-error')).toContainText('or password is incorrect');
    for (const l of [idLabel, 'Password']) {
      await expect(page.getByLabel(l, { exact: true })).toHaveAttribute('aria-invalid', 'true');
      await expect.poll(() => borderColor(page, l)).toBe(RED); // after the CSS transition
    }
    // Both inputs reference the shared explanation; focus stayed in the password field.
    const describedBy = await page.getByLabel(idLabel).getAttribute('aria-describedby');
    expect(describedBy).toBeTruthy();
    await expect(pw).toBeFocused();
    await expect(pw).toHaveValue(''); // the wrong password is cleared, the login is kept
    await expect(page.getByLabel(idLabel)).toHaveValue(id);
    // Editing clears the error state.
    await pw.type('x');
    await expect(pw).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByLabel(idLabel)).toHaveAttribute('aria-invalid', 'false');
    await expect(page.getByTestId('credentials-error')).toHaveCount(0);
  }
  // Retry with the right password works.
  await page.getByLabel('Password', { exact: true }).fill('admin123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
});

test('B: password match feedback updates while typing in either field and never steals focus', async ({ page }) => {
  await page.goto('/register');
  const pw = page.getByLabel('Password', { exact: true });
  const confirm = page.getByLabel('Confirm password');
  await pw.fill('secret123');
  // Empty confirmation: neutral, no message.
  await expect(confirm).toHaveAttribute('aria-invalid', 'false');
  await expect(page.getByText('Passwords do not match.')).toHaveCount(0);
  await expect(page.getByText('Passwords match.')).toHaveCount(0);

  await confirm.pressSequentially('secret12');
  await expect(page.getByText('Passwords do not match.')).toBeVisible();
  await expect(confirm).toHaveAttribute('aria-invalid', 'true');
  await expect.poll(() => borderColor(page, 'Confirm password')).toBe(RED); // after the CSS transition
  await expect(confirm).toBeFocused();

  await confirm.pressSequentially('3');
  await expect(page.getByText('Passwords match.')).toBeVisible();
  await expect(confirm).toHaveAttribute('aria-invalid', 'false');
  await expect.poll(() => borderColor(page, 'Confirm password')).toBe(GREEN); // after the CSS transition
  await expect(confirm).toBeFocused();
  await expect(confirm).toHaveValue('secret123');

  // Changing the ORIGINAL password re-validates immediately.
  await pw.click();
  await pw.press('End');
  await pw.pressSequentially('4');
  await expect(page.getByText('Passwords do not match.')).toBeVisible();
  await expect(pw).toBeFocused();
  await expect(pw).toHaveValue('secret1234');

  // Submit is blocked while they differ; succeeds once they match.
  await page.getByLabel('Full name').fill('Live Match Tester');
  await page.getByLabel('Email address').fill(`match${Date.now()}@test.ph`);
  await page.getByRole('checkbox').check();
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page).toHaveURL(/\/register$/);
  await confirm.fill('secret1234');
  await expect(page.getByText('Passwords match.')).toBeVisible();
  await page.getByRole('button', { name: 'Create Account' }).click();
  await expect(page).toHaveURL(/\/app\/home$/);
});

test('C: the waiting request stays visible across pages and reloads, reopens, is replaced only on confirmation, and cancels', async ({ browser, baseURL }) => {
  const errors: string[] = [];
  // Shorter rate limit so the replacement can be shown within the test (admin setting, bounds-checked).
  const adminApi = await pwRequest.newContext({ baseURL, extraHTTPHeaders: { 'x-ridedar-client': 'web' } });
  expect((await adminApi.post('/api/admin/auth/login', { data: { login: 'admin', password: 'admin123' } })).ok()).toBe(true);
  expect((await adminApi.put('/api/admin/settings', { data: { waitingRateLimitSec: 5 } })).ok()).toBe(true);

  const context = await browser.newContext({ geolocation: PINAMASAGAN, permissions: ['geolocation'], viewport: { width: 390, height: 844 } });
  const commuter = await context.newPage();
  watchErrors(commuter, errors);
  await login(commuter, '/login', 'commuter@ridedar.demo', 'commuter123');
  await expect(commuter.getByTestId('waiting-bar')).toHaveCount(0);

  await commuter.goto('/app/routes/san-fernando/outbound');
  await commuter.getByTestId('jeepney-card-J-014').getByRole('link', { name: 'Track Trip' }).click();
  await commuter.getByRole('link', { name: /I’m Waiting/ }).click();
  await commuter.getByRole('button', { name: /Allow location & continue/ }).click();
  await commuter.getByRole('button', { name: /Confirm — I’m Waiting for J-014/ }).click();
  await expect(commuter).toHaveURL(/\/app\/tracking\//);
  const trackingUrl = commuter.url();
  await expect(commuter.getByTestId('waiting-bar')).toHaveCount(0); // details already on screen

  const bar = commuter.getByTestId('waiting-bar');
  for (const tab of ['Home', 'Routes', 'Updates', 'Profile']) {
    await commuter.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: tab }).click();
    await expect(bar).toContainText('Waiting for J-014');
    await expect(bar).toContainText('San Fernando · Outbound');
    await expect(bar).toContainText('Signal Active — Tap to View');
  }
  // Back button and a full reload: restored from the server, not from page state.
  await commuter.goBack();
  await expect(bar).toContainText('Waiting for J-014');
  await commuter.reload();
  await expect(bar).toContainText('Waiting for J-014');
  // Another jeepney's page keeps the bar too.
  await commuter.goto('/app/routes/minalabac/outbound');
  await expect(bar).toBeVisible();

  // Keyboard: the bar is a single, named link that reopens the same request.
  const link = bar.getByRole('link', { name: /Waiting for J-014.*Signal Active.*Opens your waiting details/ });
  await link.focus();
  await commuter.keyboard.press('Enter');
  await expect(commuter).toHaveURL(trackingUrl);
  await expect(commuter.getByTestId('waiting-active')).toContainText('Visible only to the driver of J-014');

  // Sending to ANOTHER jeepney explains the existing request and asks before replacing it.
  await commuter.waitForTimeout(5500); // the 5 s rate limit set above
  await commuter.goto('/app/routes/san-fernando/inbound');
  await commuter.getByTestId('jeepney-card-J-016').getByRole('link', { name: 'Track Trip' }).click();
  await commuter.getByRole('link', { name: /I’m Waiting/ }).click();
  await expect(commuter.getByTestId('other-active-notice')).toContainText('RideDar sends one waiting signal at a time');
  await commuter.getByRole('button', { name: /Use simulated location/ }).click();
  await commuter.getByRole('button', { name: /Replace and wait for J-016/ }).click();
  const dlg = commuter.getByRole('dialog', { name: 'Replace your waiting signal?' });
  await expect(dlg).toBeVisible();
  await dlg.getByRole('button', { name: 'Keep waiting for J-014' }).click(); // user control: nothing changes
  await expect(dlg).toHaveCount(0);
  await commuter.getByRole('button', { name: /Replace and wait for J-016/ }).click();
  await commuter.getByRole('dialog').getByRole('button', { name: 'Replace with J-016' }).click();
  await expect(commuter).toHaveURL(/\/app\/tracking\//);
  await commuter.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Home' }).click();
  await expect(bar).toContainText('Waiting for J-016');
  await expect(bar).toContainText('San Fernando · Inbound');

  // The J-016 driver is notified; the J-014 driver no longer has this commuter's pin.
  const driver = await context.newPage();
  watchErrors(driver, errors);
  await login(driver, '/driver/login', 'DRV-016', 'driver123');
  await expect(driver.getByTestId('driver-waiting-alert')).toContainText('Commuter Waiting Nearby');

  // Cancel from the details screen → the bar disappears everywhere.
  await bar.getByRole('link').click();
  await commuter.getByRole('button', { name: /Cancel waiting signal/ }).click();
  await commuter.getByRole('dialog').getByRole('button', { name: 'Cancel signal' }).click();
  await expect(commuter.getByText('Waiting signal cancelled', { exact: true })).toBeVisible();
  await commuter.getByRole('navigation', { name: 'Main navigation' }).getByRole('link', { name: 'Home' }).click();
  await expect(bar).toHaveCount(0);
  await expect(commuter.getByTestId('waiting-bar-ended')).toHaveCount(0); // the commuter cancelled it: no "ended" notice

  expect(errors, errors.join('\n')).toEqual([]);
  await adminApi.dispose();
  await context.close();
});

test('D: admin sees incoming jeepneys with estimates only from live GPS, and recorded arrivals as elapsed time', async ({ page }) => {
  await page.setViewportSize({ width: 1440, height: 900 });
  await login(page, '/admin/login', 'admin', 'admin123');
  const incoming = page.getByTestId('incoming-lcc');
  await expect(incoming).toBeVisible();
  await expect(page.getByTestId('incoming-J-016')).toContainText('San Fernando');
  await expect(page.getByTestId('incoming-J-016')).toContainText('DEMO-016');
  await expect(page.getByTestId('incoming-J-016')).toContainText('Operator: Teodoro Belmonte');
  await expect(page.getByTestId('eta-J-016')).toContainText(/Arriving in \d+ min/);
  // J-023 lost GPS 9 minutes ago: no invented arrival time.
  await expect(page.getByTestId('eta-J-023')).toContainText('ETA unavailable');
  await expect(page.getByTestId('eta-J-023')).toContainText('GPS unavailable');
  await expect(incoming).not.toContainText('J-014'); // outbound trips are not incoming
  await expect(page.getByTestId('incoming-summary')).toContainText('3 jeepneys heading to LCC');
  // Past, recorded arrivals are worded differently from future estimates.
  await expect(page.getByTestId('arrived-ago-J-022')).toContainText(/Arrived 1[234] min ago/);
  await expect(page.getByTestId('lcc-arrivals')).toContainText('Next departure not confirmed');

  // Active Trips: text-based monitoring, no large map.
  await page.getByRole('link', { name: 'Active Trips', exact: true }).click();
  await expect(page.getByTestId('incoming-lcc')).toBeVisible();
  await expect(page.getByLabel('Map of all active jeepney trips')).toHaveCount(0);
  await expect(page.getByText('Mapbox token not configured')).toHaveCount(0);
});

test('E + F + H: register a jeepney with its operator and primary driver; the links appear on every record; typing keeps focus', async ({ page }) => {
  const errors: string[] = [];
  watchErrors(page, errors);
  await page.setViewportSize({ width: 1366, height: 900 });
  await login(page, '/admin/login', 'admin', 'admin123');
  await page.getByRole('link', { name: 'Jeepneys' }).click();
  await page.getByRole('button', { name: 'Register jeepney' }).click();
  const dialog = page.getByRole('dialog', { name: 'Register jeepney' });
  await dialog.getByLabel('Unit number').fill('J-077');
  await dialog.getByLabel('Plate number').fill('OPR-0777');
  await dialog.getByLabel('Route', { exact: true }).selectOption({ label: 'Pamplona ↔ Naga City' });
  await expect(dialog.getByLabel('Cooperative', { exact: true })).toHaveValue('Pamplona Transport Cooperative');

  // Operator is required: choosing nothing is refused with a field-level message.
  await dialog.getByRole('button', { name: 'Register jeepney' }).click();
  await expect(dialog.getByLabel('Operator / owner')).toHaveAttribute('aria-invalid', 'true');

  await dialog.getByLabel('Add a new operator').check();
  // H: type slowly while live updates arrive; every character stays and focus stays put.
  const opName = dialog.getByLabel('Operator / owner full name');
  await opName.click();
  for (const ch of 'Gloria Manalastas') {
    await opName.press(ch === ' ' ? 'Space' : ch);
    await page.waitForTimeout(40);
  }
  await expect(opName).toHaveValue('Gloria Manalastas');
  await expect(opName).toBeFocused();
  await dialog.getByLabel('Operator record or registration reference').fill('PAM-OPR-77');
  await dialog.getByLabel('Primary driver').selectOption('DRV-060');
  await dialog.getByRole('button', { name: 'Add a supporting record' }).click();
  await dialog.getByLabel('Record type').fill('Certificate of Registration (CR)');
  await dialog.getByLabel('Reference / document no.').fill('CR-0777');
  await dialog.getByRole('button', { name: 'Register jeepney' }).click();
  await expect(dialog).toHaveCount(0);

  const row = page.getByRole('row', { name: /J-077/ });
  await expect(row).toContainText('Operator: Gloria Manalastas');
  await expect(row).toContainText('Noel Rivera');
  await row.getByRole('link', { name: 'J-077' }).click();
  await expect(page.getByTestId('jeepney-record-links')).toContainText('Operator: Gloria Manalastas');
  await expect(page.getByTestId('jeepney-assigned-driver')).toHaveText('Noel Rivera');
  await expect(page.getByTestId('vehicle-records')).toContainText('CR-0777');

  // Operator record lists the unit and its driver.
  await page.getByTestId('jeepney-operator').click();
  await expect(page.getByTestId('operator-record-title')).toHaveText('Gloria Manalastas');
  await expect(page.getByTestId('operator-units')).toContainText('J-077');
  await expect(page.getByTestId('operator-units')).toContainText('Noel Rivera');

  // F: driver profile shows jeepney, plate, cooperative, operator and current assignment.
  await page.goto('/admin/drivers/DRV-060');
  const jeepney = page.locator('#jeepney');
  await expect(jeepney).toContainText('J-077');
  await expect(jeepney).toContainText('OPR-0777');
  await expect(jeepney).toContainText('Pamplona Transport Cooperative');
  await expect(page.getByTestId('driver-operator')).toHaveText('Gloria Manalastas');
  await expect(page.getByTestId('driver-current-assignment')).toContainText('Primary driver of J-077');

  // Search by plate (ignoring dashes and case) and by operator name.
  await page.getByTestId('header-search').fill('opr0777');
  await page.getByTestId('header-search').press('Enter');
  await expect(page.getByTestId('search-results')).toContainText('J-077 · OPR-0777');
  await expect(page.getByTestId('search-results')).toContainText('Gloria Manalastas');
  await page.getByLabel(/Driver name, plate number/).fill('Manalastas');
  await expect(page.getByTestId('search-results')).toContainText('Registered operator');

  expect(errors, errors.join('\n')).toEqual([]);
});

test('G: an authorised substitute drives under their own account; commuters see the current driver', async ({ browser }) => {
  const errors: string[] = [];
  const context = await browser.newContext({ viewport: { width: 1366, height: 900 } });
  const admin = await context.newPage();
  watchErrors(admin, errors);
  await login(admin, '/admin/login', 'admin', 'admin123');
  await admin.goto('/admin/jeepneys/J-015');
  await admin.getByRole('button', { name: 'Authorise substitute' }).click();
  const dlg = admin.getByRole('dialog', { name: 'Authorise a substitute driver' });
  await expect(dlg.getByTestId('substitute-links')).toContainText('Arnel Reyes'); // primary
  await expect(dlg.getByTestId('substitute-links')).toContainText('Rosalinda Ocampo'); // operator
  await dlg.getByLabel('Substitute driver').selectOption('DRV-060');
  await dlg.getByLabel('Replacement reason').fill('Primary driver on sick leave');
  await dlg.getByRole('button', { name: 'Authorise substitute' }).click();
  await expect(dlg).toHaveCount(0);
  await expect(admin.getByTestId('jeepney-current-substitute')).toContainText('Current authorised driver: Noel Rivera');
  await expect(admin.getByTestId('authorization-history')).toContainText('Primary driver on sick leave');
  await expect(admin.getByTestId('authorization-history')).toContainText('Active now');

  // The primary driver is told why they cannot start J-015.
  const primary = await context.newPage();
  await primary.setViewportSize({ width: 390, height: 844 });
  watchErrors(primary, errors);
  await login(primary, '/driver/login', 'DRV-015', 'driver123');
  await expect(primary.getByTestId('driver-delegated-notice')).toBeVisible();

  // The substitute signs in with their OWN account and starts the trip.
  const subCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const sub = await subCtx.newPage();
  watchErrors(sub, errors);
  await login(sub, '/driver/login', 'DRV-060', 'driver123');
  await expect(sub.getByTestId('driver-substitute-notice')).toContainText('authorised you to drive J-015');
  await sub.getByRole('link', { name: /Start Trip/ }).click();
  await sub.getByTestId('driver-direction-outbound').click();
  await sub.getByTestId('open-start-confirm').click();
  await sub.getByTestId('confirm-start-trip').click();
  await expect(sub).toHaveURL(/\/driver\/trip$/);

  // The commuter's trip card shows the CURRENT authorised driver.
  const cCtx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const commuter = await cCtx.newPage();
  watchErrors(commuter, errors);
  await login(commuter, '/login', 'commuter@ridedar.demo', 'commuter123');
  await commuter.goto('/app/routes/san-fernando/outbound');
  const card = commuter.getByTestId('jeepney-card-J-015');
  await expect(card).toContainText('Noel Rivera');
  await expect(card).not.toContainText('Arnel Reyes');

  // The admin sees the substitute on Active Trips; history keeps the actual driver.
  await admin.goto('/admin/active-trips');
  await expect(admin.getByTestId('admin-active-trips')).toContainText('Noel Rivera');
  await expect(admin.getByTestId('admin-active-trips')).toContainText('Substitute');

  expect(errors, errors.join('\n')).toEqual([]);
  await subCtx.close();
  await cCtx.close();
  await context.close();
});
