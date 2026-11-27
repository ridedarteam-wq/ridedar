/**
 * Automated accessibility evidence for the HCI report (WCAG 2.x A/AA rules via axe-core, the same
 * engine Lighthouse's accessibility category uses), on the INTERACTIVE states Lighthouse cannot
 * reach by itself: error states, the live password match, the waiting bar, admin dialogs.
 *
 *   node scripts/hci-a11y-audit.mjs <path-to-axe.min.js> [baseUrl]
 *
 * Run against a throwaway database (it calls the test-only reset endpoint). Results are written to
 * docs/hci/accessibility/axe-results.json and printed as a summary. Automated checks find only part
 * of the WCAG issues; manual keyboard and screen-reader checks are still required.
 */
import { chromium } from '@playwright/test';
import fs from 'node:fs';
import path from 'node:path';

const axePath = process.argv[2];
const base = process.argv[3] ?? 'http://localhost:5188';
if (!axePath || !fs.existsSync(axePath)) throw new Error('Pass the path to axe.min.js (npm i axe-core in a scratch folder).');
const outDir = path.resolve('docs/hci/accessibility');
fs.mkdirSync(outDir, { recursive: true });
const PINAMASAGAN = { latitude: 13.5795, longitude: 123.1605, accuracy: 20 };
const TAGS = ['wcag2a', 'wcag2aa', 'wcag21a', 'wcag21aa', 'wcag22aa'];

const reset = await fetch(`${base}/api/dev/reset`, { method: 'POST', headers: { 'x-ridedar-client': 'web' } });
if (!reset.ok) throw new Error('Reset endpoint unavailable (needs RIDEDAR_ALLOW_TEST_RESET=true and a throwaway database).');

const browser = await chromium.launch({ channel: 'chrome', headless: true });
const results = [];

async function audit(page, name) {
  await page.waitForFunction(() => !document.body.innerText.includes('Loading…'), null, { timeout: 20000 }).catch(() => {});
  await page.waitForTimeout(600); // let CSS transitions finish so colours are final
  await page.addScriptTag({ path: axePath });
  const r = await page.evaluate(async (tags) => {
    // eslint-disable-next-line no-undef
    const res = await axe.run(document, { runOnly: { type: 'tag', values: tags }, resultTypes: ['violations', 'incomplete'] });
    return {
      violations: res.violations.map((v) => ({ id: v.id, impact: v.impact, help: v.help, nodes: v.nodes.length, targets: v.nodes.slice(0, 3).map((n) => n.target.join(' ')) })),
      incomplete: res.incomplete.map((v) => ({ id: v.id, nodes: v.nodes.length })),
      passes: res.passes?.length ?? null,
    };
  }, TAGS);
  results.push({ name, url: page.url(), ...r });
  const sev = r.violations.map((v) => `${v.id}(${v.impact},${v.nodes})`).join(', ') || 'none';
  console.log(`${name.padEnd(48)} violations: ${sev}`);
}

/* Commuter (390 px) */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 }, geolocation: PINAMASAGAN, permissions: ['geolocation'] });
  const page = await ctx.newPage();
  await page.goto(`${base}/login`);
  await audit(page, 'Commuter login (initial)');
  await page.getByLabel('Email address').fill('commuter@ridedar.demo');
  await page.getByLabel('Password', { exact: true }).fill('wrongpass1');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.getByTestId('credentials-error').waitFor();
  await audit(page, 'A. Commuter login — incorrect credentials');

  await page.goto(`${base}/register`);
  await page.getByLabel('Password', { exact: true }).fill('secret123');
  await page.getByLabel('Confirm password').fill('secret12');
  await audit(page, 'B. Register — passwords do not match');
  await page.getByLabel('Confirm password').fill('secret123');
  await audit(page, 'B. Register — passwords match');

  await page.goto(`${base}/login`);
  await page.getByLabel('Email address').fill('commuter@ridedar.demo');
  await page.getByLabel('Password', { exact: true }).fill('commuter123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.waitForURL(/\/app\/home/);
  await page.goto(`${base}/app/routes/san-fernando/outbound`);
  await page.getByTestId('jeepney-card-J-014').getByRole('link', { name: 'Track Trip' }).click();
  await page.getByRole('link', { name: /I’m Waiting/ }).first().click();
  await page.getByRole('button', { name: /Allow location & continue/ }).click();
  await audit(page, 'C. Confirm location (I’m Waiting)');
  await page.getByRole('button', { name: /Confirm — I’m Waiting for J-014/ }).click();
  await page.waitForURL(/\/app\/tracking\//);
  await audit(page, 'C. Waiting details (tracking)');
  await page.getByRole('link', { name: 'Home' }).click();
  await audit(page, 'C. Home with waiting bar');
  await page.getByRole('link', { name: 'Routes' }).click();
  await audit(page, 'C. Routes with waiting bar');
  await page.getByRole('link', { name: 'Profile' }).click();
  await audit(page, 'C. Profile with waiting bar');
  await page.getByTestId('waiting-bar').getByRole('link').click();
  await page.getByTestId('done-waiting').click();
  await page.getByRole('dialog', { name: 'Done waiting?' }).waitFor();
  await audit(page, 'Done Waiting confirmation dialog');
  await page.getByRole('dialog').getByRole('button', { name: 'Done Waiting' }).click();
  await page.waitForURL(/\/app\/routes\//);
  await page.goto(`${base}/app/history`);
  await audit(page, 'Commuter History');
  await ctx.close();
}

/* Driver (390 px) */
{
  const ctx = await browser.newContext({ viewport: { width: 390, height: 844 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/driver/login`);
  await page.getByLabel('Driver ID').fill('DRV-014');
  await page.getByLabel('Password', { exact: true }).fill('driver123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.waitForURL(/\/driver\/dashboard/);
  await audit(page, 'Driver dashboard');
  await ctx.close();
}

/* Administrator (1440 px) */
{
  const ctx = await browser.newContext({ viewport: { width: 1440, height: 900 } });
  const page = await ctx.newPage();
  await page.goto(`${base}/admin/login`);
  await page.getByLabel('Username').fill('admin');
  await page.getByLabel('Password', { exact: true }).fill('wrong-admin1');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.getByTestId('credentials-error').waitFor();
  await audit(page, 'A. Admin login — incorrect credentials');
  await page.getByLabel('Password', { exact: true }).fill('admin123');
  await page.getByRole('button', { name: 'Log In' }).click();
  await page.waitForURL(/\/admin\/dashboard/);
  await audit(page, 'D. Admin dashboard (incoming / arrived)');
  await page.goto(`${base}/admin/active-trips`);
  await audit(page, 'D. Admin active trips');
  await page.goto(`${base}/admin/jeepneys`);
  await page.getByRole('button', { name: /Register jeepney/ }).click();
  await page.getByRole('dialog').waitFor();
  await audit(page, 'E. Register jeepney dialog');
  await page.keyboard.press('Escape');
  await page.goto(`${base}/admin/jeepneys/J-014`);
  await audit(page, 'E. Jeepney record');
  await page.goto(`${base}/admin/drivers/DRV-014`);
  await audit(page, 'F. Driver profile');
  await page.goto(`${base}/admin/jeepneys/J-015`);
  await page.getByRole('button', { name: 'Authorise substitute' }).click();
  await page.getByRole('dialog').waitFor();
  await audit(page, 'G. Authorise substitute dialog');
  await page.keyboard.press('Escape');
  await page.goto(`${base}/admin/operators`);
  await audit(page, 'Operators list');
  await page.goto(`${base}/admin/search?q=DEMO-014`);
  await audit(page, 'Search records');
  await ctx.close();
}

await browser.close();
fs.writeFileSync(path.join(outDir, 'axe-results.json'), JSON.stringify({ tool: 'axe-core', tags: TAGS, at: new Date().toISOString(), base, results }, null, 2));
const total = results.reduce((n, r) => n + r.violations.length, 0);
console.log(`\n${results.length} states audited · ${total} violation rule hits · saved docs/hci/accessibility/axe-results.json`);
