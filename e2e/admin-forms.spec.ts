import { expect, request as playwrightRequest, test, type APIRequestContext, type Locator, type Page } from '@playwright/test';

/**
 * Administrator forms: input focus must stay where the user is typing even while live updates
 * re-render the page, and every registration / editing workflow must save to the server.
 */

const BASE = 'http://localhost:5199';
const HEADERS = { 'x-ridedar-client': 'web' };

test.beforeEach(async ({ request }) => {
  expect((await request.post('/api/dev/reset', { headers: HEADERS })).ok()).toBe(true);
});

async function adminLogin(page: Page) {
  await page.setViewportSize({ width: 1366, height: 900 });
  await page.goto('/admin/login');
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill('admin123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await expect(page.getByRole('heading', { level: 1, name: 'Dashboard' })).toBeVisible();
}

/** A driver on another device toggling duty: every call changes server data and pushes a live update. */
async function liveUpdates(): Promise<{ stop: () => Promise<void> }> {
  const api: APIRequestContext = await playwrightRequest.newContext({ baseURL: BASE, extraHTTPHeaders: HEADERS });
  expect((await api.post('/api/driver/auth/login', { data: { login: 'DRV-008', password: 'driver123' } })).ok()).toBe(true);
  let running = true;
  const loop = (async () => {
    let on = true;
    while (running) {
      await api.post('/api/driver/duty', { data: { status: on ? 'on_duty' : 'off_duty' } });
      on = !on;
      await new Promise((r) => setTimeout(r, 250));
    }
  })();
  return {
    stop: async () => {
      running = false;
      await loop;
      await api.dispose();
    },
  };
}

/** Types character by character (like a person) and checks focus never leaves the field. */
async function typeSteadily(page: Page, field: Locator, text: string) {
  await field.click();
  for (const ch of text) {
    await page.keyboard.type(ch);
    await page.waitForTimeout(90);
    await expect(field).toBeFocused();
  }
}

test('typing in Register Jeepney and Create Driver keeps focus and every character during live updates', async ({ page }) => {
  await adminLogin(page);
  const updates = await liveUpdates();
  try {
    await page.getByRole('link', { name: 'Jeepneys' }).click();
    await page.getByRole('button', { name: 'Register jeepney' }).click();
    const jd = page.getByRole('dialog', { name: 'Register jeepney' });
    await typeSteadily(page, jd.getByLabel('Unit number'), 'J-040');
    await typeSteadily(page, jd.getByLabel('Plate number'), 'ABC-1234');
    await expect(jd.getByLabel('Unit number')).toHaveValue('J-040');
    await expect(jd.getByLabel('Plate number')).toHaveValue('ABC-1234');
    await jd.getByRole('button', { name: 'Cancel' }).click();

    await page.getByRole('link', { name: 'Drivers' }).click();
    await page.getByRole('button', { name: 'Create driver account' }).click();
    const dd = page.getByRole('dialog', { name: 'Create driver account' });
    await typeSteadily(page, dd.getByLabel('Full name'), 'Maria Clara Reyes');
    await typeSteadily(page, dd.getByLabel('Contact no.'), '09171234567');
    await typeSteadily(page, dd.getByLabel('Temporary password'), 'Temp2026x');
    await expect(dd.getByLabel('Full name')).toHaveValue('Maria Clara Reyes');
    await expect(dd.getByLabel('Contact no.')).toHaveValue('09171234567');
  } finally {
    await updates.stop();
  }
});

test('register and edit a jeepney; create, edit, reset and deactivate a driver', async ({ page }) => {
  await adminLogin(page);

  // Register jeepney: validation first, then success.
  await page.getByRole('link', { name: 'Jeepneys' }).click();
  await page.getByRole('button', { name: 'Register jeepney' }).click();
  let dialog = page.getByRole('dialog', { name: 'Register jeepney' });
  await dialog.getByLabel('Unit number').fill('40');
  await dialog.getByLabel('Plate number').fill('ABC-1234');
  await dialog.getByRole('button', { name: 'Register jeepney' }).click();
  // Field-level errors: the unit number and the (required) operator choice are marked invalid.
  await expect(dialog.getByRole('alert')).toContainText('Please correct the highlighted fields.');
  await expect(dialog.getByLabel('Unit number')).toHaveAttribute('aria-invalid', 'true');
  await expect(dialog.getByText('Enter the unit number as J- followed by digits, e.g. J-025.')).toBeVisible();
  await dialog.getByLabel('Unit number').fill('J-040');
  await dialog.getByLabel('Route', { exact: true }).selectOption({ label: 'Pasacao ↔ Naga City' });
  await dialog.getByLabel('Not yet recorded').check();
  await dialog.getByRole('button', { name: 'Register jeepney' }).click();
  await expect(dialog).toHaveCount(0);
  const row = page.getByRole('row', { name: /J-040/ });
  await expect(row).toContainText('ABC-1234');
  await expect(row).toContainText('Pasacao Coastal Transport Cooperative');

  // Edit it: status → maintenance.
  await row.getByRole('button', { name: 'Edit' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit J-040' });
  await expect(dialog.getByLabel('Unit number')).toBeDisabled();
  await dialog.getByLabel('Vehicle status').selectOption('maintenance');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('row', { name: /J-040/ })).toContainText('maintenance');

  // Create driver: duplicate ID refused, then created with the jeepney assigned.
  await page.getByRole('link', { name: 'Drivers' }).click();
  await page.getByRole('button', { name: 'Create driver account' }).click();
  dialog = page.getByRole('dialog', { name: 'Create driver account' });
  await dialog.getByLabel('Driver ID').fill('DRV-014');
  await dialog.getByLabel('Full name').fill('Duplicate Person');
  await dialog.getByLabel('Temporary password').fill('Temp2026x');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  await expect(dialog.getByRole('alert')).toContainText('DRV-014 already exists');
  await dialog.getByLabel('Driver ID').fill('DRV-040');
  await dialog.getByLabel('Full name').fill('Maria Clara Reyes');
  await dialog.getByLabel('License no.').fill('N01-23-456789');
  await dialog.getByLabel('Assigned jeepney').selectOption('J-040');
  await dialog.getByRole('button', { name: 'Create account' }).click();
  const issued = page.getByRole('dialog', { name: 'Driver account created' });
  await expect(issued).toContainText('DRV-040');
  await expect(issued).toContainText('Temp2026x');
  await issued.getByRole('button', { name: 'Done' }).click();
  const drow = page.getByRole('row', { name: /DRV-040/ });
  await expect(drow).toContainText('Maria Clara Reyes');
  await expect(drow).toContainText('J-040');
  await expect(drow).toContainText('Temporary password not yet changed');

  // Edit driver: contact number + password reset.
  await drow.getByRole('button', { name: 'Edit' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit driver DRV-040' });
  await expect(dialog.getByLabel('Full name')).toHaveValue('Maria Clara Reyes');
  await dialog.getByLabel('Contact no.').fill('09179876543');
  await dialog.getByLabel('Reset password (optional)').fill('Reset2026x');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(page.getByRole('dialog', { name: 'Temporary password reset' })).toContainText('Reset2026x');
  await page.getByRole('button', { name: 'Done' }).click();

  // The reset password works at /driver/login (and must be changed).
  const api = await playwrightRequest.newContext({ baseURL: BASE, extraHTTPHeaders: HEADERS });
  const login = await api.post('/api/driver/auth/login', { data: { login: 'DRV-040', password: 'Reset2026x' } });
  expect(login.ok()).toBe(true);
  expect((await login.json()).value.user.mustChangePassword).toBe(true);
  await api.dispose();

  // Deactivate (with confirmation) and reactivate.
  await page.getByRole('row', { name: /DRV-040/ }).getByRole('button', { name: 'Deactivate' }).click();
  await page.getByRole('dialog', { name: 'Deactivate DRV-040?' }).getByRole('button', { name: 'Deactivate account' }).click();
  await expect(page.getByRole('row', { name: /DRV-040/ })).toContainText('Deactivated');
  await page.getByRole('row', { name: /DRV-040/ }).getByRole('button', { name: 'Activate' }).click();
  await expect(page.getByRole('row', { name: /DRV-040/ })).toContainText('Active');
});

test('violations, route services, cooperatives and system preferences save and validate', async ({ page }) => {
  await adminLogin(page);

  // Violation: create, then edit status.
  await page.getByRole('link', { name: 'Violations' }).click();
  await page.getByRole('button', { name: 'Record violation' }).click();
  let dialog = page.getByRole('dialog', { name: 'Record violation' });
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Violation type is required.');
  await dialog.getByLabel('Violation type').fill('Overloading');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Link the violation to a driver and/or jeepney.');
  await dialog.getByLabel('Driver').selectOption('DRV-021');
  await expect(dialog.getByLabel('Jeepney')).toHaveValue('J-021'); // filled from the driver's assignment
  await dialog.getByLabel('Supporting information').fill('Reported at LCC Terminal bay 3.');
  await dialog.getByRole('button', { name: 'Save' }).click();
  const vrow = page.getByRole('row', { name: /Overloading/ });
  await expect(vrow).toContainText('Open');
  await vrow.getByRole('button', { name: 'Edit' }).click();
  dialog = page.getByRole('dialog', { name: /^Edit VIO-/ });
  await dialog.getByLabel('Status').selectOption('resolved');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Overloading/ })).toContainText('Resolved');

  // Route service: invalid time refused, valid times saved.
  await page.getByRole('link', { name: 'Routes' }).click();
  await page.getByRole('button', { name: 'Add variant' }).first().click();
  dialog = page.getByRole('dialog', { name: 'Add route variant' });
  await dialog.getByLabel('Service name').fill('Express (Test)');
  await dialog.getByLabel('Outbound (from LCC)').fill('25:00');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog.getByRole('alert')).toContainText('is not a valid time');
  await dialog.getByLabel('Outbound (from LCC)').fill('6:30 am, 1:00 PM');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByText('Outbound: 6:30 AM, 1:00 PM')).toBeVisible();

  // Cooperative chairman + settings.
  await page.getByRole('link', { name: 'Settings' }).click();
  await page.getByRole('row', { name: /Pamplona Transport Cooperative/ }).getByRole('button', { name: 'Edit' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit cooperative' });
  await dialog.getByLabel('Chairman').fill('Officially Provided Name');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('row', { name: /Pamplona Transport Cooperative/ })).toContainText('Officially Provided Name');

  const ttl = page.getByLabel('Waiting signal expires after (minutes)');
  await ttl.fill('0');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByRole('alert')).toContainText('must be between');
  await ttl.fill('25');
  await page.getByRole('button', { name: 'Save preferences' }).click();
  await expect(page.getByText('System preferences saved.')).toBeVisible();
  await page.reload();
  await expect(page.getByLabel('Waiting signal expires after (minutes)')).toHaveValue('25');
});
