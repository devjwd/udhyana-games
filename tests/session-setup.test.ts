import { describe, it, expect, vi } from 'vitest';
import { inSetup, setupHold, startClock } from '../src/lib/sessionSetup';
import { createScreenController } from '../electron/screen-mode';

describe('station setup', () => {
  const assigned = new Date('2026-01-01T10:00:00Z');
  const ready = new Date('2026-01-01T11:10:00Z');
  const hold = { startTime: assigned, pausedMs: 0, ...setupHold(assigned, new Date('2026-01-01T11:00:00Z')) };

  it('retains a full hour even after a 70 minute setup and a reload', () => {
    expect(inSetup(JSON.parse(JSON.stringify(hold)))).toBe(true);
    const active = startClock(hold, ready);
    expect(active.startTime).toEqual(ready);
    expect(active.endTime.toISOString()).toBe('2026-01-01T12:10:00.000Z');
    expect(active.pausedMs).toBe(0);
    expect(inSetup({ ...hold, ...active })).toBe(false);
    expect(() => startClock({ ...hold, ...active }, ready)).toThrow();
  });

  it('preserves original play start on a later ordinary resume', () => {
    const pause = { ...hold, pausedAt: new Date('2026-01-01T10:50:00Z'), pausedRemainingSeconds: 600 };
    expect(inSetup(pause)).toBe(false);
    const resumed = startClock(pause, ready);
    expect(resumed.startTime).toBeUndefined();
    expect(resumed.pausedMs).toBe(1200000);
    expect(resumed.endTime.toISOString()).toBe('2026-01-01T11:20:00.000Z');
  });

  it('switches HDMI once during setup and blacks out at expiry or checkout', async () => {
    const send = vi.fn(async () => ({ success: true }));
    const display = createScreenController(send);
    const tv = { stationId: 'desk1', tvBrand: 'LG', ip: '192.168.1.8' };
    await display(tv, null);
    await display(tv, hold);
    await display(tv, hold);
    const active = startClock(hold, ready);
    await display(tv, active, ready.getTime());
    await display(tv, active, active.endTime.getTime());
    await display(tv, { billingType: 'POSTPAID' });
    await display(tv, null);
    expect(send.mock.calls).toEqual(['screenOff','screenOn','switchHdmi','screenOff','screenOn','switchHdmi','screenOff'].map(action => ['desk1',action]));
  });
});
