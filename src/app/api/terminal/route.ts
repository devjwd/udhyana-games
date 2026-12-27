import { NextRequest, NextResponse } from 'next/server';
import prisma from '@/lib/prisma';
import { inSetup, setupHold, startClock } from '../../../lib/sessionSetup';
import {
  recordLoyaltyTransaction,
  getLoyaltyRates,
  getBaseHourlyRate,
  getExtraControllerRate,
} from '@/backend/actions';
import { hasTerminalSecret, isTerminalAuthorized } from '@/lib/terminalAuth';

class TerminalConflict extends Error {}

function operationTime(value: unknown) {
  if (typeof value !== 'string') return new Date();
  const date = new Date(value);
  if (!Number.isFinite(date.getTime()) || date.getTime() > Date.now() + 300000) {
    throw new TerminalConflict('The register clock is invalid. Verify the sale time before retrying.');
  }
  return date;
}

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

    if (action === 'waitlist') {
      const entries = await prisma.waitlist.findMany({
        where: { status: 'WAITING' },
        orderBy: [{createdAt:'asc'},{id:'asc'}],
      });
      return NextResponse.json({ success: true, entries });
    }

    // 2. Fetch Catalog, Rates, and Live Dashboard State
    if (action === 'catalog-and-live') {
      const now = new Date();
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
            status: { in: ['PENDING', 'CONFIRMED'] },
            endTime: { gte: now },
          },
          include: {
            user: { select: { id: true, username: true, fullName: true, phone: true, rank: true } },
            console: { select: { id: true, hardwareTitle: true, hourlyRate: true } },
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
        waitlist: await prisma.waitlist.findMany({where:{status:'WAITING'},orderBy:[{createdAt:'asc'},{id:'asc'}]}),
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
          addons:s.addons, tabVersion:s.tabVersion, gameTitle:s.gameTitle, pausedMs:s.pausedMs, pausedAt:s.pausedAt,
          billingType: s.billingType || 'PREPAID',
          extraControllers: s.extraControllers || 0,
        })),
        upcomingBookings: bookings.map((b) => ({
          id: b.id,
          consoleId: b.consoleId,
          consoleName: b.console.hardwareTitle,
          status: b.status,
          checkInTotal: Math.round(Math.max(0.5, (b.endTime.getTime() - b.startTime.getTime()) / 3600000) * (b.console.hourlyRate ?? baseRate)),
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
    console.error('[API /api/terminal GET Error]', error);
    return NextResponse.json({ success: false, error: 'Could not load Reception data.' }, { status: 500 });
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
    const desk = hasTerminalSecret(req);
    if (!desk && (req.headers.get('origin') && new URL(req.headers.get('origin')!).host !== req.headers.get('host'))) throw new TerminalConflict('Invalid request origin.');
    if (!desk && (body.occurredAt || body.queuedOffline || action==='SETTLE_POSTPAID' || action==='END')) throw new TerminalConflict('Use the live checkout screen.');
    if (!desk && action==='CHECKOUT' && (!Array.isArray(body.cartItems) || !body.cartItems.length ||
      body.cartItems.filter((x:{type:string})=>x.type==='session').length !== (body.sessionData||[]).length ||
      ![0,10,20].includes(body.discountPercent??0) || !['cash','card'].includes(body.paymentMethod) ||
      (body.sessionData||[]).some((x:{durationSeconds:number;extraControllers:number})=>![1800,3600,7200,10800,14400].includes(x.durationSeconds)||![0,1,2,3].includes(x.extraControllers)))) throw new TerminalConflict('Check sale details.');
    if (action==='START_POSTPAID' && ![0,1,2,3].includes(body.extraControllers??0)) throw new TerminalConflict('Check extra controllers.');
    const allowedActions = new Set([
      'BOOKING',
      'CHECKOUT',
      'EXTEND',
      'PAUSE',
      'RESUME',
      'END',
      'TRANSFER',
      'START_POSTPAID',
      'SETTLE_POSTPAID',
      'WAITLIST_ADD',
      'WAITLIST_CANCEL',
      'WAITLIST_START',
      'MOBILE_SETTLE_POSTPAID', 'TAB_SETTLE', 'TAB_ITEMS',
    ]);
    if (!action || !allowedActions.has(action) || !body || typeof body !== 'object') {
      return NextResponse.json({ success: false, error: 'Invalid terminal action or payload.' }, { status: 400 });
    }

    if (action === 'WAITLIST_ADD') {
      const name = String(body.name || '').trim();
      const requested = String(body.consoleId || '').trim();
      if (!name || name.length > 80 || !requested) throw new TerminalConflict('Enter a player and station.');
      const station = await prisma.console.findUnique({ where: { id: requested }, select: { id: true } });
      if (!station) throw new TerminalConflict('Station not found.');
      const id = String(body.mutationId || '');
      if (!/^[a-z0-9_-]{12,100}$/i.test(id)) throw new TerminalConflict('Missing queue reference.');
      const entry = await prisma.waitlist.upsert({ where:{id}, create:{id,name,requested,status:'WAITING'},update:{} });
      return NextResponse.json({ success: true, entry });
    }

    if (action === 'WAITLIST_CANCEL') {
      const result = await prisma.waitlist.updateMany({
        where: { id: String(body.id || ''), status: 'WAITING' },
        data: { status: 'CANCELLED' },
      });
      if (!result.count) throw new TerminalConflict('Queue entry already changed.');
      return NextResponse.json({ success: true });
    }

    if (action === 'WAITLIST_START') {
      const queueId = String(body.id || '');
      const consoleId = String(body.consoleId || '');
      const mutationId = String(body.mutationId || '');
      if (!queueId || !consoleId || !mutationId) throw new TerminalConflict('Queue approval is incomplete.');
      const replayedSession = await prisma.gameSession.findUnique({ where: { clientRef: mutationId } });
      if (replayedSession) return NextResponse.json({ success: true, replayed: true, session: replayedSession });
      const result = await prisma.$transaction(async (tx) => {
        const first = await tx.waitlist.findFirst({
          where: { requested: consoleId, status: 'WAITING' },
          orderBy: [{createdAt:'asc'},{id:'asc'}],
        });
        if (!first || first.id !== queueId) throw new TerminalConflict('Approve the first player in this station queue.');
        const now = new Date();
        const occupied = await tx.gameSession.findFirst({
          where: { consoleId, status: { in: ['ACTIVE', 'PAUSED'] } },
          select: { id: true },
        });
        if (occupied) throw new TerminalConflict('Finish the current player before approving the next.');
        const booking = await tx.booking.findFirst({
          where: { consoleId, status: 'CONFIRMED', startTime: { lte: new Date(now.getTime() + 30 * 60000) }, endTime: { gt: now } },
          select: { id: true },
        });
        if (booking) throw new TerminalConflict('This station has an active booking.');
        const claimed = await tx.waitlist.updateMany({ where: { id: queueId, status: 'WAITING' }, data: { status: 'ASSIGNED' } });
        if (!claimed.count) throw new TerminalConflict('Queue entry already assigned.');
        const session = await tx.gameSession.create({
          data: { clientRef: mutationId, consoleId, guestName: first.name, startTime: now,
            endTime: new Date(now.getTime() + 86400000), ...setupHold(now, new Date(now.getTime() + 86400000)), billingType: 'POSTPAID' },
        });
        return session;
      });
      return NextResponse.json({ success: true, session: result });
    }

    if (action === 'TAB_ITEMS') {
      if (!Array.isArray(body.items) || body.items.length > 100 || !Number.isInteger(body.version)) throw new TerminalConflict('Invalid tab.');
      const ids = new Set<string>();
      const lines = [];
      for (const item of body.items) {
        if (!item?.id || ids.has(item.id) || !Number.isInteger(item.quantity) || item.quantity < 1 || item.quantity > 99) throw new TerminalConflict('Check the quantities.');
        ids.add(item.id);
        const snack = await prisma.snack.findUnique({ where: { id: item.id } });
        if (!snack) throw new TerminalConflict('Refresh the menu.');
        lines.push({ id: snack.id, type: 'snack', name: snack.name, price: snack.price, quantity: item.quantity });
      }
      const updated = await prisma.gameSession.updateMany({
        where: { id: String(body.sessionId), status: { in: ['ACTIVE','PAUSED'] }, tabVersion: body.version },
        data: { addons: lines, tabVersion: { increment: 1 } },
      });
      if (!updated.count) throw new TerminalConflict('Tab changed. Reopen it to review.');
      return NextResponse.json({ success: true });
    }

    if (action === 'MOBILE_SETTLE_POSTPAID' || action === 'TAB_SETTLE') {
      const { sessionId, paymentMethod, mutationId, quotedTotal } = body;
      if (!sessionId || !mutationId || !['cash','card'].includes(paymentMethod)) throw new TerminalConflict('Invalid payment.');
      const prior = await prisma.order.findUnique({ where: { clientRef: mutationId }, include: { items: true } });
      if (prior) return NextResponse.json({ success: true, order: prior, replayed: true });
      const [base, extra] = await Promise.all([getBaseHourlyRate(), getExtraControllerRate()]);
      const order = await prisma.$transaction(async tx => {
        const s = await tx.gameSession.findUnique({ where: { id: sessionId }, include: { console: true } });
        if (!s || !['ACTIVE','PAUSED'].includes(s.status)) throw new TerminalConflict('Session already closed.');
        if (inSetup(s)) throw new TerminalConflict('Start the timer before checkout.');
        const now = new Date();
        const ms = (s.pausedAt || now).getTime() - s.startTime.getTime() - s.pausedMs;
        const items = (s.addons as Array<{name:string;price:number;quantity:number;type:string}>).map(({name,price,quantity,type})=>({name,price,quantity,type}));
        if (s.billingType === 'POSTPAID') items.unshift({
          name: s.console.hardwareTitle + ' · ' + s.guestName, quantity: 1, type: 'session',
          price: Math.ceil(Math.max(.5, ms/3600000)*(s.console.hourlyRate ?? base) + s.extraControllers*extra),
        });
        const subtotal = items.reduce((n,x)=>n+x.price*x.quantity,0);
        const discount = [10,20].includes(body.discount) ? Math.round(subtotal*body.discount/100) : 0;
        const total = Math.round((subtotal-discount)*100)/100;
        if (quotedTotal !== total || body.version !== s.tabVersion) throw new TerminalConflict('The total changed. Review the current bill.');
        const claim = await tx.gameSession.updateMany({
          where: { id: sessionId, status: s.status, tabVersion: s.tabVersion, consoleId:s.consoleId, endTime:s.endTime },
          data: { status:'COMPLETED', checkedOutAt:now, endTime:now },
        });
        if (!claim.count) throw new TerminalConflict('The session changed. Refresh the bill.');
        if (!items.length) return null;
        const sale = await tx.order.create({ data: { clientRef:mutationId, userId:s.userId, paymentMethod,
          subtotalAmount:subtotal, discountAmount:discount, totalAmount:total, items:{create:items} }, include:{items:true} });
        if (s.userId) {
          if (s.billingType==='POSTPAID') await tx.user.update({where:{id:s.userId},data:{sessionsCount:{increment:1}}});
          const points=Math.floor(total/(await getLoyaltyRates()).spendPerPoint);
          if(points>0) await recordLoyaltyTransaction(tx,{userId:s.userId,amount:points,type:'EARNED_SPEND',description:'Staff checkout',orderId:sale.id});
        }
        return sale;
      });
      return NextResponse.json({ success:true, order });
    }

    if (action === 'BOOKING') {
      const { bookingId, operation, paymentMethod, quotedTotal } = body;
      if (typeof bookingId !== 'string' || !['CONFIRM', 'CANCEL', 'CHECK_IN'].includes(operation) ||
        (operation === 'CHECK_IN' && !['cash', 'card'].includes(paymentMethod))) {
        return NextResponse.json({ success: false, error: 'Invalid booking operation.' }, { status: 400 });
      }
      if (operation !== 'CHECK_IN') {
        const updated = await prisma.booking.updateMany({
          where: { id: bookingId, status: { in: operation === 'CONFIRM' ? ['PENDING'] : ['PENDING', 'CONFIRMED'] } },
          data: { status: operation === 'CONFIRM' ? 'CONFIRMED' : 'CANCELLED' },
        });
        return updated.count
          ? NextResponse.json({ success: true })
          : NextResponse.json({ success: false, error: 'Booking has already changed. Reload the list.' }, { status: 409 });
      }

      const [baseRate, { spendPerPoint }] = await Promise.all([getBaseHourlyRate(), getLoyaltyRates()]);
      const clientRef = 'booking:' + bookingId;
      const result = await prisma.$transaction(async (tx) => {
        const previous = await tx.order.findUnique({ where: { clientRef }, include: { items: true } });
        if (previous) return { order: previous };
        const booking = await tx.booking.findUnique({
          where: { id: bookingId },
          include: { console: true, user: { select: { fullName: true, username: true } } },
        });
        if (!booking || !['PENDING', 'CONFIRMED'].includes(booking.status)) {
          return { error: 'This booking is no longer eligible for check-in.' };
        }

        const now = new Date();
        const hours = Math.max(0.5, (booking.endTime.getTime() - booking.startTime.getTime()) / 3600000);
        const endsAt = new Date(now.getTime() + hours * 3600000);
        const [active, reservation] = await Promise.all([
          tx.gameSession.findFirst({
            where: {
              consoleId: booking.consoleId,
              OR: [
                { status: 'PAUSED' },
                { status: 'ACTIVE', billingType: 'POSTPAID' },
                { status: 'ACTIVE', endTime: { gt: now }, startTime: { lt: endsAt } },
              ],
            },
            select: { id: true },
          }),
          tx.booking.findFirst({
            where: {
              id: { not: bookingId },
              consoleId: booking.consoleId,
              status: 'CONFIRMED',
              startTime: { lt: endsAt },
              endTime: { gt: now },
            },
            select: { id: true },
          }),
        ]);
        if (active || reservation) return { error: 'The station is occupied or reserved during this session.' };

        const guestName = booking.guestName || booking.user?.fullName || booking.user?.username || 'Guest';
        const totalAmount = Math.round(hours * (booking.console.hourlyRate ?? baseRate));
        if (quotedTotal !== totalAmount) return { error: 'Booking price changed. Refresh the list before taking payment.' };
        const changed = await tx.booking.updateMany({
          where: { id: bookingId, status: booking.status },
          data: { status: 'COMPLETED' },
        });
        if (!changed.count) return { error: 'The booking changed. Reload the list.' };

        const order = await tx.order.create({
          data: {
            clientRef,
            userId: booking.userId,
            totalAmount,
            paymentMethod,
            items: { create: [{ name: booking.console.hardwareTitle + ' booking', price: totalAmount, type: 'session' }] },
          },
          include: { items: true },
        });
        await tx.gameSession.create({
          data: {
            clientRef,
            userId: booking.userId,
            consoleId: booking.consoleId,
            guestName,
            startTime: now,
            endTime: endsAt,
            ...setupHold(now, endsAt),
          },
        });
        const points = Math.floor(totalAmount / spendPerPoint);
        if (booking.userId && points > 0) {
          await recordLoyaltyTransaction(tx, {
            userId: booking.userId,
            amount: points,
            type: 'EARNED_SPEND',
            description: 'Booking check-in',
            orderId: order.id,
          });
        }
        return { order };
      }, { isolationLevel: 'Serializable' });
      return 'error' in result
        ? NextResponse.json({ success: false, error: result.error }, { status: 409 })
        : NextResponse.json({ success: true, order: result.order });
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
        occurredAt,
        queuedOffline,
        totalAmount: quotedTotal,
      } = body;
      const useRecordedPrices = queuedOffline === true && hasTerminalSecret(req);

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
        const soldAt = operationTime(occurredAt);

        // 0. Expire finished non-postpaid sessions & check for station conflicts
        if (useRecordedPrices) await tx.gameSession.updateMany({
          where: {
            status: 'ACTIVE',
            billingType: { not: 'POSTPAID' }, addons:{equals:[]},
            endTime: { lte: now },
          },
          data: { status: 'COMPLETED', checkedOutAt: now },
        });

        if (sessionData.length > 0) {
          const consoleIds = sessionData.map((s: { consoleId: string }) => String(s.consoleId));
          if (!useRecordedPrices && await tx.waitlist.findFirst({where:{requested:{in:consoleIds},status:'WAITING'}})) throw new TerminalConflict('Approve the waiting player first.');
          const maxDuration = Math.max(...sessionData.map((s: { durationSeconds?: number; durationHours?: number }) => Number(s.durationSeconds) || (Number(s.durationHours) * 3600) || 3600));
          const maxEndTime = new Date(soldAt.getTime() + maxDuration * 1000);

          const [occupiedSessions, overlappingBookings] = await Promise.all([
            tx.gameSession.findMany({
              where: {
                consoleId: { in: consoleIds },
                status: { in: ['ACTIVE', 'PAUSED'] },
                startTime: { lt: maxEndTime },
                ...(useRecordedPrices ? { OR: [{ endTime: { gt: soldAt } }, { billingType: 'POSTPAID' }, { status: 'PAUSED' }] } : {}),
              },
              select: { consoleId: true, endTime: true },
            }),
            tx.booking.findMany({
              where: {
                consoleId: { in: consoleIds },
                status: 'CONFIRMED',
                startTime: { lt: maxEndTime },
                endTime: { gt: soldAt },
              },
              select: { consoleId: true, startTime: true },
            }),
          ]);

          if (occupiedSessions.length > 0) {
            throw new TerminalConflict(`Station ${occupiedSessions[0].consoleId} is currently occupied.`);
          }
          if (overlappingBookings.length > 0) {
            throw new TerminalConflict(`Station ${overlappingBookings[0].consoleId} has an overlapping confirmed booking.`);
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
            throw new TerminalConflict('Item quantity must be a positive integer.');
          }
          if (useRecordedPrices) {
            const price = Number(item.price);
            if (!['session', 'snack'].includes(item.type) || typeof item.name !== 'string' ||
              !Number.isFinite(price) || price < 0) throw new TerminalConflict('Invalid saved line item.');
            serverItems.push({ name: item.name, price, type: item.type, quantity });
          } else if (item.type === 'snack') {
            const snack = item.id
              ? await tx.snack.findUnique({ where: { id: String(item.id) } })
              : await tx.snack.findFirst({ where: { name: String(item.name) } });
            if (!snack) throw new TerminalConflict('Unknown snack item.');
            serverItems.push({
              name: snack.name,
              price: Math.round(snack.price * 100) / 100,
              type: 'snack',
              quantity,
            });
          } else if (item.type === 'session') {
            const sessionDataItem = sessionData[sessionIndex++];
            if (!sessionDataItem) throw new TerminalConflict('Unknown session item.');
            const console = await tx.console.findUnique({ where: { id: String(sessionDataItem.consoleId) } });
            if (!console) throw new TerminalConflict('Unknown console item.');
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
            throw new TerminalConflict('Unknown order item type.');
          }
        }

        const calculatedSum = Math.round(serverItems.reduce(
          (sum, item) => sum + item.price * item.quantity,
          0
        ) * 100) / 100;
        const discountAmount = Math.round(calculatedSum * (clampedDiscount / 100));
        const finalAmount = Math.max(0, Math.round((calculatedSum - discountAmount) * 100) / 100);

        if (quotedTotal !== undefined && (!Number.isFinite(Number(quotedTotal)) || Math.abs(Number(quotedTotal) - finalAmount) >= 0.01)) {
          throw new TerminalConflict('The cart price changed. Refresh the catalog and review the sale before retrying.');
        }

        const order = await tx.order.create({
          data: {
            clientRef: mutationId ? String(mutationId) : null,
            userId: userId || null,
            totalAmount: finalAmount,
            createdAt: soldAt,
            paymentMethod,
            status: 'COMPLETED',
            items: { create: serverItems },
          },
        });

        // 2. Create Active Game Sessions in PostgreSQL
        const createdSessions: Array<{ id: string; consoleId: string; endTime: Date }> = [];
        for (const [index, s] of sessionData.entries()) {
          const durationSeconds = Number(s.durationSeconds) || (Number(s.durationHours) * 3600) || 3600;
          const endTime = new Date(soldAt.getTime() + durationSeconds * 1000);

          const newSession = await tx.gameSession.create({
            data: {
              clientRef: mutationId ? `${mutationId}:${index}` : null,
              userId: userId || null,
              guestName: s.playerName || walkInName || 'Guest',
              consoleId: s.consoleId,
              extraControllers: Number(s.extraControllers)||0, gameTitle:String(s.gameTitle||'').slice(0,100),
              startTime: soldAt,
              endTime,
              ...setupHold(soldAt, endTime),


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

        if (!session || session.billingType==='POSTPAID'||!['ACTIVE','PAUSED'].includes(session.status)) throw new TerminalConflict('Session changed.');
        if (!desk) {
          const c=await tx.console.findUniqueOrThrow({where:{id:session.consoleId}});
          if(addedSeconds!==1800 || addedPrice!==(c.hourlyRate??await getBaseHourlyRate())/2 || !['cash','card'].includes(paymentMethod)) throw new TerminalConflict('Check extension price.');
        }
        const finish=Math.max(Date.now(),session.endTime.getTime(),Date.now()+(session.pausedRemainingSeconds||0)*1000)+Number(addedSeconds)*1000;
        if(await tx.booking.findFirst({where:{consoleId:session.consoleId,status:'CONFIRMED',endTime:{gt:new Date()},startTime:{lt:new Date(finish)}}})) throw new TerminalConflict('Extension overlaps a booking.');

        const addedMs = Number(addedSeconds) * 1000;
        const now = Date.now();
        let newEndTime: Date;

        if (session.status === 'PAUSED') {
          await tx.gameSession.update({
            where: { id: session.id, status:session.status, pausedRemainingSeconds:session.pausedRemainingSeconds },
            data: {
              pausedRemainingSeconds: (session.pausedRemainingSeconds || 0) + Number(addedSeconds),
            },
          });
          newEndTime = session.endTime;
        } else {
          const baseMs = session.endTime.getTime() < now ? now : session.endTime.getTime();
          newEndTime = new Date(baseMs + addedMs);
          await tx.gameSession.update({
            where: { id: session.id, status:session.status, endTime:session.endTime },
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

      if (!session || session.status!=='ACTIVE') throw new TerminalConflict('Session changed.');

      const validRem = Math.max(
        1,
        remainingSeconds ? Number(remainingSeconds) : Math.floor((session.endTime.getTime() - Date.now()) / 1000)
      );

      await prisma.gameSession.update({
        where: { id: session.id,status:'ACTIVE' },
        data: { status: 'PAUSED', pausedAt:new Date(), pausedRemainingSeconds: validRem },
      });

      return NextResponse.json({ success: true, sessionId: session.id, pausedRemainingSeconds: validRem });
    }

    if (action === 'RESUME') {
      const { sessionId, consoleId } = body;
      const session = await prisma.gameSession.findFirst({
        where: {
          OR: [
            ...(sessionId ? [{ id: sessionId }] : []),
            ...(!sessionId && body.sessionRef ? [{ clientRef: String(body.sessionRef) }] : []),
            ...(!sessionId && !body.sessionRef && consoleId ? [{ consoleId, status: 'PAUSED' }] : []),
          ],
        },
      });

      if (!session || session.status!=='PAUSED') throw new TerminalConflict('Session changed.');

      const clock = startClock(session, desk && body.occurredAt && inSetup(session) ? operationTime(body.occurredAt) : new Date());
      const newEndTime = clock.endTime;

      const changed = await prisma.gameSession.updateMany({
        where: { id: session.id, status:'PAUSED', pausedAt:session.pausedAt, pausedRemainingSeconds:session.pausedRemainingSeconds },
        data: clock,
      });
      if (!changed.count) throw new TerminalConflict('Session changed. Refresh the station.');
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

      if (!session || session.billingType==='POSTPAID' || (session.addons as unknown[]).length) throw new TerminalConflict('Settle the tab first.');

      await prisma.gameSession.update({
        where: { id: session.id, tabVersion:session.tabVersion },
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
        if (!sourceSession || !['ACTIVE','PAUSED'].includes(sourceSession.status)) throw new TerminalConflict('Session changed.');
        if (await tx.waitlist.findFirst({where:{requested:toConsoleId,status:'WAITING'}}) || await tx.booking.findFirst({where:{consoleId:toConsoleId,status:'CONFIRMED',endTime:{gt:now},startTime:{lt:sourceSession.endTime}}})) throw new TerminalConflict('Station held for a queue or booking.');

        const destConsole = await tx.console.findUnique({ where: { id: String(toConsoleId) } });
        if (!destConsole) throw new Error('Destination station not found.');

        const destOccupied = await tx.gameSession.findFirst({
          where: {
            consoleId: String(toConsoleId),
            status: { in: ['ACTIVE', 'PAUSED'] },

          },
        });
        if (destOccupied) throw new Error('Destination station is already occupied.');

        const updated = await tx.gameSession.update({
          where: { id: sourceSession.id, status:sourceSession.status, consoleId:sourceSession.consoleId },
          data: { consoleId: String(toConsoleId) },
        });
        return { sessionId: updated.id, consoleId: updated.consoleId };
      });

      return NextResponse.json({ success: true, ...result });
    }

    // E. Start Postpaid / Pay-As-You-Play Session
    if (action === 'START_POSTPAID') {
      const { consoleId, guestName, userId, extraControllers = 0, mutationId, occurredAt } = body;

      if (mutationId) {
        const replayedSession = await prisma.gameSession.findUnique({
          where: { clientRef: String(mutationId) },
        });
        if (replayedSession) {
          return NextResponse.json({ success: true, mutationId, replayed: true, session: replayedSession });
        }
      }

      const now = operationTime(occurredAt);
      const openEndTime = new Date(now.getTime() + 24 * 60 * 60 * 1000);

      const occupied = await prisma.gameSession.findFirst({
        where: {
          consoleId: String(consoleId),
          status: { in: ['ACTIVE', 'PAUSED'] },
          ...(desk && body.occurredAt ? {OR: [{ endTime: { gt: now } }, { billingType: 'POSTPAID' }, { status: 'PAUSED' }]} : {}),
        },
      });
      if (occupied) {
        throw new TerminalConflict(`Station ${consoleId} is currently occupied.`);
      }
      if (!body.occurredAt && await prisma.waitlist.findFirst({where:{requested:consoleId,status:'WAITING'}})) throw new TerminalConflict('Approve the waiting player first.');
      const upcomingBooking = await prisma.booking.findFirst({
        where: {
          consoleId: String(consoleId),
          status: 'CONFIRMED',
          startTime: { lte: new Date(now.getTime() + 30 * 60000) },
          endTime: { gt: now },
        },
        select: { id: true },
      });
      if (upcomingBooking) throw new TerminalConflict('This station has a confirmed booking in the next 30 minutes.');

      const session = await prisma.gameSession.create({
        data: {
          clientRef: mutationId ? String(mutationId) : null,
          consoleId,
          guestName: guestName || 'Guest', gameTitle:String(body.gameTitle||'').slice(0,100),
          userId: userId || null,
          startTime: now,
          endTime: openEndTime,
          ...setupHold(now, openEndTime),
          billingType: 'POSTPAID',
          extraControllers: Number(extraControllers) || 0,
        },
      });

      return NextResponse.json({ success: true, session });
    }

    // F. Settle & End Postpaid Session
    if (action === 'SETTLE_POSTPAID') {
      const { sessionId, sessionRef, totalAmount, paymentMethod = 'cash', items = [], mutationId, occurredAt } = body;

      if (mutationId) {
        const replayedOrder = await prisma.order.findUnique({
          where: { clientRef: String(mutationId) },
        });
        if (replayedOrder) {
          return NextResponse.json({ success: true, mutationId, replayed: true, order: replayedOrder });
        }
      }

      const now = operationTime(occurredAt);

      if ((!sessionId && !sessionRef) || !['cash', 'card'].includes(paymentMethod) ||
        !Number.isFinite(Number(totalAmount)) || Number(totalAmount) < 0) throw new TerminalConflict('Invalid settlement details.');
      const session = await prisma.gameSession.findUnique({
        where: sessionRef ? { clientRef: sessionRef } : { id: sessionId },
        include: { user: true, console: true },
      });

      if (!session || session.billingType !== 'POSTPAID' || now < session.startTime) throw new TerminalConflict('Postpaid session not found or settlement time is invalid.');
      if (inSetup(session)) throw new TerminalConflict('Start the timer before checkout.');
      const grandTotal = parseFloat(String(totalAmount)) || 0;

      const result = await prisma.$transaction(async (tx) => {
        // Claim the open session so a second cashier cannot create another payment.
        const updatedSession = await tx.gameSession.updateMany({
          where: { id: session.id, status: { in: ['ACTIVE', 'PAUSED'] } },
          data: {
            status: 'COMPLETED',
            checkedOutAt: now,
            endTime: now,
          },
        });

        if (!updatedSession.count) throw new TerminalConflict('Session was already settled.');

        // 2. Create Order
        const order = await tx.order.create({
          data: {
            clientRef: mutationId ? String(mutationId) : null,
            userId: session.userId || null,
            totalAmount: grandTotal,
            createdAt: now,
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
    if (error instanceof TerminalConflict) return NextResponse.json({ success: false, error: message }, { status: 409 });
    console.error('[API /api/terminal POST Error]', error);
    return NextResponse.json({ success: false, error: 'Refresh Reception and check the latest tab before retrying.' }, { status: 500 });
  }
}
