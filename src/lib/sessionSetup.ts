// The initial hold is a pause at the exact assignment timestamp.
// Existing occupancy checks and database constraints already reserve paused stations.
export function setupHold(start: Date, end: Date) {
  return {
    status: 'PAUSED' as const,
    pausedAt: start,
    pausedRemainingSeconds: Math.max(1, Math.round((end.getTime() - start.getTime()) / 1000)),
  };
}

export function inSetup(s?: {status: string; startTime: Date | string; pausedAt?: Date | string | null; pausedMs?: number} | null) {
  return !!s && s.status === 'PAUSED' && !!s.pausedAt && !s.pausedMs &&
    new Date(s.pausedAt).getTime() === new Date(s.startTime).getTime();
}

export function startClock(s: {status:string; startTime:Date; pausedAt:Date|null; pausedMs:number; pausedRemainingSeconds:number|null}, at: Date) {
  if (s.status !== 'PAUSED') throw new Error('Timer is already running or closed.');
  const setup = inSetup(s);
  return {
    status: 'ACTIVE' as const,
    ...(setup ? {startTime: at} : {}),
    endTime: new Date(at.getTime() + (s.pausedRemainingSeconds || 60) * 1000),
    pausedAt: null,
    pausedRemainingSeconds: 0,
    pausedMs: setup ? 0 : s.pausedMs + (s.pausedAt ? Math.max(0, at.getTime() - s.pausedAt.getTime()) : 0),
  };
}
