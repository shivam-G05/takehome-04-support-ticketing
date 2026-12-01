import { describe, expect, it } from "vitest";
import {
  afterPriorityChange,
  afterStatusChange,
  elapsedSeconds,
  hasAlert,
  newClock,
  slaHealth,
  TARGET_S,
} from "../../src/domain/sla.js";

const T0 = new Date("2026-11-02T09:00:00Z");
const at = (hours: number) => new Date(T0.getTime() + hours * 3600_000);

describe("SLA clock", () => {
  it("starts running on a new ticket, due after the priority's target", () => {
    const clock = newClock("high", T0);
    expect(clock).toEqual({ cycle: 1, elapsedS: 0, runningSince: T0, dueAt: at(4) });
  });

  it("pauses in Pending and resumes where it left off", () => {
    let clock = newClock("normal", T0); // 24h target
    clock = afterStatusChange(clock, "normal", "new", "open", at(1)); // still running
    expect(clock.runningSince).toEqual(T0);

    clock = afterStatusChange(clock, "normal", "open", "pending", at(2));
    expect(clock).toEqual({ cycle: 1, elapsedS: 2 * 3600, runningSince: null, dueAt: null });

    // Eight hours waiting on the customer don't count.
    clock = afterStatusChange(clock, "normal", "pending", "open", at(10));
    expect(clock.dueAt).toEqual(at(10 + 22));
    expect(elapsedSeconds(clock, at(11))).toBe(3 * 3600);
  });

  it("stops at Resolved and starts a fresh cycle on reopen", () => {
    let clock = newClock("urgent", T0);
    clock = afterStatusChange(clock, "urgent", "new", "open", at(0.5));
    clock = afterStatusChange(clock, "urgent", "open", "resolved", at(2));
    expect(clock.dueAt).toBeNull();
    expect(clock.elapsedS).toBe(2 * 3600);

    clock = afterStatusChange(clock, "urgent", "resolved", "open", at(5));
    expect(clock).toEqual({ cycle: 2, elapsedS: 0, runningSince: at(5), dueAt: at(6) });
  });

  it("keeps time already used when the priority changes", () => {
    let clock = newClock("low", T0); // 72h
    clock = afterStatusChange(clock, "low", "new", "open", at(1));
    clock = afterStatusChange(clock, "low", "open", "pending", at(3)); // 3h used
    clock = afterStatusChange(clock, "low", "pending", "open", at(10));
    clock = afterPriorityChange(clock, "high"); // 4h target, 3h used → 1h left from 10h
    expect(clock.dueAt).toEqual(at(11));
  });

  it("leaves a paused clock alone on priority change", () => {
    let clock = afterStatusChange(newClock("low", T0), "low", "new", "open", at(1));
    clock = afterStatusChange(clock, "low", "open", "pending", at(2));
    expect(afterPriorityChange(clock, "urgent")).toEqual(clock);
  });
});

describe("slaHealth", () => {
  const clock = newClock("urgent", T0); // due at T0 + 1h; at risk in the last 15 min

  it.each([
    [0, "on_track"],
    [0.74, "on_track"],
    [0.75, "at_risk"],
    [0.99, "at_risk"],
    [1, "breached"],
    [30, "breached"],
  ] as const)("at +%sh it is %s", (hours, health) => {
    expect(slaHealth(clock, "urgent", at(hours))).toBe(health);
  });

  it("never alerts on a paused clock, even one that already breached", () => {
    const late = afterStatusChange(clock, "urgent", "new", "open", at(3));
    const paused = afterStatusChange(late, "urgent", "open", "pending", at(3));
    expect(paused.elapsedS).toBeGreaterThan(TARGET_S.urgent);
    expect(slaHealth(paused, "urgent", at(4))).toBe("paused");
    expect(hasAlert(slaHealth(paused, "urgent", at(4)))).toBe(false);
  });
});
