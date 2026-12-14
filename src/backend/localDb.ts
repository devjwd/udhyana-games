import fs from 'fs';
import path from 'path';
import prisma from '../lib/prisma';

const LOCAL_DB_DIR = path.join(process.cwd(), 'local_database');
const TERMINAL_STATE_PATH = path.join(LOCAL_DB_DIR, 'terminal_state.json');
const OFFLINE_QUEUE_PATH = path.join(LOCAL_DB_DIR, 'offline_sync_queue.json');
const LOCAL_MIRROR_PATH = path.join(LOCAL_DB_DIR, 'udhyana_local.json');
let localDbWriteQueue: Promise<void> = Promise.resolve();

function persistJsonAtomic(filePath: string, data: unknown): boolean {
  if (process.env.VERCEL) {
    console.error('[LocalDB] Filesystem persistence is unavailable on Vercel.');
    return false;
  }
  const write = () => {
    fs.mkdirSync(path.dirname(filePath), { recursive: true });
    const tempPath = `${filePath}.${process.pid}.tmp`;
    fs.writeFileSync(tempPath, JSON.stringify(data, null, 2), 'utf-8');
    fs.renameSync(tempPath, filePath);
  };
  localDbWriteQueue = localDbWriteQueue.then(write, write);
  return true;
}

// Ensure local directory and files exist
function ensureFilesExist() {
  if (!fs.existsSync(LOCAL_DB_DIR)) {
    fs.mkdirSync(LOCAL_DB_DIR, { recursive: true });
  }
  if (!fs.existsSync(OFFLINE_QUEUE_PATH)) {
    persistJsonAtomic(OFFLINE_QUEUE_PATH, []);
  }
  if (!fs.existsSync(TERMINAL_STATE_PATH)) {
    persistJsonAtomic(TERMINAL_STATE_PATH, {
      lastSyncedAt: null,
      consoles: [],
      snacks: [],
      activeSessions: {},
      waitlist: [],
      pricing: { baseRate: 300, extraControllerRate: 100 }
    });
  }
}

export type OfflineAction = {
  id: string;
  type:
    | 'session_start'
    | 'session_end'
    | 'order_create'
    | 'snack_sale'
    | 'add_time'
    | 'customer_create'
    | 'session_action'
    | 'settle_postpaid'
    | 'CHECKOUT';
  payload: Record<string, unknown>;
  timestamp: string;
};

// 1. Read Terminal State from local_database
export function getLocalTerminalState(): Record<string, unknown> | null {
  ensureFilesExist();
  try {
    const raw = fs.readFileSync(TERMINAL_STATE_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[LocalDB] Failed to read terminal_state.json:', err);
    return null;
  }
}

// 2. Save Terminal State to local_database
export function saveLocalTerminalState(data: Record<string, unknown>): boolean {
  ensureFilesExist();
  try {
    return persistJsonAtomic(TERMINAL_STATE_PATH, data);
  } catch (err) {
    console.error('[LocalDB] Failed to save terminal_state.json:', err);
    return false;
  }
}

// 3. Read Offline Sync Queue
export function getOfflineQueue(): OfflineAction[] {
  ensureFilesExist();
  try {
    const raw = fs.readFileSync(OFFLINE_QUEUE_PATH, 'utf-8');
    return JSON.parse(raw);
  } catch (err) {
    console.error('[LocalDB] Failed to read offline_sync_queue.json:', err);
    return [];
  }
}

// 4. Enqueue an offline action
export function enqueueOfflineAction(type: OfflineAction['type'], payload: Record<string, unknown>): OfflineAction {
  ensureFilesExist();
  const queue = getOfflineQueue();
  const action: OfflineAction = {
    id: `off_${Date.now()}_${Math.random().toString(36).substring(2, 7)}`,
    type,
    payload,
    timestamp: new Date().toISOString()
  };

  queue.push(action);
  persistJsonAtomic(OFFLINE_QUEUE_PATH, queue);
  console.log(`[LocalDB] Enqueued offline action: ${type} (${action.id})`);
  return action;
}

// 5. Drain and sync all offline actions to Supabase cloud
export async function drainOfflineQueue(): Promise<{ processed: number; errors: number }> {
  ensureFilesExist();
  const queue = getOfflineQueue();
  if (queue.length === 0) return { processed: 0, errors: 0 };

  console.log(`[LocalDB] Starting offline sync flush: ${queue.length} pending items...`);
  let processed = 0;
  let errors = 0;
  const remainingQueue: OfflineAction[] = [];

  for (const action of queue) {
    try {
      if (action.type === 'session_start') {
        const payload = action.payload as {
          consoleId: string;
          userId?: string | null;
          guestName?: string | null;
          startTime: string | number;
          endTime: string | number;
          totalPaid?: number;
          paymentMethod?: string;
        };
        const { consoleId, userId, guestName, startTime, endTime, totalPaid, paymentMethod } = payload;
        const replayed = await prisma.gameSession.findUnique({ where: { clientRef: action.id } });
        if (replayed) {
          processed++;
          continue;
        }
        await prisma.gameSession.create({
          data: {
            clientRef: action.id,
            consoleId,
            userId: userId || null,
            guestName: guestName || null,
            startTime: new Date(startTime),
            endTime: new Date(endTime),
            status: 'ACTIVE'
          }
        });

        if (totalPaid && totalPaid > 0) {
          await prisma.order.create({
            data: {
              clientRef: `${action.id}:order`,
              userId: userId || null,
              totalAmount: totalPaid,
              paymentMethod: paymentMethod || 'cash',
              createdAt: new Date(startTime),
              items: {
                create: [{
                  name: `Session: ${guestName || 'Player'} (${consoleId})`,
                  price: totalPaid,
                  type: 'session',
                  quantity: 1
                }]
              }
            }
          });
        }
      } else if (action.type === 'session_end') {
        const payload = action.payload as { consoleId: string; endedAt?: string | number };
        const { consoleId, endedAt } = payload;
        await prisma.gameSession.updateMany({
          where: { consoleId, status: { in: ['ACTIVE', 'PAUSED'] } },
          data: { status: 'COMPLETED', checkedOutAt: new Date(endedAt || Date.now()) }
        });
      } else if (action.type === 'order_create' || action.type === 'snack_sale') {
        const payload = action.payload as {
          userId?: string;
          totalAmount?: number | string;
          paymentMethod?: string;
          createdAt?: string;
          items?: Array<{ name?: string; price?: number | string; quantity?: number; type?: string }>;
        };
        const { userId, totalAmount, paymentMethod, items, createdAt } = payload;
        await prisma.order.create({
          data: {
            userId: userId || null,
            totalAmount: Number(totalAmount) || 0,
            paymentMethod: paymentMethod || 'cash',
            createdAt: new Date(createdAt || Date.now()),
            items: {
              create: (items || []).map((it) => ({
                name: it.name || 'Order Item',
                price: Number(it.price) || 0,
                quantity: Number(it.quantity) || 1,
                type: it.type || 'snack'
              }))
            }
          }
        });
      } else if (action.type === 'add_time') {
        const payload = action.payload as { consoleId: string; additionalSeconds: number };
        const { consoleId, additionalSeconds } = payload;
        const active = await prisma.gameSession.findFirst({
          where: { consoleId, status: { in: ['ACTIVE', 'PAUSED'] } }
        });
        if (active) {
          const newEndTime = new Date(active.endTime.getTime() + (Number(additionalSeconds) || 0) * 1000);
          await prisma.gameSession.update({
            where: { id: active.id },
            data: { endTime: newEndTime }
          });
        }
      } else if (action.type === 'session_action') {
        const payload = action.payload as {
          action?: 'PAUSE' | 'RESUME';
          consoleId: string;
          remainingSeconds?: number;
        };
        if (payload.action === 'PAUSE') {
          await prisma.gameSession.updateMany({
            where: { consoleId: payload.consoleId, status: 'ACTIVE' },
            data: { status: 'PAUSED', pausedRemainingSeconds: Number(payload.remainingSeconds) || 60 }
          });
        } else if (payload.action === 'RESUME') {
          const active = await prisma.gameSession.findFirst({
            where: { consoleId: payload.consoleId, status: 'PAUSED' }
          });
          if (active) {
            const seconds = active.pausedRemainingSeconds || 60;
            await prisma.gameSession.update({
              where: { id: active.id },
              data: { status: 'ACTIVE', endTime: new Date(Date.now() + seconds * 1000), pausedRemainingSeconds: 0 }
            });
          }
        }
      } else if (action.type === 'settle_postpaid') {
        const payload = action.payload as {
          sessionId?: string;
          consoleId?: string;
          totalAmount?: number | string;
          paymentMethod?: string;
          items?: Array<{ name?: string; price?: number | string; quantity?: number; type?: string }>;
        };
        const replayedOrder = await prisma.order.findUnique({ where: { clientRef: action.id } });
        if (replayedOrder) {
          processed++;
          continue;
        }
        await prisma.$transaction(async (tx) => {
          const session = await tx.gameSession.findFirst({
            where: {
              ...(payload.sessionId ? { id: payload.sessionId } : {}),
              ...(payload.consoleId ? { consoleId: payload.consoleId } : {}),
              status: { in: ['ACTIVE', 'PAUSED'] }
            }
          });
          if (!session) throw new Error('Postpaid session not found.');
          await tx.gameSession.update({
            where: { id: session.id },
            data: { status: 'COMPLETED', checkedOutAt: new Date(), endTime: new Date() }
          });
          await tx.order.create({
            data: {
              clientRef: action.id,
              userId: session.userId,
              totalAmount: Number(payload.totalAmount) || 0,
              paymentMethod: payload.paymentMethod || 'cash',
              status: 'COMPLETED',
              items: {
                create: (payload.items || []).map((item) => ({
                  name: item.name || 'Session Charge',
                  price: Number(item.price) || 0,
                  quantity: Number(item.quantity) || 1,
                  type: item.type || 'session'
                }))
              }
            }
          });
        });
      }
      processed++;
    } catch (err) {
      console.error(`[LocalDB] Error syncing action ${action.id} (${action.type}):`, err);
      errors++;
      remainingQueue.push(action);
    }
  }

  persistJsonAtomic(OFFLINE_QUEUE_PATH, remainingQueue);
  console.log(`[LocalDB] Sync complete: ${processed} synced, ${errors} remaining in queue.`);
  return { processed, errors };
}

// 6. Complete bi-directional sync (Flush offline queue + Pull cloud updates into local_database)
export async function syncLocalWithCloud(): Promise<{
  success: boolean;
  cloudConnected: boolean;
  offlineQueueCount: number;
  processedCount: number;
  lastSyncedAt: string;
}> {
  ensureFilesExist();
  const queueBefore = getOfflineQueue();

  try {
    // Test cloud connection
    await prisma.$queryRaw`SELECT 1`;

    // 1. Drain offline queue
    const { processed } = await drainOfflineQueue();

    // 2. Fetch fresh live state from Supabase
    const [consoles, snacks, activeSessions, pricingSettings] = await Promise.all([
      prisma.console.findMany({
        include: {
          games: {
            include: { game: true }
          }
        }
      }),
      prisma.snack.findMany({ orderBy: { price: 'asc' } }),
      prisma.gameSession.findMany({
        where: {
          status: { in: ['ACTIVE', 'PAUSED'] },
        },
        include: { console: true }
      }),
      prisma.settings.findMany({
        where: { key: { in: ['baseHourlyRate', 'extraControllerRate'] } }
      })
    ]);

    const formattedConsoles = consoles.map((c) => ({
      id: c.id,
      name: c.hardwareTitle,
      type: c.hardwareSlug || c.hardwareTitle,
      rate: c.hourlyRate || 300,
      games: (c.games || []).map((g) => g.game.name)
    }));

    const activeSessionsMap: Record<string, unknown> = {};
    activeSessions.forEach((s) => {
      activeSessionsMap[s.consoleId] = {
        sessionId: s.id,
        playerName: s.guestName || 'Player',
        startTime: s.startTime.getTime(),
        endTime: s.endTime.getTime(),
        isPaused: s.status === 'PAUSED',
        pausedRemainingMs: (s.pausedRemainingSeconds || 0) * 1000
      };
    });

    const baseRateSetting = pricingSettings.find((p) => p.key === 'baseHourlyRate');
    const extraCtrlSetting = pricingSettings.find((p) => p.key === 'extraControllerRate');

    const syncedSnapshot = {
      lastSyncedAt: new Date().toISOString(),
      cloudConnected: true,
      consoles: formattedConsoles,
      snacks: snacks.map((s) => ({ id: s.id, name: s.name, price: s.price, icon: s.icon || '🍿' })),
      activeSessions: activeSessionsMap,
      pricing: {
        baseRate: baseRateSetting ? Number(baseRateSetting.value) : 300,
        extraControllerRate: extraCtrlSetting ? Number(extraCtrlSetting.value) : 100
      }
    };

    // Save to local files
    saveLocalTerminalState(syncedSnapshot);
    persistJsonAtomic(LOCAL_MIRROR_PATH, syncedSnapshot);

    return {
      success: true,
      cloudConnected: true,
      offlineQueueCount: getOfflineQueue().length,
      processedCount: processed,
      lastSyncedAt: syncedSnapshot.lastSyncedAt
    };
  } catch (err) {
    console.warn('[LocalDB] Cloud Supabase unreachable, operating in offline mode with local_database/ files:', err);
    return {
      success: true,
      cloudConnected: false,
      offlineQueueCount: queueBefore.length,
      processedCount: 0,
      lastSyncedAt: new Date().toISOString()
    };
  }
}
