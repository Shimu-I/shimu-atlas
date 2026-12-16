/** Counts only ACTIVE reading seconds. Rules (docs/ANALYTICS_PLAN.md):
 *  - a second counts only while the tab is visible AND the person did something in the last 60 s;
 *  - after 5 minutes without activity the session ends and the next activity starts a new one.
 *  Pure logic with an injectable clock so it can be tested without waiting. */
export const ACTIVE_WINDOW_MS = 60_000;
export const SESSION_IDLE_MS = 5 * 60_000;
const MAX_TICK_MS = 2_000;   // a throttled or suspended timer must not add a big lump of time

export interface SessionSnapshot { id: string; activeSeconds: number; pagesVisited: number }

export class ActiveTimer {
  private id: string;
  private activeMs = 0;
  private lastActivity: number;
  private lastTick: number;
  private pages = new Set<number>();
  private reported = 0;

  constructor(private now: () => number = Date.now, private newId: () => string = () => crypto.randomUUID()) {
    this.id = this.newId();
    this.lastActivity = this.lastTick = this.now();
  }

  /** The person did something (page turn, key, tap, scroll, text selection). */
  activity(page?: number): void {
    const t = this.now();
    this.lastActivity = t;
    if (page !== undefined) this.pages.add(page);
  }

  /** Call about once a second. Returns the finished session if it just ended from inactivity. */
  tick(visible: boolean): SessionSnapshot | null {
    const t = this.now();
    const dt = Math.min(Math.max(t - this.lastTick, 0), MAX_TICK_MS);
    this.lastTick = t;
    if (visible && t - this.lastActivity <= ACTIVE_WINDOW_MS) this.activeMs += dt;
    if (t - this.lastActivity > SESSION_IDLE_MS && this.activeMs > 0) {
      const done = this.snapshot();
      this.id = this.newId();
      this.activeMs = 0;
      this.reported = 0;
      this.pages.clear();
      return done;
    }
    return null;
  }

  snapshot(): SessionSnapshot {
    return { id: this.id, activeSeconds: Math.floor(this.activeMs / 1000), pagesVisited: Math.max(this.pages.size, 1) };
  }

  /** Something new worth sending since the last successful report? */
  hasUnreported(): boolean { return this.snapshot().activeSeconds > this.reported; }
  markReported(seconds: number): void { this.reported = Math.max(this.reported, seconds); }
}
