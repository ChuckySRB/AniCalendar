import { describe, test, expect } from "bun:test";
import { mkdtemp, readFile, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
import {
  emptyState,
  emptyYear,
  monday,
  yearWeeks,
  planYear,
  weekStatus,
  validateState,
  unreadVolumes,
  volumeKey,
} from "../manga-model.js";
import { mangaStore } from "../manga-store.js";

const manga = (id, totalVolumes, priorVolumes = 0) => ({
  id,
  title: `Manga ${id}`,
  cover: "",
  totalVolumes,
  priorVolumes,
  archived: false,
});
const allScheduled = (plan) =>
  plan.weeks.flatMap((week) => plan.schedule[week]?.volumes || []);

describe("weekly reading plans", () => {
  test("date-only weeks include every day at year boundaries, including leap years", () => {
    for (let year = 2020; year <= 2032; year++) {
      const weeks = yearWeeks(year);
      expect(weeks[0]).toBe(monday(`${year}-01-01`));
      expect(weeks.at(-1)).toBe(monday(`${year}-12-31`));
      expect(weeks.every((week) => new Date(week).getUTCDay() === 1)).toBe(
        true,
      );
    }
    expect(monday("2026-10-25")).toBe("2026-10-19");
  });
  test("30/80 begun late in the year leaves old weeks unknown and fills exactly 50 slots", () => {
    const year = {
      ...emptyYear(),
      baseline: 30,
      startedWeek: "2026-10-19",
      mangas: [manga(1, 50)],
    };
    const plan = planYear(year, 2026, "2026-10-19");
    expect(plan.remainingGoal).toBe(50);
    expect(plan.weeksLeft).toBe(11);
    expect(plan.pace).toBeCloseTo(50 / 11);
    expect(allScheduled(plan)).toHaveLength(50);
    expect(
      Object.values(plan.schedule).reduce((sum, week) => sum + week.target, 0),
    ).toBe(50);
    expect(weekStatus(year, "2026-10-12", plan, "2026-10-19")).toBe("unknown");
    expect(weekStatus(year, "2026-10-19", plan, "2026-10-19")).toBe("zero");
  });
  test("reordering resumes manga one at volume seven after all five volumes of manga two", () => {
    const year = {
      ...emptyYear(),
      goal: 9,
      mangas: [manga(1, 10, 6), manga(2, 5)],
    };
    const before = planYear(year, 2026, "2026-12-28");
    expect(allScheduled(before).map(volumeKey)).toEqual([
      "1:7",
      "1:8",
      "1:9",
      "1:10",
      "2:1",
      "2:2",
      "2:3",
      "2:4",
      "2:5",
    ]);
    year.mangas.reverse();
    const after = planYear(year, 2026, "2026-12-28");
    expect(allScheduled(after).map(volumeKey)).toEqual([
      "2:1",
      "2:2",
      "2:3",
      "2:4",
      "2:5",
      "1:7",
      "1:8",
      "1:9",
      "1:10",
    ]);
  });
  test("logging a volume keeps this week’s target stable and never schedules it again", () => {
    const year = { ...emptyYear(), goal: 10, mangas: [manga(1, 10)] };
    const before = planYear(year, 2026, "2026-12-21");
    year.weeks = before.schedule;
    year.logs.push({ mangaId: 1, volume: 1, week: "2026-12-21" });
    const after = planYear(year, 2026, "2026-12-21");
    expect(after.schedule["2026-12-21"].target).toBe(
      before.schedule["2026-12-21"].target,
    );
    expect(after.schedule["2026-12-21"].volumes).toHaveLength(4);
    expect(allScheduled(after)).toHaveLength(9);
    expect(allScheduled(after).map(volumeKey)).not.toContain("1:1");
    expect(after.completed).toBe(1);
  });
  test("backdated logs and completed gaps survive reordering", () => {
    const year = {
      ...emptyYear(),
      goal: 9,
      mangas: [manga(2, 5), manga(1, 10, 6)],
      logs: [{ mangaId: 1, volume: 8, week: "2026-12-14" }],
    };
    expect(unreadVolumes(year).map(volumeKey)).toEqual([
      "2:1",
      "2:2",
      "2:3",
      "2:4",
      "2:5",
      "1:7",
      "1:9",
      "1:10",
    ]);
    expect(planYear(year, 2026, "2026-12-21").completed).toBe(1);
  });
  test("missed weeks roll their unread volumes forward and retain past snapshots", () => {
    const year = { ...emptyYear(), goal: 10, mangas: [manga(1, 10)] };
    year.weeks = planYear(year, 2026, "2026-12-14").schedule;
    const oldWeek = structuredClone(year.weeks["2026-12-14"]);
    const later = planYear(year, 2026, "2026-12-21");
    expect(later.schedule["2026-12-14"]).toEqual(oldWeek);
    expect(later.schedule["2026-12-21"].target).toBe(5);
    expect(
      later.weeks
        .filter((w) => w >= "2026-12-21")
        .flatMap((w) => later.schedule[w].volumes),
    ).toHaveLength(10);
  });
  test("goal shortages reserve slots, and queues longer than the goal are fully scheduled", () => {
    const short = planYear(
      { ...emptyYear(), goal: 20, mangas: [manga(1, 5)] },
      2026,
      "2026-12-21",
    );
    expect(short.unfilled).toBe(15);
    expect(allScheduled(short)).toHaveLength(5);
    expect(
      Object.values(short.schedule).reduce((n, w) => n + w.target, 0),
    ).toBe(20);
    const long = planYear(
      { ...emptyYear(), goal: 3, mangas: [manga(1, 10)] },
      2026,
      "2026-12-21",
    );
    expect(long.pace).toBe(5);
    expect(long.goalPace).toBe(1.5);
    expect(allScheduled(long)).toHaveLength(10);
  });
  test("heatmap distinguishes missing, zero, below target, met, and future", () => {
    const year = {
      ...emptyYear(),
      startedWeek: "2026-10-05",
      mangas: [manga(1, 10)],
      weeks: { "2026-10-05": { target: 2, volumes: [], recorded: true } },
    };
    let plan = planYear(year, 2026, "2026-10-19");
    expect(weekStatus(year, "2026-09-28", plan, "2026-10-19")).toBe("unknown");
    expect(weekStatus(year, "2026-10-05", plan, "2026-10-19")).toBe("zero");
    year.logs.push({ mangaId: 1, volume: 1, week: "2026-10-05" });
    expect(weekStatus(year, "2026-10-05", plan, "2026-10-19")).toBe("partial");
    year.logs.push({ mangaId: 1, volume: 2, week: "2026-10-05" });
    expect(weekStatus(year, "2026-10-05", plan, "2026-10-19")).toBe("met");
    expect(weekStatus(year, "2026-10-26", plan, "2026-10-19")).toBe("future");
  });
  test("explicit zero records survive replanning the current week", () => {
    const year = emptyYear();
    year.weeks["2026-10-19"] = { target: 2, volumes: [], recorded: true };
    expect(
      planYear(year, 2026, "2026-10-19").schedule["2026-10-19"].recorded,
    ).toBe(true);
  });
  test("removing a manga retains reading history without scheduling its unread volumes", () => {
    const year = {
      ...emptyYear(),
      mangas: [{ ...manga(1, 10), archived: true }],
      logs: [{ mangaId: 1, volume: 1, week: "2026-10-19" }],
    };
    expect(unreadVolumes(year)).toEqual([]);
    expect(planYear(year, 2026, "2026-10-19").completed).toBe(1);
  });
  test("ended years have no remaining pace, and future years include the full year", () => {
    expect(planYear(emptyYear(), 2025, "2026-01-01").weeksLeft).toBe(0);
    expect(planYear(emptyYear(), 2027, "2026-12-28").weeksLeft).toBe(
      yearWeeks(2027).length,
    );
  });
});

describe("storage and validation", () => {
  test("rejects duplicate records, impossible progress, unknown manga, and future reading weeks", () => {
    const state = emptyState();
    const year = (state.years[2025] = {
      ...emptyYear(),
      mangas: [manga(1, 10)],
      logs: [{ mangaId: 1, volume: 1, week: "2025-10-20" }],
    });
    expect(() => validateState(state)).not.toThrow();
    year.logs.push({ ...year.logs[0] });
    expect(() => validateState(state)).toThrow("twice");
    year.logs.pop();
    year.mangas[0].priorVolumes = 11;
    expect(() => validateState(state)).toThrow();
    year.mangas[0].priorVolumes = 0;
    year.logs[0].mangaId = 2;
    expect(() => validateState(state)).toThrow("unknown manga");
    state.years[2200] = {
      ...emptyYear(),
      mangas: [manga(1, 10)],
      logs: [{ mangaId: 1, volume: 1, week: yearWeeks(2200)[0] }],
    };
    year.logs = [];
    expect(() => validateState(state)).toThrow("past or current");
  });
  test("serializes concurrent writes, rejects stale devices, and preserves the last good data", async () => {
    const directory = await mkdtemp(join(tmpdir(), "manga-store-"));
    try {
      const file = join(directory, "manga.json");
      const store = mangaStore(file);
      const first = await store.read();
      expect(first.revision).toBe(0);
      const [a, b] = await Promise.allSettled([
        store.update({ ...first, username: "First" }),
        store.update({ ...first, username: "Second" }),
      ]);
      expect(a.status).toBe("fulfilled");
      expect(b.status).toBe("rejected");
      expect(b.reason.status).toBe(409);
      const stored = JSON.parse(await readFile(file, "utf8"));
      expect(stored.username).toBe("First");
      expect(stored.revision).toBe(1);
      await writeFile(file, "{broken");
      await expect(store.read()).rejects.toThrow();
      await expect(store.update({ ...first, revision: 1 })).rejects.toThrow();
      expect(await readFile(file, "utf8")).toBe("{broken");
    } finally {
      await rm(directory, { recursive: true, force: true });
    }
  });
});
