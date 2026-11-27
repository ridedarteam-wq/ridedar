/**
 * Test H — scope: RideDar has no seat availability, capacity counters, reservations or booking.
 * Scans the application source (UI, rules, server). The only allowed mentions are the statement that
 * "I'm Waiting" is NOT a reservation, and the migration that removes old capacity data.
 */
import fs from 'node:fs';
import path from 'node:path';
import { describe, expect, it } from 'vitest';

function files(dir: string): string[] {
  return fs.readdirSync(dir, { withFileTypes: true }).flatMap((e) => {
    const p = path.join(dir, e.name);
    if (e.isDirectory()) return e.name === 'node_modules' || e.name === 'data' ? [] : files(p);
    return /\.(tsx?|css|html)$/.test(e.name) && !e.name.endsWith('.test.ts') ? [p] : [];
  });
}

describe('scope: no seat availability or reservation features', () => {
  it('has no seat, capacity, vacancy or booking terms in the source', () => {
    const offenders: string[] = [];
    for (const f of [...files('src'), ...files('server'), 'index.html']) {
      if (f.endsWith(path.join('data', 'migrations.ts'))) continue;
      fs.readFileSync(f, 'utf8')
        .split('\n')
        .forEach((line, i) => {
          if (/\b(seats?|capacity|vacan(t|cy)|book(ing|ed)?)\b/i.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
          if (/\breserv(e|ed|es|ing|ations?)\b/i.test(line) && !/not a reservation/i.test(line)) offenders.push(`${f}:${i + 1}: ${line.trim()}`);
        });
    }
    expect(offenders).toEqual([]);
  });
});
