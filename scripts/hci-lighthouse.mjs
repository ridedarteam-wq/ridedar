/**
 * Lighthouse (accessibility + best practices) for the main RideDar screens, signed in as each role.
 *
 *   node scripts/hci-lighthouse.mjs <path-to-lighthouse-cli.js> [baseUrl]
 *
 * Signs in through the API to obtain session cookies, gives the commuter an active waiting signal
 * (so the persistent bar is on screen) and runs Lighthouse once per page. Use a throwaway database.
 * Writes HTML + JSON reports and a summary to docs/hci/accessibility/lighthouse/.
 */
import { execFileSync } from 'node:child_process';
import fs from 'node:fs';
import path from 'node:path';

const cli = process.argv[2];
const base = process.argv[3] ?? 'http://localhost:5188';
const outDir = path.resolve('docs/hci/accessibility/lighthouse');
fs.mkdirSync(outDir, { recursive: true });
const H = { 'content-type': 'application/json', 'x-ridedar-client': 'web' };

await fetch(`${base}/api/dev/reset`, { method: 'POST', headers: H });

async function session(portal, login, password) {
  const res = await fetch(`${base}/api/${portal}/auth/login`, { method: 'POST', headers: H, body: JSON.stringify({ login, password }) });
  if (!res.ok) throw new Error(`${portal} login failed`);
  return res.headers.getSetCookie().map((c) => c.split(';')[0]).join('; ');
}
const commuter = await session('commuter', 'commuter@ridedar.demo', 'commuter123');
const driver = await session('driver', 'DRV-014', 'driver123');
const admin = await session('admin', 'admin', 'admin123');

// Active waiting signal for the commuter (simulated location point on J-014's route, evaluation mode).
const state = await (await fetch(`${base}/api/commuter/state`, { headers: { cookie: commuter } })).json();
const j014 = state.snapshot.trips.find((t) => t.vehicleId === 'J-014' && t.lifecycle === 'in_transit');
const sent = await fetch(`${base}/api/commuter/waiting`, {
  method: 'POST',
  headers: { ...H, cookie: commuter },
  body: JSON.stringify({ tripId: j014.id, coordinates: [123.1605, 13.5795], accuracy: 20, source: 'simulated' }),
});
console.log('waiting signal for the bar:', sent.status);

const pages = [
  ['commuter-login', '/login', null, 'mobile'],
  ['commuter-register', '/register', null, 'mobile'],
  ['commuter-home-waiting-bar', '/app/home', commuter, 'mobile'],
  ['commuter-routes-waiting-bar', '/app/routes', commuter, 'mobile'],
  ['commuter-route-list', '/app/routes/san-fernando/outbound', commuter, 'mobile'],
  ['driver-login', '/driver/login', null, 'mobile'],
  ['driver-dashboard', '/driver/dashboard', driver, 'mobile'],
  ['admin-login', '/admin/login', null, 'desktop'],
  ['admin-dashboard', '/admin/dashboard', admin, 'desktop'],
  ['admin-active-trips', '/admin/active-trips', admin, 'desktop'],
  ['admin-jeepneys', '/admin/jeepneys', admin, 'desktop'],
  ['admin-jeepney-record', '/admin/jeepneys/J-014', admin, 'desktop'],
  ['admin-driver-profile', '/admin/drivers/DRV-014', admin, 'desktop'],
  ['admin-operators', '/admin/operators', admin, 'desktop'],
  ['admin-search', '/admin/search?q=DEMO-014', admin, 'desktop'],
];

const summary = [];
for (const [name, url, cookie, form] of pages) {
  const args = [
    cli,
    `${base}${url}`,
    '--only-categories=accessibility,best-practices',
    '--output=json',
    '--output=html',
    `--output-path=${path.join(outDir, name)}`,
    '--chrome-flags=--headless=new --no-first-run',
    '--quiet',
    ...(form === 'desktop' ? ['--preset=desktop'] : []),
    ...(cookie ? [`--extra-headers=${JSON.stringify({ Cookie: cookie })}`] : []),
  ];
  try {
    execFileSync(process.execPath, args, { stdio: 'pipe', timeout: 180_000 });
    const r = JSON.parse(fs.readFileSync(path.join(outDir, `${name}.report.json`), 'utf8'));
    const failed = Object.values(r.audits)
      .filter((a) => a.score !== null && a.score < 1 && r.categories.accessibility.auditRefs.some((ref) => ref.id === a.id && ref.weight > 0))
      .map((a) => a.id);
    const row = { name, url, form, accessibility: Math.round(r.categories.accessibility.score * 100), bestPractices: Math.round(r.categories['best-practices'].score * 100), failedA11yAudits: failed, finalUrl: r.finalDisplayedUrl };
    summary.push(row);
    console.log(`${name.padEnd(30)} a11y ${String(row.accessibility).padStart(3)}  best-practices ${String(row.bestPractices).padStart(3)}  ${failed.join(', ') || ''}  ${row.finalUrl !== `${base}${url}` ? `(landed on ${row.finalUrl})` : ''}`);
  } catch (e) {
    console.log(`${name.padEnd(30)} FAILED: ${String(e.message).split('\n')[0]}`);
    summary.push({ name, url, form, error: String(e.message).split('\n')[0] });
  }
}
// The reports echo the request headers: remove the session tokens before anything is shared.
for (const f of fs.readdirSync(outDir)) {
  const p = path.join(outDir, f);
  const s = fs.readFileSync(p, 'utf8');
  const t = s.replace(/(rd_(?:admin|commuter|driver)=)[^"]*/g, '$1REDACTED');
  if (t !== s) fs.writeFileSync(p, t);
}
fs.writeFileSync(path.join(outDir, 'summary.json'), JSON.stringify({ tool: 'Lighthouse', at: new Date().toISOString(), base, note: 'Development server (unminified); only accessibility and best-practices categories were run.', summary }, null, 2));
