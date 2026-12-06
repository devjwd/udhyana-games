import { createHash, timingSafeEqual } from 'crypto';
import { NextRequest } from 'next/server';
import { getServerSession } from 'next-auth';
import { authOptions } from './auth';

function constantTimeEqual(a: string, b: string): boolean {
  const aDigest = createHash('sha256').update(a).digest();
  const bDigest = createHash('sha256').update(b).digest();
  return timingSafeEqual(aDigest, bDigest);
}

export async function requireStaff(req: NextRequest): Promise<boolean> {
  try {
    const session = await getServerSession(authOptions);
    const role = session?.user?.role;
    if (role === 'ADMIN' || role === 'RECEPTIONIST') {
      return true;
    }
  } catch {
    // Fall through to the terminal-secret check.
  }

  const configuredSecret = process.env.TERMINAL_SECRET?.trim();
  const suppliedSecret = req.headers.get('x-terminal-secret')?.trim();
  return Boolean(configuredSecret && suppliedSecret && constantTimeEqual(suppliedSecret, configuredSecret));
}

export function requirePod(req: NextRequest): boolean {
  const configuredToken = process.env.POD_TOKEN?.trim();
  const suppliedToken = req.headers.get('x-pod-token')?.trim();
  return Boolean(configuredToken && suppliedToken && constantTimeEqual(suppliedToken, configuredToken));
}
