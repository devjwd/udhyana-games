
import { beforeEach, describe, expect, it, vi } from 'vitest';
import { NextRequest } from 'next/server';
import { POST } from '../src/app/api/sync/route';

const { transaction, tx } = vi.hoisted(() => ({
  transaction: vi.fn(),
  tx: {
    gameSession: { findUnique: vi.fn(), create: vi.fn(), update: vi.fn() },
    order: { findUnique: vi.fn(), create: vi.fn() },
  },
}));

vi.mock('next-auth', () => ({
  getServerSession: vi.fn(async () => ({ user: { role: 'RECEPTIONIST' } })),
}));
vi.mock('@/lib/auth', () => ({ authOptions: {} }));
vi.mock('@/lib/prisma', () => ({ default: { $transaction: transaction } }));
vi.mock('@/backend/actions', () => ({
  getLoyaltyRates: vi.fn(),
  getBaseHourlyRate: vi.fn(),
  getExtraControllerRate: vi.fn(),
  recordLoyaltyTransaction: vi.fn(),
}));

const mutationId = 'mut_test';
const payload = {
  consoleId: 'station-1',
  sessionId: 'session-1',
  startTime: '2026-12-17T11:00:00.000Z',
  endTime: '2026-12-17T12:00:00.000Z',
  newEndTime: '2026-12-17T13:00:00.000Z',
  totalAmount: 500,
  additionalAmount: 500,
};

function replay(action: string) {
  return POST(new NextRequest('http://localhost/api/sync', {
    method: 'POST',
    body: JSON.stringify({ action, payload, mutationId }),
  }));
}

beforeEach(() => {
  vi.resetAllMocks();
  transaction.mockImplementation(async (write) => write(tx));
  tx.gameSession.findUnique.mockResolvedValue(null);
  tx.gameSession.create.mockResolvedValue({ id: 'session-1' });
  tx.gameSession.update.mockResolvedValue({ id: 'session-1' });
  tx.order.findUnique.mockResolvedValue(null);
  tx.order.create.mockResolvedValue({ id: 'order-1' });
});

describe('offline sales replay', () => {
  it('uses one database transaction for session and order writes', async () => {
    const response = await replay('START_SESSION');

    expect(response.status).toBe(200);
    expect(transaction).toHaveBeenCalledTimes(1);
    expect(tx.gameSession.create).toHaveBeenCalledOnce();
    expect(tx.order.create).toHaveBeenCalledOnce();
  });

  it('flags a legacy session whose matching order never committed', async () => {
    tx.gameSession.findUnique.mockResolvedValue({ id: 'session-1' });

    const response = await replay('START_SESSION');

    expect(response.status).toBe(409);
    expect(tx.order.findUnique).toHaveBeenCalledWith({ where: { clientRef: 'mut_test:order' } });
    expect(tx.gameSession.create).not.toHaveBeenCalled();
  });

  it('rejects an extension when its order write fails', async () => {
    tx.order.create.mockRejectedValue(new Error('Order write failed'));
    const logger = vi.spyOn(console, 'error').mockImplementation(() => {});

    try {
      const response = await replay('EXTEND_SESSION');

      expect(response.status).toBe(500);
      expect(transaction).toHaveBeenCalledTimes(1);
      expect(tx.gameSession.update).toHaveBeenCalledOnce();
      expect(tx.order.create).toHaveBeenCalledOnce();
    } finally {
      logger.mockRestore();
    }
  });
});

