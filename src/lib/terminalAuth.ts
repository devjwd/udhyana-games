import { createHash, timingSafeEqual } from 'crypto';
import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from './auth';

function constantTimeEqual(a: string, b: string): boolean {
  const aDigest = createHash('sha256').update(a).digest();
  const bDigest = createHash('sha256').update(b).digest();
  return timingSafeEqual(aDigest, bDigest);
}

export function hasTerminalSecret(req: NextRequest): boolean {
  const configuredSecret = process.env.TERMINAL_SECRET?.trim();
  const suppliedSecret = req.headers.get('x-terminal-secret')?.trim();

  return Boolean(configuredSecret && suppliedSecret && constantTimeEqual(suppliedSecret, configuredSecret));
}

export async function isTerminalAuthorized(req: NextRequest): Promise<boolean> {
  if (hasTerminalSecret(req)) return true;

  try {
    const session = await getServerSession(authOptions);
    const role = session?.user?.role;
    return role === 'ADMIN' || role === 'RECEPTIONIST';
  } catch {
    return false;
  }
}
