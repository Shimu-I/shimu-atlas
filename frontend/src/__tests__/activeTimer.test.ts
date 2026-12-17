import { describe, expect, it } from "vitest";
import { ACTIVE_WINDOW_MS, ActiveTimer, SESSION_IDLE_MS } from "../lib/activeTimer";
import { formatDuration } from "../lib/bookmarks";

function setup() {
  let t = 1_000_000;
  let n = 0;
  const timer = new ActiveTimer(() => t, () => `s${++n}`);
  /** Advance the clock one second at a time, ticking like the real 1 s interval. */
  const run = (seconds: number, visible = true) => {
    const ended = [];
    for (let i = 0; i < seconds; i++) { t += 1000; const e = timer.tick(visible); if (e) ended.push(e); }
    return ended;
  };
  return { timer, run, advance: (ms: number) => { t += ms; } };
}

describe("ActiveTimer", () => {
  it("counts seconds only while there was recent activity", () => {
    const { timer, run } = setup();
    timer.activity(1);
    run(30);
    expect(timer.snapshot().activeSeconds).toBe(30);
    run(60);                       // 90 s since the last action: only the first 60 s of the window count
    expect(timer.snapshot().activeSeconds).toBe(60);
  });

  it("does not count time while the tab is hidden, even with earlier activity", () => {
    const { timer, run } = setup();
    timer.activity(1);
    run(20, false);
    expect(timer.snapshot().activeSeconds).toBe(0);
    run(5, true);
    expect(timer.snapshot().activeSeconds).toBe(5);
  });

  it("an open but untouched book counts at most the 60 s window", () => {
    const { timer, run } = setup();
    timer.activity(1);
    run(ACTIVE_WINDOW_MS / 1000 + 120);
    expect(timer.snapshot().activeSeconds).toBe(ACTIVE_WINDOW_MS / 1000);
  });

  it("ends the session after 5 idle minutes and starts a fresh one", () => {
    const { timer, run } = setup();
    timer.activity(3);
    run(10);
    const ended = run(SESSION_IDLE_MS / 1000 + 5);
    expect(ended).toHaveLength(1);
    expect(ended[0]).toMatchObject({ id: "s1", activeSeconds: 60 });
    timer.activity(4);
    run(3);
    expect(timer.snapshot()).toMatchObject({ id: "s2", activeSeconds: 3, pagesVisited: 1 });
  });

  it("a suspended timer (laptop slept) does not add a big lump of time", () => {
    const { timer, advance } = setup();
    timer.activity(1);
    advance(50_000);               // one tick arrives 50 s late
    timer.activity(1);
    timer.tick(true);
    expect(timer.snapshot().activeSeconds).toBeLessThanOrEqual(2);
  });

  it("counts distinct pages visited and tracks what is unreported", () => {
    const { timer, run } = setup();
    [1, 2, 2, 3].forEach((p) => timer.activity(p));
    run(5);
    expect(timer.snapshot().pagesVisited).toBe(3);
    expect(timer.hasUnreported()).toBe(true);
    timer.markReported(5);
    expect(timer.hasUnreported()).toBe(false);
  });
});

describe("formatDuration", () => {
  it("is readable", () => {
    expect(formatDuration(0)).toBe("less than a minute");
    expect(formatDuration(59)).toBe("less than a minute");
    expect(formatDuration(600)).toBe("10 min");
    expect(formatDuration(3725)).toBe("1 h 2 min");
  });
});
