import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import {
  recordLoyaltyTransaction,
  getLoyaltyRates,
  getBaseHourlyRate,
  getExtraControllerRate,
} from '@/backend/actions';
import { isTerminalAuthorized } from '@/lib/terminalAuth';

// GET: Live data query & member search
export async function GET(req: NextRequest) {
  if (!(await isTerminalAuthorized(req))) {
    return NextResponse.json({ success: false, error: 'Unauthorized terminal access.' }, { status: 401 });
  }

  const { searchParams } = new URL(req.url);
  const action = searchParams.get('action') || 'catalog-and-live';

  try {
    // 1. Search Members by Name, Username, or Phone
    if (action === 'members') {
      const query = (searchParams.get('q') || '').trim();
      if (!query) {
        return NextResponse.json({ success: true, members: [] });
      }

      const members = await prisma.user.findMany({
        where: {
          OR: [
            { username: { contains: query, mode: 'insensitive' } },
            { fullName: { contains: query, mode: 'insensitive' } },
            { phone: { contains: query } },
          ],
        },
        select: {
          id: true,
          username: true,
          fullName: true,
          phone: true,
          rank: true,
          loyaltyPoints: true,
          playtimeHours: true,
          sessionsCount: true,
        },
        take: 10,
        orderBy: { loyaltyPoints: 'desc' },
      });

      return NextResponse.json({ success: true, members });
    }

    // 2. Fetch Catalog, Rates, and Live Dashboard State
    if (action === 'catalog-and-live') {
      const now = new Date();
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);

      const [consoles, snacks, activeSessions, bookings, baseRateSetting, extraRateSetting] = await Promise.all([
        prisma.console.findMany({
          include: { games: { include: { game: true } } },
          orderBy: { id: 'asc' },
        }),
        prisma.snack.findMany({ orderBy: { name: 'asc' } }),
        prisma.gameSession.findMany({
          where: {
            status: { in: ['ACTIVE', 'PAUSED'] },
          },
          include: {
            user: { select: { id: true, username: true, fullName: true, phone: true, rank: true, loyaltyPoints: true } },
            console: { select: { id: true, hardwareTitle: true } },
          },
          orderBy: { endTime: 'asc' },
        }),
        prisma.booking.findMany({
          where: {
            status: 'CONFIRMED',
            startTime: { gte: startOfDay },
          },
          include: {
            user: { select: { id: true, username: true, fullName: true, phone: true, rank: true } },
            console: { select: { id: true, hardwareTitle: true } },
          },
          orderBy: { startTime: 'asc' },
        }),
        prisma.settings.findUnique({ where: { key: 'baseHourlyRate' } }),
        prisma.settings.findUnique({ where: { key: 'extraControllerRate' } }),
      ]);

      const baseRate = baseRateSetting ? parseInt(baseRateSetting.value, 10) : 300;
      const extraControllerRate = extraRateSetting ? parseInt(extraRateSetting.value, 10) : 100;

      return NextResponse.json({
        success: true,
        timestamp: new Date().toISOString(),
        baseRate,
        extraControllerRate,
        consoles: consoles.map((c) => ({
          id: c.id,
          name: c.hardwareTitle,
          type: c.hardwareSlug || c.hardwareTitle,
          rate: c.hourlyRate,
          games: c.games.map((g) => g.game.name),
        })),
        snacks: snacks.map((s) => ({
          id: s.id,
          name: s.name,
          price: s.price,
        })),
        activeSessions: activeSessions.map((s) => ({
          id: s.id,
          consoleId: s.consoleId,
          playerName: s.guestName || s.user?.fullName || s.user?.username || 'Guest',
          phone: s.user?.phone || null,
          userId: s.userId || null,
          startTime: s.startTime.toISOString(),
          endTime: s.endTime.toISOString(),
          status: s.status,
          pausedRemainingSeconds: s.pausedRemainingSeconds || 0,
          billingType: s.billingType || 'PREPAID',
          extraControllers: s.extraControllers || 0,
        })),
        upcomingBookings: bookings.map((b) => ({
          id: b.id,
          consoleId: b.consoleId,
          consoleName: b.console.hardwareTitle,
          playerName: b.guestName || b.user?.fullName || b.user?.username || 'Reserved Player',
          phone: b.guestPhone || b.user?.phone || null,
          startTime: b.startTime.toISOString(),
          endTime: b.endTime.toISOString(),
        })),
      });
    }

    // 3. Fetch History of Completed Sessions & Recent Orders for Today
    if (action === 'history') {
      const now = new Date();
      const startOfDay = new Date(now);
      startOfDay.setHours(0, 0, 0, 0);

      const [completedSessions, todayOrders] = await Promise.all([
        prisma.gameSession.findMany({
          where: {
            status: 'COMPLETED',
            OR: [
              { checkedOutAt: { gte: startOfDay } },
              { endTime: { gte: startOfDay } }
            ]
          },
          include: {
            console: { select: { id: true, hardwareTitle: true } },
            user: { select: { id: true, username: true, fullName: true, phone: true } }
          },
          orderBy: { checkedOutAt: 'desc' },
          take: 50,
        }),
        prisma.order.findMany({
          where: {
            createdAt: { gte: startOfDay },
            status: 'COMPLETED'
          },
          include: {
            items: true,
            user: { select: { id: true, username: true, fullName: true } }
          },
          orderBy: { createdAt: 'desc' },
          take: 50,
        })
      ]);

      const totalRevenue = todayOrders.reduce((acc, ord) => acc + (ord.totalAmount || 0), 0);

      return NextResponse.json({
        success: true,
        totalRevenue,
        completedCount: completedSessions.length,
        completedSessions: completedSessions.map(s => ({
          id: s.id,
          consoleId: s.consoleId,
          consoleName: s.console?.hardwareTitle || s.consoleId,
          playerName: s.guestName || s.user?.fullName || s.user?.username || 'Guest',
          billingType: s.billingType || 'PREPAID',
          startTime: s.startTime.toISOString(),
          endTime: s.endTime.toISOString(),
          checkedOutAt: s.checkedOutAt ? s.checkedOutAt.toISOString() : s.endTime.toISOString(),
        })),
        recentOrders: todayOrders.map(o => ({
          id: o.id,
          totalAmount: o.totalAmount,
          paymentMethod: o.paymentMethod,
          createdAt: o.createdAt.toISOString(),
          customerName: o.user?.fullName || o.user?.username || 'Walk-in Guest',
          items: o.items.map(it => ({ name: it.name, price: it.price, quantity: it.quantity }))
        }))
      });
    }

    return NextResponse.json({ success: false, error: 'Unknown action parameter.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal terminal query error';
    console.error('[API /api/terminal GET Error]', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

// POST: POS Checkout, Session Control, and Profile Loyalty Sync
export async function POST(req: NextRequest) {
  if (!(await isTerminalAuthorized(req))) {
    return NextResponse.json({ success: false, error: 'Unauthorized terminal access.' }, { status: 401 });
  }

  try {
    const body = await req.json();
    const { action } = body;
    const allowedActions = new Set([
      'CHECKOUT',
      'EXTEND',
      'PAUSE',
      'RESUME',
      'END',
      'TRANSFER',
      'START_POSTPAID',
      'SETTLE_POSTPAID',
    ]);
    if (!action || !allowedActions.has(action) || !body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid terminal action or payload.' }, { status: 400 });
    }

    // A. POS Checkout with Cloud Profile & Points Awarding
    if (action === 'CHECKOUT') {
      const {
        cartItems,
        paymentMethod = 'cash',
        sessionData = [],
        walkInName,
        walkInPhone,
        userId: providedUserId,
        discountPercent = 0,
        mutationId,
      } = body;

      const clampedDiscount = Math.min(100, Math.max(0, Number(discountPercent) || 0));

      if (mutationId) {
        const replayedOrder = await prisma.order.findUnique({ where: { clientRef: String(mutationId) } });
        if (replayedOrder) {
          return NextResponse.json({ success: true, mutationId, replayed: true, order: replayedOrder });
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        let userId = providedUserId;

        // Auto-match user if not explicitly passed by ID
        if (!userId && walkInName && walkInName.trim()) {
          const cleanName = walkInName.trim();
          const matched = await tx.user.findFirst({
            where: {
              OR: [
                { username: { equals: cleanName, mode: 'insensitive' } },
                { fullName: { equals: cleanName, mode: 'insensitive' } },
                ...(walkInPhone?.trim() ? [{ phone: walkInPhone.trim() }] : []),
              ],
            },
            select: { id: true },
          });
          if (matched) userId = matched.id;
        }

        const now = new Date();

        // 0. Expire finished non-postpaid sessions & check for station conflicts
        await tx.gameSession.updateMany({
          where: {
            status: 'ACTIVE',
            billingType: { not: 'POSTPAID' },
            endTime: { lte: now },
          },
          data: { status: 'COMPLETED', checkedOutAt: now },
        });

        if (sessionData.length > 0) {
          const consoleIds = sessionData.map((s: { consoleId: string }) => String(s.consoleId));
          const maxDuration = Math.max(...sessionData.map((s: { durationSeconds?: number; durationHours?: number }) => Number(s.durationSeconds) || (Number(s.durationHours) * 3600) || 3600));
          const maxEndTime = new Date(now.getTime() + maxDuration * 1000);

          const [occupiedSessions, overlappingBookings] = await Promise.all([
            tx.gameSession.findMany({
              where: {
                consoleId: { in: consoleIds },
                status: { in: ['ACTIVE', 'PAUSED'] },
                OR: [{ endTime: { gt: now } }, { billingType: 'POSTPAID' }],
              },
              select: { consoleId: true, endTime: true },
            }),
            tx.booking.findMany({
              where: {
                consoleId: { in: consoleIds },
                status: 'CONFIRMED',
                startTime: { lt: maxEndTime },
                endTime: { gt: now },
              },
              select: { consoleId: true, startTime: true },
            }),
          ]);

          if (occupiedSessions.length > 0) {
            throw new Error(`Station ${occupiedSessions[0].consoleId} is currently occupied.`);
          }
          if (overlappingBookings.length > 0) {
            throw new Error(`Station ${overlappingBookings[0].consoleId} has an overlapping confirmed booking.`);
          }
        }

        // 1. Reprice Order & Line Items on the server
        const baseRate = await getBaseHourlyRate();
        const extraControllerRate = await getExtraControllerRate();
        let sessionIndex = 0;
        const serverItems: Array<{ name: string; price: number; type: string; quantity: number }> = [];

        for (const item of cartItems || []) {
          const quantity = Number(item.quantity || 1);
          if (!Number.isInteger(quantity) || quantity <= 0) {
            throw new Error('Item quantity must be a positive integer.');
          }
          if (item.type === 'snack') {
            const snack = item.id
              ? await tx.snack.findUnique({ where: { id: String(item.id) } })
              : await tx.snack.findFirst({ where: { name: String(item.name) } });
            if (!snack) throw new Error('Unknown snack item.');
            serverItems.push({
              name: snack.name,
              price: Math.round(snack.price * 100) / 100,
              type: 'snack',
              quantity,
            });
          } else if (item.type === 'session') {
            const sessionDataItem = sessionData[sessionIndex++];
            if (!sessionDataItem) throw new Error('Unknown session item.');
            const console = await tx.console.findUnique({ where: { id: String(sessionDataItem.consoleId) } });
            if (!console) throw new Error('Unknown console item.');
            const durationSeconds = Number(sessionDataItem.durationSeconds) ||
              (Number(sessionDataItem.durationHours) * 3600) || 3600;
            const price = (
              (console.hourlyRate ?? baseRate) * (durationSeconds / 3600) +
              extraControllerRate * (Number(sessionDataItem.extraControllers) || 0)
            );
            serverItems.push({
              name: item.name,
              price: Math.round(price * 100) / 100,
              type: 'session',
              quantity: 1,
            });
          } else {
            throw new Error('Unknown order item type.');
          }
        }

        const calculatedSum = Math.round(serverItems.reduce(
          (sum, item) => sum + item.price * item.quantity,
          0
        ) * 100) / 100;
        const discountAmount = Math.round(calculatedSum * (clampedDiscount / 100));
        const finalAmount = Math.max(0, Math.round((calculatedSum - discountAmount) * 100) / 100);

        const order = await tx.order.create({
          data: {
            clientRef: mutationId ? String(mutationId) : null,
            userId: userId || null,
            totalAmount: finalAmount,
            paymentMethod,
            status: 'COMPLETED',
            items: { create: serverItems },
          },
        });

        // 2. Create Active Game Sessions in PostgreSQL
        const createdSessions: Array<{ id: string; consoleId: string; endTime: Date }> = [];
        for (const [index, s] of sessionData.entries()) {
          const durationSeconds = Number(s.durationSeconds) || (Number(s.durationHours) * 3600) || 3600;
          const endTime = new Date(now.getTime() + durationSeconds * 1000);

          const newSession = await tx.gameSession.create({
            data: {
              clientRef: mutationId ? `${mutationId}:${index}` : null,
              userId: userId || null,
              guestName: s.playerName || walkInName || 'Guest',
              consoleId: s.consoleId,
              startTime: now,
              endTime,
              status: 'ACTIVE',
              pausedRemainingSeconds: 0,
            },
          });
          createdSessions.push({ id: newSession.id, consoleId: newSession.consoleId, endTime });
        }

        // 3. Award Loyalty Points & Update Player Profile in Real-Time
        let updatedProfile: { loyaltyPoints: number; rank: string; playtimeHours: number } | null = null;
        if (userId) {
          const { spendPerPoint } = await getLoyaltyRates();
          const pointsEarned = Math.floor(finalAmount / spendPerPoint);
          const hoursAdded = sessionData.length > 0
            ? Math.max(1, Math.round(sessionData.reduce((acc: number, s: { durationHours?: number; durationSeconds?: number }) => acc + (s.durationHours || (s.durationSeconds ? s.durationSeconds / 3600 : 1)), 0)))
            : 0;

          const updatedUser = await tx.user.update({
            where: { id: userId },
            data: {
              sessionsCount: { increment: sessionData.length },
              playtimeHours: { increment: hoursAdded },
            },
          });

          let newBalance = updatedUser.loyaltyPoints || 0;
          let newRank = updatedUser.rank || 'Rookie';

          if (pointsEarned > 0) {
            const loyaltyRes = await recordLoyaltyTransaction(tx, {
              userId,
              amount: pointsEarned,
              type: 'EARNED_SPEND',
              description: `Terminal Checkout (+${pointsEarned} XP)`,
              orderId: order.id,
            });
            newBalance = loyaltyRes.newBalance;
            newRank = loyaltyRes.newRank;
          }

          updatedProfile = {
            loyaltyPoints: newBalance,
            rank: newRank,
            playtimeHours: updatedUser.playtimeHours,
          };
        }

        return {
          orderId: order.id,
          totalAmount: finalAmount,
          createdSessions,
          updatedProfile,
        };
      });

      return NextResponse.json({ success: true, ...result });
    }

    // B. Session Extension
    if (action === 'EXTEND') {
      const { sessionId, consoleId, addedSeconds, addedPrice, paymentMethod = 'cash', playerName, mutationId } = body;

      if (mutationId) {
        const replayedOrder = await prisma.order.findUnique({
          where: { clientRef: String(mutationId) },
        });
        if (replayedOrder) {
          return NextResponse.json({ success: true, mutationId, replayed: true, orderId: replayedOrder.id });
        }
      }

      const result = await prisma.$transaction(async (tx) => {
        const session = await tx.gameSession.findFirst({
          where: {
            OR: [
              ...(sessionId ? [{ id: sessionId }] : []),
              ...(consoleId ? [{ consoleId, status: { in: ['ACTIVE', 'PAUSED'] } }] : []),
            ],
          },
        });

        if (!session) throw new Error('Session not found to extend.');

        const addedMs = Number(addedSeconds) * 1000;
        const now = Date.now();
        let newEndTime: Date;

        if (session.status === 'PAUSED') {
          await tx.gameSession.update({
            where: { id: session.id },
            data: {
              pausedRemainingSeconds: (session.pausedRemainingSeconds || 0) + Number(addedSeconds),
            },
          });
          newEndTime = session.endTime;
        } else {
          const baseMs = session.endTime.getTime() < now ? now : session.endTime.getTime();
          newEndTime = new Date(baseMs + addedMs);
          await tx.gameSession.update({
            where: { id: session.id },
            data: { endTime: newEndTime },
          });
        }

        // Record Extension Order
        let orderId = '';
        if (addedPrice && addedPrice > 0) {
          const order = await tx.order.create({
            data: {
              clientRef: mutationId ? String(mutationId) : null,
              userId: session.userId || null,
              totalAmount: addedPrice,
              paymentMethod,
              status: 'COMPLETED',
              items: {
                create: [
                  {
                    name: `Time Extension (+${Math.round(addedSeconds / 60)}m) - ${session.consoleId} (${playerName || 'Player'})`,
                    price: addedPrice,
                    type: 'session',
                    quantity: 1,
                  },
                ],
              },
            },
          });
          orderId = order.id;

          // Award loyalty points if registered member
          if (session.userId) {
            const { spendPerPoint } = await getLoyaltyRates();
            const pointsEarned = Math.floor(addedPrice / spendPerPoint);
            if (pointsEarned > 0) {
              await recordLoyaltyTransaction(tx, {
                userId: session.userId,
                amount: pointsEarned,
                type: 'EARNED_SPEND',
                description: `Terminal Extension (+${pointsEarned} XP)`,
                orderId: order.id,
              });
            }
          }
        }

        return { sessionId: session.id, newEndTime: newEndTime.toISOString(), orderId };
      });

      return NextResponse.json({ success: true, ...result });
    }

    // C. Pause & Resume Session
    if (action === 'PAUSE') {
      const { sessionId, consoleId, remainingSeconds } = body;
      const session = await prisma.gameSession.findFirst({
        where: {
          OR: [
            ...(sessionId ? [{ id: sessionId }] : []),
            ...(consoleId ? [{ consoleId, status: 'ACTIVE' }] : []),
          ],
        },
      });

      if (!session) throw new Error('Active session not found to pause.');

      const validRem = Math.max(
        1,
        remainingSeconds ? Number(remainingSeconds) : Math.floor((session.endTime.getTime() - Date.now()) / 1000)
      );

      await prisma.gameSession.update({
        where: { id: session.id },
        data: { status: 'PAUSED', pausedRemainingSeconds: validRem },
      });

      return NextResponse.json({ success: true, sessionId: session.id, pausedRemainingSeconds: validRem });
    }

    if (action === 'RESUME') {
      const { sessionId, consoleId } = body;
      const session = await prisma.gameSession.findFirst({
        where: {
          OR: [
            ...(sessionId ? [{ id: sessionId }] : []),
            ...(consoleId ? [{ consoleId, status: 'PAUSED' }] : []),
          ],
        },
      });

      if (!session) throw new Error('Paused session not found to resume.');

      const secToUse = session.pausedRemainingSeconds && session.pausedRemainingSeconds > 0 ? session.pausedRemainingSeconds : 60;
      const newEndTime = new Date(Date.now() + secToUse * 1000);

      await prisma.gameSession.update({
        where: { id: session.id },
        data: { status: 'ACTIVE', endTime: newEndTime, pausedRemainingSeconds: 0 },
      });

      return NextResponse.json({ success: true, sessionId: session.id, newEndTime: newEndTime.toISOString() });
    }

    // D. End Session Early
    if (action === 'END') {
      const { sessionId, consoleId } = body;
      const session = await prisma.gameSession.findFirst({
        where: {
          OR: [
            ...(sessionId ? [{ id: sessionId }] : []),
            ...(consoleId ? [{ consoleId, status: { in: ['ACTIVE', 'PAUSED'] } }] : []),
          ],
        },
      });

      if (!session) throw new Error('Session not found to end.');

      await prisma.gameSession.update({
        where: { id: session.id },
        data: { status: 'COMPLETED', checkedOutAt: new Date() },
      });

      return NextResponse.json({ success: true, sessionId: session.id });
    }

    // D2. Transfer Session to Another Station
    if (action === 'TRANSFER') {
      const { sessionId, fromConsoleId, toConsoleId } = body;
      if (!toConsoleId) {
        return NextResponse.json({ success: false, error: 'Destination consoleId is required.' }, { status: 400 });
      }

      const result = await prisma.$transaction(async (tx) => {
        const now = new Date();
        const sourceSession = await tx.gameSession.findFirst({
          where: {
            OR: [
              ...(sessionId ? [{ id: String(sessionId) }] : []),
              ...(fromConsoleId ? [{ consoleId: String(fromConsoleId), status: { in: ['ACTIVE', 'PAUSED'] } }] : []),
            ],
          },
        });
        if (!sourceSession) throw new Error('Active session not found to transfer.');

        const destConsole = await tx.console.findUnique({ where: { id: String(toConsoleId) } });
        if (!destConsole) throw new Error('Destination station not found.');

        const destOccupied = await tx.gameSession.findFirst({
          where: {
            consoleId: String(toConsoleId),
            status: { in: ['ACTIVE', 'PAUSED'] },
            OR: [{ endTime: { gt: now } }, { billingType: 'POSTPAID' }],
          },
        });
        if (destOccupied) throw new Error('Destination station is already occupied.');

        const updated = await tx.gameSession.update({
          where: { id: sourceSession.id },
          data: { consoleId: String(toConsoleId) },
        });
        return { sessionId: updated.id, consoleId: updated.consoleId };
      });

      return NextResponse.json({ success: true, ...result });
    }

    // E. Start Postpaid / Pay-As-You-Play Session
    if (action === 'START_POSTPAID') {
      const { consoleId, guestName, userId, extraControllers = 0, mutationId } = body;

      if (mutationId) {
        const replayedSession = await prisma.gameSession.findUnique({
          where: { clientRef: String(mutationId) },
        });
        if (replayedSession) {
          return NextResponse.json({ success: true, mutationId, replayed: true, session: replayedSession });
        }
      }

      const now = new Date();
      const openEndTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      const occupied = await prisma.gameSession.findFirst({
        where: {
          consoleId: String(consoleId),
          status: { in: ['ACTIVE', 'PAUSED'] },
          OR: [{ endTime: { gt: now } }, { billingType: 'POSTPAID' }],
        },
      });
      if (occupied) {
        throw new Error(`Station ${consoleId} is currently occupied.`);
      }

      const session = await prisma.gameSession.create({
        data: {
          clientRef: mutationId ? String(mutationId) : null,
          consoleId,
          guestName: guestName || 'Guest',
          userId: userId || null,
          startTime: now,
          endTime: openEndTime,
          status: 'ACTIVE',
          billingType: 'POSTPAID',
          extraControllers: Number(extraControllers) || 0,
        },
      });

      return NextResponse.json({ success: true, session });
    }

    // F. Settle & End Postpaid Session
    if (action === 'SETTLE_POSTPAID') {
      const { sessionId, totalAmount, paymentMethod = 'cash', items = [], mutationId } = body;

      if (mutationId) {
        const replayedOrder = await prisma.order.findUnique({
          where: { clientRef: String(mutationId) },
        });
        if (replayedOrder) {
          return NextResponse.json({ success: true, mutationId, replayed: true, order: replayedOrder });
        }
      }

      const now = new Date();

      const session = await prisma.gameSession.findUnique({
        where: { id: sessionId },
        include: { user: true, console: true },
      });

      if (!session) throw new Error('Postpaid session not found.');

      const grandTotal = parseFloat(String(totalAmount)) || 0;

      const result = await prisma.$transaction(async (tx) => {
        // 1. Complete Session
        const updatedSession = await tx.gameSession.update({
          where: { id: sessionId },
          data: {
            status: 'COMPLETED',
            checkedOutAt: now,
            endTime: now,
          },
        });

        // 2. Create Order
        const order = await tx.order.create({
          data: {
            clientRef: mutationId ? String(mutationId) : null,
            userId: session.userId || null,
            totalAmount: grandTotal,
            paymentMethod,
            status: 'COMPLETED',
            items: {
              create: ((items && (items as Array<{ name?: string; price?: number | string; quantity?: number; type?: string }>).length > 0)
                ? (items as Array<{ name?: string; price?: number | string; quantity?: number; type?: string }>)
                : [{ name: `Open Session - ${session.console.hardwareTitle}`, price: grandTotal, type: 'session', quantity: 1 }]
              ).map((it) => ({
                name: it.name || 'Session Charge',
                price: parseFloat(String(it.price || 0)),
                quantity: it.quantity || 1,
                type: it.type || 'session',
              })),
            },
          },
        });

        // 3. Award Points
        if (session.userId) {
          const { spendPerPoint } = await getLoyaltyRates();
          const pointsEarned = Math.floor(grandTotal / spendPerPoint);
          await tx.user.update({
            where: { id: session.userId },
            data: {
              sessionsCount: { increment: 1 },
            },
          });
          if (pointsEarned > 0) {
            await recordLoyaltyTransaction(tx, {
              userId: session.userId,
              amount: pointsEarned,
              type: 'EARNED_SPEND',
              description: `Terminal Session Settle (+${pointsEarned} XP)`,
              orderId: order.id,
            });
          }
        }

        return { session: updatedSession, order };
      });

      return NextResponse.json({ success: true, ...result });
    }

    return NextResponse.json({ success: false, error: 'Unknown action specified.' }, { status: 400 });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Terminal operation failed.';
    console.error('[API /api/terminal POST Error]', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}
