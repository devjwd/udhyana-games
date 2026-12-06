import prisma from './prisma';

export async function checkAuthThrottle(
  key: string,
  options: { maxFailures: number; windowMs: number; lockMs?: number }
): Promise<{ allowed: boolean; retryAfterSeconds: number }> {
  const now = new Date();
  const record = await prisma.authThrottle.findUnique({ where: { key } });

  if (!record) {
    await prisma.authThrottle.create({
      data: { key, count: 0, windowStart: now },
    });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  const elapsed = now.getTime() - record.windowStart.getTime();
  if (elapsed >= options.windowMs) {
    await prisma.authThrottle.update({
      where: { key },
      data: { count: 0, windowStart: now },
    });
    return { allowed: true, retryAfterSeconds: 0 };
  }

  if (record.count >= options.maxFailures) {
    const lockMs = options.lockMs ?? options.windowMs;
    const retryAfter = Math.max(0, lockMs - elapsed);
    return { allowed: false, retryAfterSeconds: Math.ceil(retryAfter / 1000) };
  }

  return { allowed: true, retryAfterSeconds: 0 };
}

export async function recordAuthFailure(key: string): Promise<void> {
  await prisma.authThrottle.upsert({
    where: { key },
    update: { count: { increment: 1 } },
    create: { key, count: 1, windowStart: new Date() },
  });
}
