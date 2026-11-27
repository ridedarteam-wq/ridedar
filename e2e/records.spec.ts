import { expect, test, type Page } from '@playwright/test';

/**
 * Driver Profile (D), Jeepney Record (E) and privacy of driver records (F).
 */

const HEADERS = { 'x-ridedar-client': 'web' };
/** 1×1 PNG, small enough to upload instantly. */
const PNG = Buffer.from('89504e470d0a1a0a0000000d49484452000000010000000108060000001f15c4890000000d4944415478da63f8ffff3f0005fe02fea7d6a4ff0000000049454e44ae426082', 'hex');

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
  await expect(page).toHaveURL(/\/admin\/dashboard$/);
}

test('D: complete driver profile — license, jeepney, documents, trips, violations, edit and save', async ({ page }) => {
  const errors: string[] = [];
  page.on('pageerror', (e) => errors.push(e.message));
  await adminLogin(page);
  await page.getByRole('link', { name: 'Drivers' }).click();
  await page.getByRole('link', { name: 'Joelan Simp Dalangin' }).click();
  await expect(page).toHaveURL(/\/admin\/drivers\/DRV-014$/);
  await expect(page.getByTestId('driver-profile-name')).toHaveText('Joelan Simp Dalangin');

  // A/B: personal + license.
  const license = page.getByRole('region', { name: 'Driver license' });
  await expect(license).toContainText('DEMO-LIC-014');
  await expect(license).toContainText('Valid');
  // C: assigned jeepney from the assignment relationship.
  const jeep = page.getByRole('region', { name: 'Assigned jeepney' });
  await expect(jeep).toContainText('J-014');
  await expect(jeep).toContainText('DEMO-014');
  await expect(jeep).toContainText('San Fernando Transport Cooperative');
  await expect(jeep).toContainText('San Fernando ↔ Naga City');
  // E: trip records (seeded history: 2 legs forming 1 round).
  await expect(page.getByTestId('driver-stat-completed-trip-legs')).toHaveText('2');
  await expect(page.getByTestId('driver-stat-completed-full-rounds')).toHaveText('1');

  // D: upload, review and open a private document.
  await page.getByRole('button', { name: 'Upload document' }).click();
  let dialog = page.getByRole('dialog', { name: 'Upload driver document' });
  await dialog.getByLabel('Document type').selectOption({ label: 'Driver’s license' });
  await dialog.getByLabel('File').setInputFiles({ name: 'license-front.png', mimeType: 'image/png', buffer: PNG });
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Enter the expiration date');
  await dialog.getByLabel('Expiration date').fill('2030-01-31');
  await dialog.getByRole('button', { name: 'Upload' }).click();
  await expect(dialog).toHaveCount(0);
  const docs = page.getByTestId('driver-documents');
  await expect(docs).toContainText('license-front.png');
  await expect(docs).toContainText('Pending review');
  const href = await docs.getByRole('link', { name: /View/ }).getAttribute('href');
  expect(href).toMatch(/^\/api\/admin\/documents\/DOC-[0-9A-F]+\/file$/);
  const file = await page.request.get(href!);
  expect(file.status()).toBe(200);
  expect(file.headers()['content-type']).toBe('image/png');
  await docs.getByRole('button', { name: 'Review' }).click();
  dialog = page.getByRole('dialog', { name: 'Review document' });
  await dialog.getByLabel('Verification status').selectOption('verified');
  await dialog.getByRole('button', { name: 'Save review' }).click();
  await expect(docs).toContainText('Verified');
  await expect(page.getByRole('list', { name: 'Document checklist' })).toContainText('Driver’s license: Verified');

  // F: violations for this driver.
  await page.getByRole('region', { name: 'Violations', exact: true }).getByRole('button', { name: 'Record violation' }).click();
  dialog = page.getByRole('dialog', { name: 'Record violation' });
  await expect(dialog.getByLabel('Driver')).toHaveValue('DRV-014');
  await expect(dialog.getByLabel('Jeepney')).toHaveValue('J-014');
  await dialog.getByLabel('Violation type').fill('Late departure report');
  await dialog.getByRole('button', { name: 'Save' }).click();
  await expect(page.getByRole('region', { name: 'Violations', exact: true })).toContainText('Late departure report');

  // G: edit and save driver information.
  await page.getByRole('button', { name: 'Edit information' }).click();
  dialog = page.getByRole('dialog', { name: 'Edit driver information' });
  await dialog.getByLabel('Contact number').fill('09171234567');
  await dialog.getByLabel('E-mail').fill('joelan@example.com');
  await dialog.getByLabel('Restriction codes').fill('B, B1');
  await dialog.getByRole('button', { name: 'Save changes' }).click();
  await expect(dialog).toHaveCount(0);
  await expect(page.getByRole('region', { name: 'Personal information' })).toContainText('09171234567');
  await expect(page.getByRole('region', { name: 'Personal information' })).toContainText('joelan@example.com');
  await expect(license).toContainText('B, B1');
  await page.reload();
  await expect(page.getByRole('region', { name: 'Personal information' })).toContainText('09171234567'); // persisted

  // G: change jeepney (history kept) and back.
  await page.getByRole('button', { name: 'Change jeepney' }).first().click();
  dialog = page.getByRole('dialog', { name: 'Assign jeepney' });
  await dialog.getByLabel('Jeepney', { exact: true }).selectOption('');
  // DRV-014 is on an active trip: the server refuses the change and the dialog says why (no fake success).
  await dialog.getByRole('button', { name: 'Save assignment' }).click();
  await expect(dialog.getByRole('alert')).toContainText('Cannot change the jeepney assignment while the driver has an active trip.');
  await dialog.getByRole('button', { name: 'Cancel' }).click();
  await expect(jeep).toContainText('J-014');
  expect(errors).toEqual([]);
});

test('E: jeepney record shows plate, assigned driver, cooperative, route and recorded trips', async ({ page }) => {
  await adminLogin(page);
  await page.getByRole('link', { name: 'Jeepneys' }).click();
  await page.getByRole('link', { name: 'J-016', exact: true }).click();
  await expect(page).toHaveURL(/\/admin\/jeepneys\/J-016$/);
  await expect(page.getByTestId('jeepney-record-title')).toHaveText('J-016 · DEMO-016');
  await expect(page.getByTestId('jeepney-assigned-driver')).toHaveText('Ramon Villanueva');
  const details = page.getByRole('region', { name: 'Vehicle details' });
  await expect(details).toContainText('San Fernando Transport Cooperative');
  await expect(details).toContainText('San Fernando ↔ Naga City');
  await expect(page.getByRole('region', { name: 'Current trip' })).toContainText('San Fernando → Naga City');
  await expect(page.getByRole('region', { name: 'Recorded trips' })).toContainText('Total recorded trips');
  // Driver ↔ jeepney links agree in both directions.
  await page.getByTestId('jeepney-assigned-driver').click();
  await expect(page).toHaveURL(/\/admin\/drivers\/DRV-016$/);
  await expect(page.getByRole('region', { name: 'Assigned jeepney' })).toContainText('DEMO-016');
});

test('F: commuters never receive license details, contact numbers, documents or admin driver records', async ({ browser, page }) => {
  // An administrator uploads a private document first.
  await adminLogin(page);
  const up = await page.request.post('/api/admin/drivers/DRV-014/documents', {
    headers: HEADERS,
    data: { typeId: 'DT-ID', fileName: 'id.png', mimeType: 'image/png', dataBase64: PNG.toString('base64') },
  });
  expect(up.ok()).toBe(true);
  const docId = (await up.json()).value.id as string;

  const context = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const commuter = await context.newPage();
  await commuter.goto('/login');
  await commuter.getByLabel('Email address').fill('commuter@ridedar.demo');
  await commuter.getByLabel('Password', { exact: true }).fill('commuter123');
  await commuter.getByRole('button', { name: 'Log In' }).click();
  await expect(commuter).toHaveURL(/\/app\/home$/);

  const state = await (await commuter.request.get('/api/commuter/state')).json();
  const json = JSON.stringify(state);
  expect(json).not.toContain('DEMO-LIC');
  expect(json).not.toContain(docId);
  expect(state.snapshot.drivers.every((d: { licenseNumber: string; contactNumber: string; email: unknown }) => d.licenseNumber === '' && d.contactNumber === '' && d.email === null)).toBe(true);
  expect(state.snapshot.driverDocuments).toEqual([]);

  expect((await commuter.request.get(`/api/admin/documents/${docId}/file`)).status()).toBe(401);
  expect((await commuter.request.get('/api/admin/state')).status()).toBe(401);
  for (const path of ['/admin/drivers/DRV-014', '/admin/jeepneys/J-014', '/admin/dashboard']) {
    await commuter.goto(path);
    await expect(commuter).toHaveURL(/\/admin\/login$/);
  }
  await commuter.goto('/app/routes/san-fernando/outbound');
  await commuter.getByTestId('jeepney-card-J-014').getByRole('link', { name: 'Track Trip' }).click();
  await expect(commuter.getByTestId('jeepney-information')).toContainText('Joelan Simp Dalangin');
  await expect(commuter.getByText(/license number|DEMO-LIC/i)).toHaveCount(0);
  await context.close();
});
