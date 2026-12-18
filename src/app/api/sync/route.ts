import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { getServerSession } from 'next-auth';
import { authOptions } from '@/lib/auth';
import {
  recordLoyaltyTransaction,
  getLoyaltyRates,
  getBaseHourlyRate,
  getExtraControllerRate,
} from '@/backend/actions';

export async function GET() {
  try {
    const session = await getServerSession(authOptions);
    const role = session?.user?.role;
    const isStaff = role === 'ADMIN' || role === 'RECEPTIONIST';

    if (!isStaff) return NextResponse.json({ success: false, error: 'Staff sign-in required.' }, { status: 403 });

    const [consoles, snacks] = await Promise.all([
      prisma.console.findMany({
        include: { games: { include: { game: true } } },
      }),
      prisma.snack.findMany(),
    ]);

    const formattedConsoles = consoles.map((c) => ({
      id: c.id,
      hardwareTitle: c.hardwareTitle,
      hardwareSlug: c.hardwareSlug,
      hourlyRate: c.hourlyRate,
      imagePath: c.imagePath,
      specs: c.specs,
      games: c.games.map((g) => g.game.name),
    }));

    const [activeSessions, bookings, waitlist] = await Promise.all([
      prisma.gameSession.findMany({
        where: { status: { in: ['ACTIVE', 'PAUSED'] } },
        include: {
          user: { select: { id: true, name: true, fullName: true, phone: true, rank: true } },
          console: true,
        },
      }),
      prisma.booking.findMany({
        where: {
          status: 'CONFIRMED',
          startTime: { gte: new Date(new Date().setHours(0, 0, 0, 0)) },
        },
        include: {
          user: { select: { id: true, name: true, fullName: true, phone: true, rank: true } },
          console: true,
        },
      }),
      prisma.waitlist.findMany({
        where: { status: 'WAITING' },
        orderBy: { createdAt: 'asc' },
      }),
    ]);

    return NextResponse.json({
      success: true,
      timestamp: new Date().toISOString(),
      consoles: formattedConsoles,
      snacks,
      activeSessions,
      bookings,
      waitlist,
    }, { headers: { 'Cache-Control': 'private, no-store' } });
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error';
    console.error('[API /api/sync GET Error]', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

export async function POST(req: NextRequest) {
  try {
    const session = await getServerSession(authOptions);
    const role = session?.user?.role;
    if (role !== 'ADMIN' && role !== 'RECEPTIONIST') {
      return NextResponse.json({ success: false, error: 'Unauthorized staff access required.' }, { status: 403 });
    }

    const body = await req.json();
    const { action, payload, mutationId } = body;

    switch (action) {
      case 'START_SESSION': {
        const { consoleId, userId, guestName, startTime, endTime, totalAmount, paymentMethod, orderItems, billingType, extraControllers } = payload;
        return await prisma.$transaction(async (tx) => {

          if (mutationId) {
            const replayedSession = await tx.gameSession.findUnique({ where: { clientRef: mutationId } });
            if (replayedSession) {
              if (totalAmount > 0) {
                const order = await tx.order.findUnique({ where: { clientRef: mutationId + ':order' } });
                if (!order) {
                  return NextResponse.json({ success: false, error: 'A previous sync saved the session without its order. Reconcile this sale before retrying.' }, { status: 409 });
                }
              }
              return NextResponse.json({ success: true, mutationId, session: replayedSession, replayed: true });
            }
          }
          const newSession = await tx.gameSession.create({
            data: {
              clientRef: mutationId || null,
              consoleId,
              userId: userId || null,
              guestName: guestName || null,
              startTime: new Date(startTime),
              endTime: new Date(endTime),
              status: 'ACTIVE',
              billingType: billingType || 'PREPAID',
              extraControllers: Number(extraControllers) || 0,
            },
          });

          // Create billing order if amount > 0
          let createdOrder = null;
          if (totalAmount && totalAmount > 0) {
            createdOrder = await tx.order.create({
              data: {
                clientRef: mutationId ? `${mutationId}:order` : null,
                userId: userId || null,
                totalAmount: parseFloat(totalAmount),
                paymentMethod: paymentMethod || 'cash',
                status: 'COMPLETED',
                pointsRedeemed: payload.pointsRedeemed ? Number(payload.pointsRedeemed) : 0,
                items: {
                  create: (orderItems || []).map((item: { name: string; price: string | number; quantity?: number; type?: string }) => ({
                    name: item.name,
                    price: parseFloat(String(item.price)),
                    quantity: item.quantity || 1,
                    type: item.type || 'session',
                  })),
                },
              },
            });
          }

          // Award loyalty points for prepaid session start
          if (userId && totalAmount && totalAmount > 0) {
            const { spendPerPoint } = await getLoyaltyRates();
            const pointsEarned = Math.floor(parseFloat(totalAmount) / spendPerPoint);
            if (payload.pointsRedeemed && Number(payload.pointsRedeemed) > 0) {
              await recordLoyaltyTransaction(tx, {
                userId,
                amount: -Number(payload.pointsRedeemed),
                type: 'REDEEMED_GAMETIME',
                description: `Offline Session Loyalty Discount (-${payload.pointsRedeemed} XP)`,
                orderId: createdOrder?.id,
              });
            }
            if (pointsEarned > 0) {
              await recordLoyaltyTransaction(tx, {
                userId,
                amount: pointsEarned,
                type: 'EARNED_SPEND',
                description: `Offline Session Prepayment (+${pointsEarned} XP)`,
                orderId: createdOrder?.id,
              });
            }
          }

          return NextResponse.json({ success: true, mutationId, session: newSession });
        }, { isolationLevel: 'Serializable' });
      }

      case 'START_POSTPAID_SESSION': {
        const { consoleId, userId, guestName, extraControllers } = payload;
        if (mutationId) {
          const replayedSession = await prisma.gameSession.findUnique({ where: { clientRef: mutationId } });
          if (replayedSession) {
            return NextResponse.json({ success: true, mutationId, session: replayedSession, replayed: true });
          }
        }
        const now = new Date();
        const openEndTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);

        const newSession = await prisma.gameSession.create({
          data: {
            clientRef: mutationId || null,
            consoleId,
            userId: userId || null,
            guestName: guestName || null,
            startTime: now,
            endTime: openEndTime,
            status: 'ACTIVE',
            billingType: 'POSTPAID',
            extraControllers: Number(extraControllers) || 0,
          },
        });

        return NextResponse.json({ success: true, mutationId, session: newSession });
      }

      case 'SETTLE_POSTPAID_SESSION': {
        const { sessionId, totalAmount, paymentMethod, orderItems, pointsToRedeem } = payload;
        return await prisma.$transaction(async (tx) => {
          if (mutationId) {
            const replayedOrder = await tx.order.findUnique({
              where: { clientRef: `${mutationId}:order` },
            });
            if (replayedOrder) {
              return NextResponse.json({ success: true, mutationId, order: replayedOrder, replayed: true });
            }
          }
          const session = await tx.gameSession.findUnique({ where: { id: sessionId } });
          if (!session || session.billingType !== 'POSTPAID' || !['ACTIVE', 'PAUSED'].includes(session.status)) {
            return NextResponse.json({ success: false, error: 'Session cannot be settled. Review its current status.' }, { status: 409 });
          }
          const now = new Date();

          const updatedSession = await tx.gameSession.update({
            where: { id: sessionId },
            data: { status: 'COMPLETED', checkedOutAt: now, endTime: now },
          });

          const parsedAmount = totalAmount ? parseFloat(String(totalAmount)) : 0;
          let createdOrder = null;

          if (parsedAmount > 0 || (orderItems && orderItems.length > 0)) {
            createdOrder = await tx.order.create({
              data: {
                clientRef: mutationId ? `${mutationId}:order` : null,
                userId: updatedSession.userId,
                totalAmount: parsedAmount,
                paymentMethod: paymentMethod || 'cash',
                status: 'COMPLETED',
                pointsRedeemed: pointsToRedeem ? Number(pointsToRedeem) : 0,
                items: {
                  create: (orderItems || []).map((item: { name: string; price: string | number; quantity?: number; type?: string }) => ({
                    name: item.name,
                    price: parseFloat(String(item.price)),
                    quantity: item.quantity || 1,
                    type: item.type || 'session',
                  })),
                },
              },
            });
          }

          // Process loyalty points and playtime sync
          if (updatedSession.userId) {
            const { spendPerPoint, pointsPerHour } = await getLoyaltyRates();
            const startMs = updatedSession.startTime.getTime();
            const durationHours = Math.max(1, Math.ceil((now.getTime() - startMs) / (1000 * 3600)));

            if (pointsToRedeem && Number(pointsToRedeem) > 0) {
              await recordLoyaltyTransaction(tx, {
                userId: updatedSession.userId!,
                amount: -Number(pointsToRedeem),
                type: 'REDEEMED_GAMETIME',
                description: `Offline Settle Discount (-${pointsToRedeem} XP)`,
                orderId: createdOrder?.id,
              });
            }

            const spendPts = parsedAmount > 0 ? Math.floor(parsedAmount / spendPerPoint) : 0;
            const playPts = durationHours * pointsPerHour;

            if (playPts > 0) {
              await recordLoyaltyTransaction(tx, {
                userId: updatedSession.userId!,
                amount: playPts,
                type: 'EARNED_PLAYTIME',
                description: `Offline Playtime Reward: ${durationHours}h (+${playPts} XP)`,
                orderId: createdOrder?.id,
              });
            }

            if (spendPts > 0) {
              await recordLoyaltyTransaction(tx, {
                userId: updatedSession.userId!,
                amount: spendPts,
                type: 'EARNED_SPEND',
                description: `Offline Payment Reward (+${spendPts} XP)`,
                orderId: createdOrder?.id,
              });
            }

            await tx.user.update({
              where: { id: updatedSession.userId! },
              data: {
                sessionsCount: { increment: 1 },
                playtimeHours: { increment: durationHours },
              }
            });
          }

          return NextResponse.json({ success: true, mutationId, session: updatedSession });
        }, { isolationLevel: 'Serializable' });
      }

      case 'EXTEND_SESSION': {
        const { sessionId, newEndTime, additionalAmount, paymentMethod, itemName } = payload;
        return await prisma.$transaction(async (tx) => {
          if (mutationId) {
            const replayedOrder = await tx.order.findUnique({
              where: { clientRef: `${mutationId}:order` },
            });
            if (replayedOrder) {
              return NextResponse.json({ success: true, mutationId, order: replayedOrder, replayed: true });
            }
          }
          const updatedSession = await tx.gameSession.update({
            where: { id: sessionId },
            data: { endTime: new Date(newEndTime) },
          });

          if (additionalAmount && additionalAmount > 0) {
            await tx.order.create({
              data: {
                clientRef: mutationId ? `${mutationId}:order` : null,
                userId: updatedSession.userId,
                totalAmount: parseFloat(additionalAmount),
                paymentMethod: paymentMethod || 'cash',
                status: 'COMPLETED',
                items: {
                  create: [
                    {
                      name: itemName || 'Session Extension',
                      price: parseFloat(additionalAmount),
                      quantity: 1,
                      type: 'session',
                    },
                  ],
                },
              },
            });
          }

          return NextResponse.json({ success: true, mutationId, session: updatedSession });
        }, { isolationLevel: 'Serializable' });
      }

      case 'END_SESSION': {
        const { sessionId } = payload;
        const endedSession = await prisma.gameSession.update({
          where: { id: sessionId },
          data: { status: 'COMPLETED' },
        });
        return NextResponse.json({ success: true, mutationId, session: endedSession });
      }

      case 'PAUSE_SESSION': {
        const { sessionId, consoleId, remainingSeconds } = payload;
        const session = await prisma.gameSession.findFirst({
          where: {
            OR: [
              ...(sessionId ? [{ id: String(sessionId) }] : []),
              ...(consoleId ? [{ consoleId: String(consoleId), status: 'ACTIVE' }] : []),
            ],
          },
        });
        if (!session) {
          return NextResponse.json({ success: false, error: 'Active session not found to pause.' }, { status: 404 });
        }
        const pausedRemainingSeconds = Math.max(1, Number(remainingSeconds) || Math.floor((session.endTime.getTime() - Date.now()) / 1000));
        const updated = await prisma.gameSession.update({
          where: { id: session.id },
          data: { status: 'PAUSED', pausedRemainingSeconds },
        });
        return NextResponse.json({ success: true, mutationId, session: updated });
      }

      case 'RESUME_SESSION': {
        const { sessionId, consoleId } = payload;
        const session = await prisma.gameSession.findFirst({
          where: {
            OR: [
              ...(sessionId ? [{ id: String(sessionId) }] : []),
              ...(consoleId ? [{ consoleId: String(consoleId), status: 'PAUSED' }] : []),
            ],
          },
        });
        if (!session) {
          return NextResponse.json({ success: false, error: 'Paused session not found to resume.' }, { status: 404 });
        }
        const remainingSeconds = session.pausedRemainingSeconds && session.pausedRemainingSeconds > 0
          ? session.pausedRemainingSeconds
          : 60;
        const updated = await prisma.gameSession.update({
          where: { id: session.id },
          data: {
            status: 'ACTIVE',
            endTime: new Date(Date.now() + remainingSeconds * 1000),
            pausedRemainingSeconds: 0,
          },
        });
        return NextResponse.json({ success: true, mutationId, session: updated });
      }

      case 'CREATE_ORDER': {
        const { userId, paymentMethod, items } = payload;
        if (mutationId) {
          const replayedOrder = await prisma.order.findUnique({ where: { clientRef: mutationId } });
          if (replayedOrder) {
            return NextResponse.json({ success: true, mutationId, order: replayedOrder, replayed: true });
          }
        }

        const serverItems: Array<{ name: string; price: number; quantity: number; type: string }> = [];
        for (const item of items || []) {
          const quantity = Number(item.quantity || 1);
          if (!Number.isInteger(quantity) || quantity <= 0) {
            return NextResponse.json({ success: false, error: 'Invalid item quantity.' }, { status: 400 });
          }
          if (item.type === 'snack') {
            const snack = item.id
              ? await prisma.snack.findUnique({ where: { id: String(item.id) } })
              : await prisma.snack.findFirst({ where: { name: String(item.name) } });
            if (!snack) {
              return NextResponse.json({ success: false, error: 'Unknown snack item.' }, { status: 400 });
            }
            serverItems.push({
              name: snack.name,
              price: Math.round(snack.price * 100) / 100,
              quantity,
              type: 'snack',
            });
          } else if (item.type === 'session') {
            const console = await prisma.console.findUnique({ where: { id: String(payload.consoleId || item.consoleId) } });
            if (!console) {
              return NextResponse.json({ success: false, error: 'Unknown console item.' }, { status: 400 });
            }
            const baseRate = await getBaseHourlyRate();
            const extraControllerRate = await getExtraControllerRate();
            const durationSeconds = Number(payload.durationSeconds || item.durationSeconds || 3600);
            const sessionPrice = (console.hourlyRate ?? baseRate) * (durationSeconds / 3600) +
              extraControllerRate * Number(item.extraControllers || payload.extraControllers || 0);
            serverItems.push({
              name: item.name,
              price: Math.round(sessionPrice * 100) / 100,
              quantity: 1,
              type: 'session',
            });
          } else {
            return NextResponse.json({ success: false, error: 'Unknown order item type.' }, { status: 400 });
          }
        }

        const serverTotal = Math.round(serverItems.reduce((sum, item) => sum + item.price * item.quantity, 0) * 100) / 100;
        const order = await prisma.order.create({
          data: {
            userId: userId || null,
            clientRef: mutationId || null,
            totalAmount: serverTotal,
            paymentMethod: paymentMethod || 'cash',
            status: 'COMPLETED',
            items: { create: serverItems },
          },
        });
        return NextResponse.json({ success: true, mutationId, order });
      }

      case 'ADD_WAITLIST': {
        const { name, requested } = payload;
        const waitlistEntry = await prisma.waitlist.create({
          data: {
            name,
            requested: requested || 'Any Console',
            status: 'WAITING',
          },
        });
        return NextResponse.json({ success: true, mutationId, waitlist: waitlistEntry });
      }

      case 'UPDATE_WAITLIST_STATUS': {
        const { waitlistId, status } = payload;
        const updated = await prisma.waitlist.update({
          where: { id: waitlistId },
          data: { status },
        });
        return NextResponse.json({ success: true, mutationId, waitlist: updated });
      }

      case 'CANCEL_BOOKING': {
        const { bookingId } = payload;
        const cancelled = await prisma.booking.update({
          where: { id: bookingId },
          data: { status: 'CANCELLED' },
        });
        return NextResponse.json({ success: true, mutationId, booking: cancelled });
      }

    default:
        if (action === 'SYNC_LOCAL_QUEUE') {
          const { syncLocalWithCloud } = await import('@/backend/localDb');
          const syncResult = await syncLocalWithCloud();
          return NextResponse.json({ ...syncResult });
        }
        return NextResponse.json({ success: false, error: `Unknown action: ${action}` }, { status: 400 });
    }
  } catch (error: unknown) {
    const message = error instanceof Error ? error.message : 'Internal server error';
    console.error('[API /api/sync POST Error]', error);
    return NextResponse.json({ success: false, error: message }, { status: 500 });
  }
}

