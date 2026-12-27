import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';

const db = vi.hoisted(() => ({
  console: { findUnique: vi.fn() },
  waitlist: { create: vi.fn(), findFirst: vi.fn(), updateMany: vi.fn() },
  gameSession: { findFirst: vi.fn(), findUnique: vi.fn(), create: vi.fn(), updateMany: vi.fn() },
  booking: { findFirst: vi.fn() },
  order: { findUnique: vi.fn(), create: vi.fn() },
  snack: { findUnique: vi.fn() },
  $transaction: vi.fn(),
}));
vi.mock('@/lib/prisma', () => ({ default: db }));
vi.mock('@/lib/terminalAuth', () => ({
  isTerminalAuthorized: async (req: NextRequest) => req.headers.get('x-test-staff') === 'yes',
  hasTerminalSecret: () => false,
}));
vi.mock('@/backend/actions', () => ({
  getBaseHourlyRate: async () => 300,
  getExtraControllerRate: async () => 100,
  getLoyaltyRates: async () => ({ spendPerPoint: 10 }),
  recordLoyaltyTransaction: vi.fn(),
}));
import { POST } from '../src/app/api/terminal/route';

const request = (body: object, staff = true) => POST(new NextRequest('http://localhost/api/terminal', {
  method: 'POST',
  headers: staff ? { 'x-test-staff': 'yes' } : {},
  body: JSON.stringify(body),
}));

beforeEach(() => {
  vi.clearAllMocks();
  db.$transaction.mockImplementation(async (fn: (tx: typeof db) => unknown) => fn(db));
  db.console.findUnique.mockResolvedValue({ id: 'ps5' });
  db.gameSession.findUnique.mockResolvedValue(null);
  db.gameSession.findFirst.mockResolvedValue(null);
  db.booking.findFirst.mockResolvedValue(null);
  db.order.findUnique.mockResolvedValue(null);
});

describe('staff phone queue', () => {
  it('requires staff authorization', async () => {
    expect((await request({ action: 'WAITLIST_ADD', name: 'Aman', consoleId: 'ps5' }, false)).status).toBe(401);
  });

  it('rejects queue skipping and occupied stations', async () => {
    db.waitlist.findFirst.mockResolvedValue({ id: 'first', name: 'Aman' });
    expect((await request({ action: 'WAITLIST_START', id: 'second', consoleId: 'ps5', mutationId: 'm1' })).status).toBe(409);
    db.gameSession.findFirst.mockResolvedValue({ id: 'active' });
    expect((await request({ action: 'WAITLIST_START', id: 'first', consoleId: 'ps5', mutationId: 'm2' })).status).toBe(409);
    expect(db.gameSession.create).not.toHaveBeenCalled();
  });

  it('approves the first player once the station is clear', async () => {
    db.waitlist.findFirst.mockResolvedValue({ id: 'first', name: 'Aman' });
    db.waitlist.updateMany.mockResolvedValue({ count: 1 });
    db.gameSession.create.mockResolvedValue({ id: 'session', consoleId: 'ps5' });
    const response = await request({ action: 'WAITLIST_START', id: 'first', consoleId: 'ps5', mutationId: 'm3' });
    expect(response.status).toBe(200);
    expect(db.gameSession.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ guestName: 'Aman', billingType: 'POSTPAID', clientRef: 'm3', status: 'PAUSED', pausedRemainingSeconds: 86400 }),
    }));
  });

  it('calculates a mobile open tab from server rates and catalog prices', async () => {
    db.gameSession.findUnique.mockResolvedValue({
      id: 'session', status: 'ACTIVE', billingType: 'POSTPAID',
      startTime: new Date(Date.now() - 20 * 60 * 1000), userId: null,
      extraControllers: 1, addons:[{id:'coke',name:'Coke',price:150,type:'snack',quantity:1}], tabVersion:2, pausedMs:0, console: { hardwareTitle: 'PS5', hourlyRate: 300 },
    });
    db.snack.findUnique.mockResolvedValue({ name: 'Coke', price: 150 });
    db.gameSession.updateMany.mockResolvedValue({ count: 1 });
    db.order.create.mockResolvedValue({ id: 'order', totalAmount: 400 });
    expect((await request({action:'TAB_SETTLE',sessionId:'session',mutationId:'wrong',paymentMethod:'cash',version:2,quotedTotal:1})).status).toBe(409);
    expect(db.order.create).not.toHaveBeenCalled();
    const response = await request({
      action: 'MOBILE_SETTLE_POSTPAID', sessionId: 'session', snackId: 'coke',
      paymentMethod: 'cash', mutationId: 'settle-1', version:2, quotedTotal:400, totalAmount: 1,
    });
    expect(response.status).toBe(200);
    expect(db.order.create).toHaveBeenCalledWith(expect.objectContaining({
      data: expect.objectContaining({ totalAmount: 400 }),
    }));
  });
});

describe('staff timer controls', () => {
  const startTime = new Date('2026-01-01T10:00:00Z');
  const held = { id:'session', consoleId:'ps5', billingType:'POSTPAID', status:'PAUSED', startTime, pausedAt:startTime, pausedMs:0, pausedRemainingSeconds:86400 };
  it('blocks checkout and anonymous starts during setup', async () => {
    db.gameSession.findUnique.mockResolvedValue(held);
    expect((await request({ action:'TAB_SETTLE',sessionId:'session',mutationId:'sale',paymentMethod:'cash' })).status).toBe(409);
    expect((await request({ action:'RESUME',sessionId:'session' },false)).status).toBe(401);
    expect(db.order.create).not.toHaveBeenCalled();
  });
  it('starts postpaid billing at confirmation and rejects a simultaneous second start', async () => {
    db.gameSession.findFirst.mockResolvedValue(held);
    db.gameSession.updateMany.mockResolvedValueOnce({count:1}).mockResolvedValueOnce({count:0});
    const action = { action:'RESUME', sessionId:'session' };
    const before = Date.now();
    expect((await request(action)).status).toBe(200);
    const {data,where} = db.gameSession.updateMany.mock.calls[0][0];
    expect(where.status).toBe('PAUSED');
    expect(data.startTime.getTime()).toBeGreaterThanOrEqual(before);
    expect(data.pausedAt).toBeNull();
    expect((await request(action)).status).toBe(409);
  });
});
