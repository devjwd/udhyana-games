import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';
import { stationState } from '../src/lib/stationState';

describe('security baseline', () => {
  it('uses one station runtime state singleton', () => {
    stationState.activeStaffCalls.set('TEST', { stationName: 'Test', time: new Date() });
    expect(stationState.activeStaffCalls.has('TEST')).toBe(true);
  });

  it('keeps the environment example free of real-looking secrets', () => {
    const envExample = fs.readFileSync(path.join(process.cwd(), '.env.example'), 'utf8');
    expect(envExample).not.toContain('oC5fXS');
    expect(envExample).toContain('replace-with-a-random-secret');
    expect(envExample).toContain('POD_TOKEN');
  });

  it('does not expose a hardcoded staff PIN or bootstrap password', () => {
    const terminal = fs.readFileSync(path.join(process.cwd(), 'src/app/api/terminal/route.ts'), 'utf8');
    const makeAdmin = fs.readFileSync(path.join(process.cwd(), 'scripts/make-admin.mjs'), 'utf8');
    expect(terminal).not.toContain("STAFF_PIN");
    expect(terminal).not.toContain('1234');
    expect(makeAdmin).not.toContain('Admin#Initial2026');
  });
});
