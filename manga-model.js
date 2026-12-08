// Calendar arithmetic uses date-only UTC values so DST cannot move a volume to another week.
const DAY = 86400000;
export const dateKey = (date) => date.toISOString().slice(0, 10);
export function todayKey(now = new Date()) {
  return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, "0")}-${String(now.getDate()).padStart(2, "0")}`;
}
export function monday(key) {
  const date = new Date(`${key}T00:00:00Z`);
  date.setUTCDate(date.getUTCDate() - ((date.getUTCDay() + 6) % 7));
  return dateKey(date);
}
export function yearWeeks(year) {
  const result = [];
  let time = Date.parse(`${monday(`${year}-01-01`)}T00:00:00Z`);
  const end = Date.parse(`${year}-12-31T00:00:00Z`);
  while (time <= end) {
    result.push(dateKey(new Date(time)));
    time += 7 * DAY;
  }
  return result;
}
export function emptyYear() {
  return {
    goal: 80,
    baseline: 0,
    startedWeek: null,
    mangas: [],
    logs: [],
    weeks: {},
  };
}
export function emptyState() {
  return { revision: 0, username: "ChuckySRB", years: {} };
}
export function completedVolumes(year, manga) {
  return new Set([
    ...Array.from({ length: manga.priorVolumes }, (_, i) => i + 1),
    ...year.logs
      .filter((log) => log.mangaId === manga.id)
      .map((log) => log.volume),
  ]);
}
export function unreadVolumes(year) {
  return year.mangas
    .filter((m) => !m.archived)
    .flatMap((m) => {
      const completed = completedVolumes(year, m);
      return Array.from({ length: m.totalVolumes }, (_, i) => ({
        mangaId: m.id,
        volume: i + 1,
      })).filter((v) => !completed.has(v.volume));
    });
}
export const volumeKey = (volume) => `${volume.mangaId}:${volume.volume}`;
export function planYear(year, yearNumber, today = todayKey()) {
  const weeks = yearWeeks(yearNumber);
  const current = monday(today);
  const first =
    yearNumber < Number(today.slice(0, 4))
      ? -1
      : weeks.findIndex((week) => week >= current);
  const queue = unreadVolumes(year);
  const completed = year.baseline + year.logs.length;
  const remainingGoal = Math.max(0, year.goal - completed);
  const remaining = Math.max(remainingGoal, queue.length);
  const schedule = structuredClone(year.weeks);
  if (first !== -1) {
    const count = weeks.length - first;
    const logged = year.logs.filter((log) => log.week === weeks[first]).length;
    // Include volumes already read this week; ticking a volume must not lower its weekly target.
    const target = Math.max(
      schedule[weeks[first]]?.target || 0,
      Math.ceil((remaining + logged) / count),
    );
    const firstSlots =
      count === 1
        ? remaining
        : Math.min(remaining, Math.max(0, target - logged));
    const rest = remaining - firstSlots;
    let cursor = 0;
    for (let i = 0; i < count; i++) {
      const slots =
        i === 0
          ? firstSlots
          : Math.ceil((rest * i) / (count - 1)) -
            Math.ceil((rest * (i - 1)) / (count - 1));
      const volumes = queue.slice(cursor, cursor + slots);
      cursor += volumes.length;
      const alreadyRead = year.logs.filter(
        (log) => log.week === weeks[first + i],
      ).length;
      schedule[weeks[first + i]] = {
        target: slots + alreadyRead,
        volumes,
        ...(schedule[weeks[first + i]]?.recorded ? { recorded: true } : {}),
      };
    }
  }
  return {
    schedule,
    weeks,
    completed,
    remainingGoal,
    remainingQueue: queue.length,
    weeksLeft: first === -1 ? 0 : weeks.length - first,
    goalPace: first === -1 ? 0 : remainingGoal / (weeks.length - first),
    queuePace: first === -1 ? 0 : queue.length / (weeks.length - first),
    pace: first === -1 ? 0 : remaining / (weeks.length - first),
    unfilled: Math.max(0, remainingGoal - queue.length),
  };
}
export function weekStatus(year, week, plan, today = todayKey()) {
  if (week > monday(today)) return "future";
  const logs = year.logs.filter((log) => log.week === week).length;
  if (
    !logs &&
    (!year.startedWeek || week < year.startedWeek) &&
    !year.weeks[week]?.recorded
  )
    return "unknown";
  if (!logs) return "zero";
  return logs >= Math.max(1, plan.schedule[week]?.target || 0)
    ? "met"
    : "partial";
}

function integer(value, min, max, label) {
  if (!Number.isInteger(value) || value < min || value > max)
    throw new Error(
      `${label} must be a whole number between ${min} and ${max}.`,
    );
}
function string(value, max, label) {
  if (typeof value !== "string" || value.length > max)
    throw new Error(`Invalid ${label}.`);
}
export function validateState(state) {
  if (!state || typeof state !== "object" || Array.isArray(state))
    throw new Error("Invalid manga data.");
  integer(state.revision, 0, Number.MAX_SAFE_INTEGER - 1, "Revision");
  string(state.username, 100, "AniList username");
  if (
    !state.years ||
    typeof state.years !== "object" ||
    Array.isArray(state.years) ||
    Object.keys(state.years).length > 301
  )
    throw new Error("Invalid years.");
  for (const [key, year] of Object.entries(state.years)) {
    if (!/^\d{4}$/.test(key)) throw new Error("Invalid year.");
    integer(Number(key), 1900, 2200, "Year");
    const weeks = new Set(yearWeeks(Number(key)));
    integer(year.goal, 1, 100000, "Yearly goal");
    integer(year.baseline, 0, 100000, "Yearly progress");
    if (year.startedWeek !== null && !weeks.has(year.startedWeek))
      throw new Error("Invalid tracking start week.");
    if (!Array.isArray(year.mangas) || year.mangas.length > 2000)
      throw new Error("Invalid reading list.");
    const ids = new Map();
    for (const manga of year.mangas) {
      integer(manga.id, 1, 2147483647, "AniList ID");
      if (ids.has(manga.id))
        throw new Error("Manga appears twice in this year.");
      string(manga.title, 500, "manga title");
      string(manga.cover, 2000, "cover URL");
      if (manga.cover && !/^https:\/\//.test(manga.cover))
        throw new Error("Cover URLs must use HTTPS.");
      integer(manga.totalVolumes, 1, 10000, "Total volumes");
      integer(
        manga.priorVolumes,
        0,
        manga.totalVolumes,
        "Previously completed volumes",
      );
      if (typeof manga.archived !== "boolean")
        throw new Error("Invalid archived flag.");
      ids.set(manga.id, manga);
    }
    if (!Array.isArray(year.logs) || year.logs.length > 100000)
      throw new Error("Invalid reading records.");
    const seen = new Set();
    for (const log of year.logs) {
      const manga = ids.get(log.mangaId);
      if (!manga)
        throw new Error("Reading record references an unknown manga.");
      integer(
        log.volume,
        manga.priorVolumes + 1,
        manga.totalVolumes,
        "Logged volume",
      );
      if (
        !weeks.has(log.week) ||
        log.week > monday(todayKey()) ||
        Number(key) > Number(todayKey().slice(0, 4))
      )
        throw new Error(
          "Reading records must belong to a past or current week in this year.",
        );
      if (seen.has(volumeKey(log)))
        throw new Error("A volume cannot be logged twice.");
      seen.add(volumeKey(log));
    }
    if (
      !year.weeks ||
      typeof year.weeks !== "object" ||
      Array.isArray(year.weeks)
    )
      throw new Error("Invalid weekly plans.");
    for (const [week, entry] of Object.entries(year.weeks)) {
      if (!weeks.has(week)) throw new Error("Invalid plan week.");
      integer(entry.target, 0, 20000000, "Weekly target");
      if (!Array.isArray(entry.volumes) || entry.volumes.length > 20000000)
        throw new Error("Invalid planned volumes.");
      for (const volume of entry.volumes) {
        integer(volume.mangaId, 1, 2147483647, "Planned manga ID");
        integer(volume.volume, 1, 10000, "Planned volume");
      }
      if (entry.recorded !== undefined && typeof entry.recorded !== "boolean")
        throw new Error("Invalid week record.");
    }
  }
  return state;
}
