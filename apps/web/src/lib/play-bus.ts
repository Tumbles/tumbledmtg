/**
 * Live play updates and presence, kept in this process: the site runs as one web app process.
 * Anything that changes the lobby calls `playChanged()`; each open event stream then sends its
 * viewer a fresh state.
 */

type Listener = () => void;

interface Bus {
  listeners: Set<Listener>;
  /** Open event streams per user. */
  open: Map<string, number>;
  /** When each user's last stream closed. */
  leftAt: Map<string, number>;
  startedAt: number;
}

const g = globalThis as unknown as { playBus?: Bus };
const bus = (): Bus => (g.playBus ??= { listeners: new Set(), open: new Map(), leftAt: new Map(), startedAt: Date.now() });

export function subscribe(fn: Listener): () => void {
  bus().listeners.add(fn);
  return () => bus().listeners.delete(fn);
}

export function playChanged() {
  for (const fn of bus().listeners) {
    try { fn(); } catch (e) { console.error("play listener", e); }
  }
}

export function join(userId: string) {
  const b = bus();
  const n = b.open.get(userId) ?? 0;
  b.open.set(userId, n + 1);
  b.leftAt.delete(userId);
  if (n === 0) playChanged();
}

export function leave(userId: string, now = Date.now()) {
  const b = bus();
  const n = (b.open.get(userId) ?? 1) - 1;
  if (n > 0) return void b.open.set(userId, n);
  b.open.delete(userId);
  b.leftAt.set(userId, now);
  playChanged();
}

/** Users with the site open in at least one tab. */
export const onlineIds = (): string[] => [...bus().open.keys()];

/** True when the user has had no tab open for `awayMs` (or since this process started that long ago). */
export function isAway(userId: string, awayMs: number, now = Date.now()): boolean {
  const b = bus();
  if (b.open.has(userId)) return false;
  return now - (b.leftAt.get(userId) ?? b.startedAt) >= awayMs;
}

/** For tests. */
export function resetBus() {
  g.playBus = undefined;
}
