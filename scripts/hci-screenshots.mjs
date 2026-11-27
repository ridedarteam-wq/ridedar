/**
 * Captures the HCI before/after evidence screenshots for the five refinements.
 *
 *   node scripts/hci-screenshots.mjs <before|after> [baseUrl]
 *
 * Run it against a dev server that uses a throwaway database with sample data, e.g.
 *   RIDEDAR_DATABASE_PATH=server/data/shots.sqlite RIDEDAR_ALLOW_TEST_RESET=true \
 *   RIDEDAR_EVALUATION_MODE=true RIDEDAR_SAMPLE_DATA=true VITE_MAPBOX_ACCESS_TOKEN= npx vite --port 5188
 * The script resets that database first (test-only endpoint), so never point it at real data.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const phase = process.argv[2] ?? 'before';
const base = process.argv[3] ?? 'http://localhost:5188';
const out = path.resolve('docs/hci/screenshots', phase);
fs.mkdirSync(out, { recursive: true });
const PINAMASAGAN = { latitude: 13.5795, longitude: 123.1605, accuracy: 20 };
const log = (m) => console.log(`[${phase}] ${m}`);

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const shot = async (page, name) => {
  // Wait for lazy admin pages / session checks to finish (no "Loading…" spinner left).
  await page.waitForFunction(() => !document.body.innerText.includes('Loading…'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(700);
  await page.screenshot({ path: path.join(out, `${name}.png`), fullPage: false });
  log(`saved ${name}.png`);
};

const reset = await fetch(`${base}/api/dev/reset`, { method: 'POST', headers: { 'x-ridedar-client': 'web' } });
if (!reset.ok) throw new Error('Reset endpoint unavailable: start the server with RIDEDAR_ALLOW_TEST_RESET=true and a throwaway database.');

/* 1. Incorrect login ---------------------------------------------------------------------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await page.getByLabel('Email address').fill('commuter@ridedar.demo');
  await page.getByLabel('Password', { exact: true }).fill('wrongpass1');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.getByRole('alert').first().waitFor();
  await shot(page, '1-login-incorrect-credentials');
  await ctx.close();
}

/* 2. Registration password match --------------------------------------------------------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/register`);
  await page.getByLabel('Full name').fill('Maria Santos');
  await page.getByLabel('Email address').fill('maria@example.com');
  await page.getByLabel('Password', { exact: true }).fill('secret123');
  await page.getByLabel('Confirm password').fill('secret12');
  await page.getByLabel('Confirm password').scrollIntoViewIfNeeded();
  await shot(page, '2a-register-passwords-differ-while-typing');
  await page.getByLabel('Confirm password').fill('secret123');
  await shot(page, '2b-register-passwords-match-while-typing');
  await ctx.close();
}

/* 3. Waiting signal, then navigate away -------------------------------------------------------- */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: PINAMASAGAN, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await page.getByLabel('Email address').fill('commuter@ridedar.demo');
  await page.getByLabel('Password', { exact: true }).fill('commuter123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.waitForURL(/\/app\/home/);
  // The sample commuter may already have a sample signal; cancel any so the flow starts clean.
  await page.evaluate(async () => {
    const st = await (await fetch('/api/commuter/state')).json();
    for (const w of st.snapshot.waitingSignals.filter((x) => x.status === 'active')) {
      await fetch(`/api/commuter/waiting/${w.id}/cancel`, { method: 'POST', headers: { 'x-ridedar-client': 'web', 'content-type': 'application/json' }, body: '{}' });
    }
  });
  await page.goto(`${base}/app/routes/san-fernando/outbound`);
  await page.getByTestId('jeepney-card-J-014').getByRole('link', { name: 'Track Trip' }).click();
  await page.getByRole('link', { name: /I’m Waiting/ }).first().click();
  await page.getByRole('button', { name: /Allow location & continue/ }).click();
  await page.getByRole('button', { name: /Confirm — I’m Waiting for J-014/ }).click();
  await page.waitForURL(/\/app\/tracking\//);
  await shot(page, '3a-waiting-signal-active');
  await page.getByRole('link', { name: 'Home' }).click();
  await page.waitForURL(/\/app\/home/);
  await shot(page, '3b-after-navigating-to-home');
  await page.getByRole('link', { name: 'Routes' }).click();
  await shot(page, '3c-after-navigating-to-routes');
  if (phase === 'after') {
    // Done Waiting: ends only the waiting signal; the trip continues; History shows both.
    await page.getByTestId('waiting-bar').getByRole('link').click();
    await page.getByTestId('done-waiting').scrollIntoViewIfNeeded();
    await shot(page, '6a-done-waiting-button');
    await page.getByTestId('done-waiting').click();
    await page.getByRole('dialog', { name: 'Done waiting?' }).waitFor();
    await shot(page, '6b-done-waiting-confirmation');
    await page.getByRole('dialog').getByRole('button', { name: 'Done Waiting' }).click();
    await page.waitForURL(/\/app\/routes\/san-fernando\/outbound/);
    await shot(page, '6c-after-done-waiting-route-list');
    await page.getByRole('link', { name: 'Profile' }).click();
    await page.getByRole('heading', { name: 'History' }).scrollIntoViewIfNeeded();
    await shot(page, '6d-profile-history-section');
    await page.goto(`${base}/app/history`);
    await shot(page, '6e-history-trip-still-active');
    // The DRIVER ends the trip (driver API, separate session); the commuter's History updates live.
    const res = await fetch(`${base}/api/driver/auth/login`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ridedar-client': 'web' }, body: JSON.stringify({ login: 'DRV-014', password: 'driver123' }) });
    const cookie = res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
    const st = await (await fetch(`${base}/api/driver/state`, { headers: { cookie } })).json();
    const trip = st.snapshot.trips.find((t) => t.driverId === 'DRV-014' && t.lifecycle === 'in_transit');
    await fetch(`${base}/api/driver/trips/${trip.id}/end`, { method: 'POST', headers: { 'content-type': 'application/json', 'x-ridedar-client': 'web', cookie }, body: '{}' });
    await page.getByTestId('history-trip-status').first().getByText('Completed').waitFor();
    await shot(page, '6f-history-after-driver-ended-trip');
  }
  await ctx.close();
}

/* 4 + 5. Administrator ------------------------------------------------------------------------ */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/admin/login`);
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill('wrong-admin1');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.getByRole('alert').first().waitFor();
  await shot(page, '1b-admin-login-incorrect-credentials');
  await page.getByLabel('Password', { exact: true }).fill('admin123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.waitForURL(/\/admin\/dashboard/);
  await page.waitForTimeout(800);
  await shot(page, '4a-admin-dashboard');
  await page.goto(`${base}/admin/active-trips`);
  await page.waitForTimeout(1000);
  await shot(page, '4b-admin-active-trips');
  await page.goto(`${base}/admin/jeepneys`);
  await page.getByRole('button', { name: /Register jeepney/ }).click();
  await page.getByRole('dialog').waitFor();
  await shot(page, '5a-register-jeepney-form');
  if (phase === 'after') {
    const dlg = page.getByRole('dialog');
    await dlg.getByLabel('Primary driver').selectOption('DRV-060');
    await dlg.getByRole('button', { name: 'Add a supporting record' }).click();
    await dlg.getByRole('heading', { name: 'Supporting records' }).scrollIntoViewIfNeeded();
    await shot(page, '5a2-register-jeepney-form-driver-records');
  }
  await page.keyboard.press('Escape');
  await page.goto(`${base}/admin/drivers/DRV-014`);
  await page.waitForTimeout(600);
  await shot(page, '5b-driver-profile');
  await page.goto(`${base}/admin/jeepneys/J-014`);
  await page.waitForTimeout(600);
  await shot(page, '5c-jeepney-record');
  if (phase === 'after') {
    await page.goto(`${base}/admin/operators`);
    await shot(page, '5d-operators');
    await page.goto(`${base}/admin/search?q=DEMO-014`);
    await shot(page, '5e-search-by-plate');
    await page.goto(`${base}/admin/jeepneys/J-015`);
    await page.getByRole('button', { name: 'Authorise substitute' }).click();
    const dlg = page.getByRole('dialog', { name: 'Authorise a substitute driver' });
    await dlg.getByLabel('Substitute driver').selectOption('DRV-060');
    await dlg.getByLabel('Replacement reason').fill('Primary driver on sick leave');
    await shot(page, '5f-substitute-authorisation');
    await dlg.getByRole('button', { name: 'Authorise substitute' }).click();
    await dlg.waitFor({ state: 'detached' });
    await shot(page, '5g-jeepney-record-with-substitute');
  }
  await ctx.close();
}

await browser.close();
log(`done → ${out}`);
