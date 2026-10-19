import {
  todayKey,
  monday,
  yearWeeks,
  emptyYear,
  completedVolumes,
  unreadVolumes,
  volumeKey,
  planYear,
  weekStatus,
} from "./manga-model.js";

const $ = (id) => document.getElementById(id);
const escapeHTML = (text) =>
  String(text ?? "").replace(
    /[&<>"']/g,
    (char) =>
      ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" })[
        char
      ],
  );
const fmt = (value) =>
  new Intl.NumberFormat(undefined, { maximumFractionDigits: 2 }).format(value);
let state;
let yearNumber = new Date().getFullYear();
let selectedWeek = monday(todayKey());
let busy = false;
let library = [];
let libraryUser = "";
let picked;
let editing = false;
let pendingVolume;
let draggedId = null;
let dateAtRender = todayKey();

const getYear = () => state.years[yearNumber] || emptyYear();
const findManga = (id) => getYear().mangas.find((m) => m.id === Number(id));
const readCount = (year, week) =>
  year.logs.filter((log) => log.week === week).length;
function weekLabel(week, short = false) {
  const start = new Date(`${week}T00:00:00Z`);
  const end = new Date(start.getTime() + 6 * 86400000);
  const first = new Date(
    Math.max(start.getTime(), Date.parse(`${yearNumber}-01-01T00:00:00Z`)),
  );
  const last = new Date(
    Math.min(end.getTime(), Date.parse(`${yearNumber}-12-31T00:00:00Z`)),
  );
  const format = (date) =>
    date.toLocaleDateString(undefined, {
      month: short ? "short" : "short",
      day: "numeric",
      timeZone: "UTC",
    });
  return `${format(first)} – ${format(last)}`;
}
function notify(message, error = false) {
  $("notice").hidden = !message;
  $("notice").className = error ? "error" : "";
  $("notice").textContent = message;
}
function image(manga, className = "cover") {
  return manga.cover
    ? `<img class="${className}" src="${escapeHTML(manga.cover)}" alt="" loading="lazy" referrerpolicy="no-referrer" />`
    : `<span class="${className}" aria-hidden="true"></span>`;
}
function mangaSummary(manga, extra = "") {
  return `${image(manga)}<div><strong>${escapeHTML(manga.title)}</strong>${extra}<a href="https://anilist.co/manga/${manga.id}" target="_blank" rel="noopener noreferrer">View on AniList ↗</a></div>`;
}
async function responseJSON(response) {
  const data = await response.json().catch(() => ({}));
  if (!response.ok)
    throw new Error(data.error || `Request failed (HTTP ${response.status}).`);
  return data;
}
async function load() {
  if (busy) return;
  busy = true;
  $("reload").disabled = true;
  try {
    state = await responseJSON(
      await fetch("/api/manga", { cache: "no-store" }),
    );
    $("username").value = state.username;
    $("content").hidden = false;
    $("loading").hidden = true;
    $("app").setAttribute("aria-busy", "false");
    notify(
      state.years[yearNumber]?.startedWeek
        ? ""
        : "Start your reading arc: set a yearly goal and your progress so far, then add manga to your queue.",
    );
    render();
  } catch (error) {
    notify(
      `Could not load your reading progress: ${error.message} Use Reload to try again.`,
      true,
    );
  } finally {
    busy = false;
    $("reload").disabled = false;
  }
}
async function save(change, { start = true } = {}) {
  if (busy || !state) return false;
  busy = true;
  document.body.classList.add("saving");
  const submitButtons = [
    ...document.querySelectorAll('dialog button[type="submit"]'),
  ];
  submitButtons.forEach((button) => (button.disabled = true));
  try {
    const draft = structuredClone(state);
    if (start) {
      const year = (draft.years[yearNumber] ||= emptyYear());
      if (!year.startedWeek) {
        const weeks = yearWeeks(yearNumber);
        year.startedWeek = weeks.includes(monday(todayKey()))
          ? monday(todayKey())
          : yearNumber < new Date().getFullYear()
            ? weeks.at(-1)
            : weeks[0];
      }
    }
    change(draft, draft.years[yearNumber]);
    if (start) {
      const year = draft.years[yearNumber];
      year.weeks = planYear(year, yearNumber).schedule;
    }
    state = await responseJSON(
      await fetch("/api/manga", {
        method: "PUT",
        headers: { "Content-Type": "application/json" },
        body: JSON.stringify(draft),
      }),
    );
    notify("");
    render();
    return true;
  } catch (error) {
    notify(`Could not save: ${error.message}`, true);
    const open = document.querySelector("dialog[open] .form-error");
    if (open) open.textContent = error.message;
    return false;
  } finally {
    busy = false;
    document.body.classList.remove("saving");
    submitButtons.forEach((button) => (button.disabled = false));
  }
}
function render() {
  const year = getYear();
  const plan = planYear(year, yearNumber);
  const current = monday(todayKey());
  const weeks = plan.weeks;
  if (!weeks.includes(selectedWeek))
    selectedWeek = weeks.includes(current)
      ? current
      : yearNumber < new Date().getFullYear()
        ? weeks.at(-1)
        : weeks[0];
  $("yearInput").value = yearNumber;
  $("goalYear").textContent = yearNumber;
  $("readTotal").textContent = fmt(plan.completed);
  $("goalTotal").textContent = fmt(year.goal);
  const percent = Math.min(100, (plan.completed / year.goal) * 100);
  $("xpFill").style.width = `${percent}%`;
  $("goalBar").setAttribute("aria-valuemax", year.goal);
  $("goalBar").setAttribute(
    "aria-valuenow",
    Math.min(plan.completed, year.goal),
  );
  $("goalBar").setAttribute(
    "aria-valuetext",
    `${plan.completed} of ${year.goal} volumes read`,
  );
  $("progressPercent").textContent =
    `${fmt((plan.completed / year.goal) * 100)}% COMPLETE`;
  $("goalCaption").textContent = plan.remainingGoal
    ? `${fmt(plan.remainingGoal)} volumes until your year quest is complete`
    : "Year quest cleared! Every next volume is bonus XP.";
  $("rank").textContent =
    percent >= 100
      ? "YEAR QUEST CLEARED ✦"
      : percent >= 75
        ? "FINAL ARC"
        : percent >= 50
          ? "STORY SEEKER"
          : percent >= 25
            ? "PAGE TURNER"
            : "THE FIRST CHAPTER";
  $("pace").textContent = plan.weeksLeft ? fmt(plan.pace) : "—";
  $("paceNote").textContent = plan.weeksLeft
    ? `${fmt(plan.goalPace)} for your goal · ${fmt(plan.queuePace)} for the queue`
    : "Year ended · history is still editable";
  $("weeksLeft").textContent = plan.weeksLeft;
  $("queueVolumes").textContent = fmt(plan.remainingQueue);
  $("queueNote").textContent = plan.unfilled
    ? `Add ${fmt(plan.unfilled)} more volumes to fill your goal`
    : plan.remainingQueue > plan.remainingGoal
      ? "Queue extends beyond your annual goal"
      : "Your goal is covered by your queue";
  $("weekRead").textContent = readCount(year, current);
  const currentTarget = plan.schedule[current]?.target || 0;
  $("weekTarget").textContent = `/ ${currentTarget} volumes`;
  $("weekNote").textContent = !weeks.includes(current)
    ? "Viewing a different reading year"
    : `${Math.max(0, currentTarget - readCount(year, current))} left in this week’s plan`;
  $("currentWeek").disabled = !weeks.includes(current);
  $("yearRange").textContent =
    `JAN — DEC ${yearNumber} · ${weeks.length} WEEKS`;
  const statusText = {
    unknown: "No records",
    zero: "Zero volumes",
    partial: "Below target",
    met: "Target met or exceeded",
    future: "Upcoming",
  };
  $("heatmap").innerHTML = weeks
    .map((week, index) => {
      const status = weekStatus(year, week, plan);
      const label = `Week ${index + 1}, ${weekLabel(week)}: ${readCount(year, week)} read, target ${plan.schedule[week]?.target || 0}. ${statusText[status]}`;
      return `<button class="${status}${week === current ? " current" : ""}${week === selectedWeek ? " selected" : ""}" data-week="${week}" title="${escapeHTML(label)}" aria-label="${escapeHTML(label)}" aria-pressed="${week === selectedWeek}">${String(index + 1).padStart(2, "0")}</button>`;
    })
    .join("");
  renderWeek(year, plan);
  renderQueue(year);
  renderHistory(year, weeks);
  dateAtRender = todayKey();
}
function renderWeek(year, plan) {
  const current = monday(todayKey());
  const index = plan.weeks.indexOf(selectedWeek);
  const entry = plan.schedule[selectedWeek] || { target: 0, volumes: [] };
  const logs = year.logs.filter((log) => log.week === selectedWeek);
  const target = entry.target;
  $("weekEyebrow").textContent =
    selectedWeek === current
      ? "YOUR CURRENT READING ARC"
      : selectedWeek > current
        ? "A PREVIEW OF YOUR NEXT ARC"
        : "YOUR READING ARCHIVE";
  $("weekHeading").textContent =
    `Week ${index + 1} · ${weekLabel(selectedWeek)}`;
  $("weekSummary").textContent =
    `${logs.length} read · ${target} planned${selectedWeek === current ? " · You’re here" : ""}`;
  $("previousWeek").disabled = index <= 0;
  $("nextWeek").disabled = index >= plan.weeks.length - 1;
  $("recordZero").hidden = selectedWeek > current || logs.length > 0;
  $("recordZero").disabled = Boolean(entry.recorded);
  $("recordZero").textContent = entry.recorded
    ? "0 volumes recorded"
    : "Record 0 volumes";
  const seen = new Set(logs.map(volumeKey));
  const volumes = [
    ...logs.map((log) => ({ ...log, read: true })),
    ...entry.volumes.filter((v) => !seen.has(volumeKey(v))),
  ];
  $("weekVolumes").innerHTML = volumes
    .map((volume) => {
      const manga = year.mangas.find((m) => m.id === volume.mangaId);
      if (!manga) return "";
      const log = year.logs.find((log) => volumeKey(log) === volumeKey(volume));
      const previouslyRead = volume.volume <= manga.priorVolumes;
      const completedElsewhere = log && log.week !== selectedWeek;
      const read = Boolean(log || previouslyRead);
      const detail = log
        ? `Read · Week ${plan.weeks.indexOf(log.week) + 1}`
        : previouslyRead
          ? "Previously completed"
          : selectedWeek < current
            ? "Planned · not logged here"
            : "Click to mark as read";
      return `<button class="volume-card${read ? " read" : ""}${completedElsewhere ? " carried" : ""}" data-log="${volume.mangaId}:${volume.volume}" ${previouslyRead ? "disabled" : ""} aria-label="${escapeHTML(manga.title)}, volume ${volume.volume}. ${escapeHTML(detail)}"><span class="volume-check" aria-hidden="true">${read ? "✓" : "+"}</span>${image(manga)}<div class="volume-info"><strong title="${escapeHTML(manga.title)}">${escapeHTML(manga.title)}</strong><span>VOLUME ${volume.volume}</span><span>${detail}</span></div></button>`;
    })
    .join("");
  $("weekEmpty").hidden = volumes.length > 0;
  $("weekEmpty").textContent =
    selectedWeek < current
      ? "No individual volumes recorded for this week. Earlier progress stays in your annual total; no reading dates are invented."
      : !plan.remainingQueue
        ? "Your next chapter is waiting. Add manga to fill your weekly plan."
        : "A little breathing room. No volumes are scheduled for this week.";
  const unfilled = Math.max(0, target - logs.length - entry.volumes.length);
  $("unassigned").hidden = !unfilled || selectedWeek < current;
  $("unassigned").textContent =
    `${unfilled} ${unfilled === 1 ? "reading slot needs" : "reading slots need"} a manga. Add more volumes to your queue to complete this week’s plan.`;
}
function renderQueue(year) {
  const mangas = year.mangas.filter((manga) => !manga.archived);
  $("queueCount").textContent = mangas.length;
  $("queueEmpty").hidden = mangas.length > 0;
  $("queue").innerHTML = mangas
    .map((manga, index) => {
      const completed = completedVolumes(year, manga).size;
      const next = unreadVolumes({ ...year, mangas: [manga] })[0];
      return `<article class="queue-item${completed === manga.totalVolumes ? " finished" : ""}" draggable="true" data-manga="${manga.id}" aria-label="${escapeHTML(manga.title)}, position ${index + 1}"><div class="queue-cover">${image(manga)}<span class="queue-position">${String(index + 1).padStart(2, "0")}</span><button type="button" class="drag-handle" title="Drag to reorder. Or use the left and right buttons below." aria-label="Drag ${escapeHTML(manga.title)} to reorder">⠿</button></div><div class="queue-body"><a class="queue-title" href="https://anilist.co/manga/${manga.id}" target="_blank" rel="noopener noreferrer" title="${escapeHTML(manga.title)}">${escapeHTML(manga.title)} ↗</a><div class="mini-track"><span style="width:${(completed / manga.totalVolumes) * 100}%"></span></div><span class="queue-progress">${completed} / ${manga.totalVolumes} volumes completed</span><div class="queue-tools"><button data-move="-1" ${index === 0 ? "disabled" : ""} aria-label="Move ${escapeHTML(manga.title)} earlier">←</button><button data-edit="${manga.id}" aria-label="Edit ${escapeHTML(manga.title)}">Edit</button><button data-remove="${manga.id}" aria-label="Remove ${escapeHTML(manga.title)} from queue">×</button><button data-move="1" ${index === mangas.length - 1 ? "disabled" : ""} aria-label="Move ${escapeHTML(manga.title)} later">→</button></div>${next ? `<button class="queue-log" data-log="${volumeKey(next)}">＋ Log volume ${next.volume}</button>` : '<button class="queue-log" disabled>✓ Series complete</button>'}</div></article>`;
    })
    .join("");
}
function renderHistory(year, weeks) {
  $("historyCount").textContent =
    `${year.logs.length} logged · ${year.baseline} earlier / unassigned`;
  const logs = [...year.logs]
    .reverse()
    .sort((a, b) => b.week.localeCompare(a.week));
  $("history").innerHTML = logs.length
    ? logs
        .map((log) => {
          const manga = year.mangas.find((m) => m.id === log.mangaId);
          return `<div class="history-row">${image(manga)}<div class="history-title"><strong>${escapeHTML(manga.title)} · Vol. ${log.volume}</strong><small>Week ${weeks.indexOf(log.week) + 1} · ${weekLabel(log.week)}</small></div><button class="subtle" data-log="${volumeKey(log)}">Edit / undo</button></div>`;
        })
        .join("")
    : '<p class="muted">Your completed volumes will appear here. Existing yearly progress has no assigned reading weeks.</p>';
}
function openGoal() {
  if (!state) return;
  const year = getYear();
  $("goalInput").value = year.goal;
  $("annualProgress").value = year.baseline + year.logs.length;
  $("annualProgress").min = year.logs.length;
  $("baselineHelp").textContent =
    `${year.logs.length} volumes are individually logged. The rest is earlier or unassigned progress. This total includes logged volumes, so they won’t be counted twice.`;
  $("goalError").textContent = "";
  $("goalDialog").showModal();
}
async function fetchLibrary() {
  const user = state.username.trim();
  $("retryLibrary").hidden = true;
  $("pickerStatus").textContent = "Loading your AniList manga library…";
  $("mangaResults").innerHTML = "";
  if (libraryUser === user) {
    renderLibrary();
    return;
  }
  library = [];
  const query = `query MangaLibrary($userName: String!, $chunk: Int!) {
    MediaListCollection(userName: $userName, type: MANGA, chunk: $chunk, perChunk: 500) {
      hasNextChunk lists { name entries { status progressVolumes media {
        id title { userPreferred romaji english native } coverImage { large } volumes siteUrl format
      } } }
    }
  }`;
  try {
    const found = new Map();
    let chunk = 1;
    let more = true;
    while (more) {
      const response = await fetch("https://graphql.anilist.co", {
        method: "POST",
        headers: {
          "Content-Type": "application/json",
          Accept: "application/json",
        },
        body: JSON.stringify({ query, variables: { userName: user, chunk } }),
      });
      const result = await response.json();
      if (!response.ok || result.errors?.length)
        throw new Error(
          result.errors?.[0]?.message ||
            `AniList returned HTTP ${response.status}.`,
        );
      const collection = result.data?.MediaListCollection;
      if (!collection)
        throw new Error("No public manga library found for this username.");
      for (const list of collection.lists || []) {
        for (const entry of list.entries || []) {
          const media = entry.media;
          if (media && media.format !== "NOVEL")
            found.set(media.id, {
              id: media.id,
              title:
                media.title.userPreferred ||
                media.title.english ||
                media.title.romaji ||
                media.title.native ||
                `Manga ${media.id}`,
              search: Object.values(media.title)
                .filter(Boolean)
                .join(" ")
                .toLocaleLowerCase(),
              cover: media.coverImage?.large || "",
              totalVolumes: media.volumes || "",
              priorVolumes: entry.progressVolumes || 0,
              status: entry.status,
            });
        }
      }
      more = Boolean(collection.hasNextChunk);
      chunk++;
      if (chunk > 100)
        throw new Error("This library is too large to load at once.");
    }
    if (user !== state.username.trim()) return;
    library = [...found.values()].sort((a, b) =>
      a.title.localeCompare(b.title),
    );
    libraryUser = user;
    renderLibrary();
  } catch (error) {
    $("pickerStatus").textContent =
      `Could not load AniList: ${error.message} Check the username and that the manga list is public.`;
    $("retryLibrary").hidden = false;
  }
}
function renderLibrary() {
  const search = $("mangaSearch").value.trim().toLocaleLowerCase();
  const matches = library.filter((manga) => manga.search.includes(search));
  $("pickerStatus").textContent = library.length
    ? `${matches.length} of ${library.length} manga · Choose one to set its volume progress.`
    : "No manga found. Add titles to your public AniList manga library, then retry.";
  $("retryLibrary").hidden = library.length > 0;
  const active = new Set(
    getYear()
      .mangas.filter((m) => !m.archived)
      .map((m) => m.id),
  );
  $("mangaResults").innerHTML = matches
    .map(
      (manga) =>
        `<button class="manga-result" data-pick="${manga.id}" ${active.has(manga.id) ? "disabled" : ""}>${image(manga)}<span><strong>${escapeHTML(manga.title)}</strong><small>${manga.totalVolumes || "?"} volumes · ${active.has(manga.id) ? "Already in your queue" : escapeHTML((manga.status || "").toLowerCase().replaceAll("_", " "))}</small></span><span class="add-symbol" aria-hidden="true">${active.has(manga.id) ? "✓" : "+"}</span></button>`,
    )
    .join("");
}
function openPicker() {
  if (!state) return;
  editing = false;
  $("picker").hidden = false;
  $("mangaForm").hidden = true;
  $("pickerHeading").textContent = "Add from AniList";
  $("pickerUser").textContent =
    `Your public manga library · ${state.username}. Search English, romaji, or native titles.`;
  $("mangaSearch").value = "";
  $("mangaDialog").showModal();
  fetchLibrary();
}
function selectManga(manga, edit = false) {
  picked = manga;
  editing = edit;
  $("picker").hidden = true;
  $("mangaForm").hidden = false;
  $("pickerHeading").textContent = edit
    ? "Edit manga"
    : "Make room for a new story";
  $("backToLibrary").hidden = edit;
  $("selectedManga").innerHTML = mangaSummary(manga);
  $("totalVolumes").value = manga.totalVolumes;
  $("priorVolumes").value = manga.priorVolumes;
  $("saveManga").textContent = edit ? "Save manga" : "Add to reading queue";
  const logs = getYear().logs.filter((log) => log.mangaId === manga.id);
  $("editProgressHelp").textContent = logs.length
    ? `${logs.length} volumes are logged in this tracker and remain separate from the initial completed count. Use Reading history to adjust or undo those records.`
    : "AniList volume counts are suggestions. Adjust both fields to match your own editions and progress.";
  $("mangaError").textContent = "";
  if (!$("mangaDialog").open) $("mangaDialog").showModal();
}
function openLog(key) {
  if (!state) return;
  const [mangaId, volume] = key.split(":").map(Number);
  const manga = findManga(mangaId);
  if (!manga) return;
  const year = getYear();
  const log = year.logs.find(
    (log) => log.mangaId === mangaId && log.volume === volume,
  );
  const availableWeeks =
    yearNumber > new Date().getFullYear()
      ? []
      : yearWeeks(yearNumber).filter((week) => week <= monday(todayKey()));
  if (!availableWeeks.length) {
    notify(
      "Future reading years can be planned now. Log your volumes when that year begins.",
    );
    return;
  }
  pendingVolume = { mangaId, volume };
  $("logHeading").textContent = log
    ? "Your reading record"
    : "Another volume complete";
  $("logManga").innerHTML = mangaSummary(
    manga,
    `<p>Volume ${volume} · ${escapeHTML(manga.title)}</p>`,
  );
  $("logWeek").innerHTML = availableWeeks
    .map(
      (week, index) =>
        `<option value="${week}">Week ${index + 1} · ${weekLabel(week)}${week === monday(todayKey()) ? " · This week" : ""}</option>`,
    )
    .join("");
  $("logWeek").value =
    log?.week ||
    (availableWeeks.includes(monday(todayKey()))
      ? monday(todayKey())
      : availableWeeks.at(-1));
  $("saveLog").textContent = log ? "Save reading week" : "✓ Mark as read";
  $("undoLog").hidden = !log;
  $("logError").textContent = "";
  $("logDialog").showModal();
}
async function reorder(id, targetId) {
  if (id === targetId || !state) return;
  await save((draft, year) => {
    const from = year.mangas.findIndex((m) => m.id === id);
    const to = year.mangas.findIndex((m) => m.id === targetId);
    if (from < 0 || to < 0) return;
    const [manga] = year.mangas.splice(from, 1);
    year.mangas.splice(to, 0, manga);
  });
}
function clearDrag() {
  $("queue")
    .querySelectorAll(".dragging,.drop-target")
    .forEach((item) => item.classList.remove("dragging", "drop-target"));
  draggedId = null;
}

$("reload").addEventListener("click", load);
$("editGoal").addEventListener("click", openGoal);
$("addManga").addEventListener("click", openPicker);
$("emptyAdd").addEventListener("click", openPicker);
$("yearInput").value = yearNumber;
$("yearInput").addEventListener("change", () => {
  if (!$("yearInput").reportValidity() || !$("yearInput").value || !state) {
    $("yearInput").value = yearNumber;
    return;
  }
  yearNumber = Number($("yearInput").value);
  selectedWeek = monday(todayKey());
  notify(
    state.years[yearNumber]?.startedWeek
      ? ""
      : "This year has no saved reading plan yet. Set your goal to start.",
  );
  render();
});
$("userForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const username = $("username").value.trim();
  if (!username || !state) return;
  if (
    await save(
      (draft) => {
        draft.username = username;
      },
      { start: false },
    )
  ) {
    libraryUser = "";
    notify(
      `AniList user set to ${username}. Your local reading records are kept.`,
    );
  }
});
$("goalForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const progress = Number($("annualProgress").value);
  const goal = Number($("goalInput").value);
  if (progress < getYear().logs.length) {
    $("goalError").textContent =
      "Yearly progress must include your individually logged volumes. Undo those records in Reading history first.";
    return;
  }
  if (
    await save((draft, year) => {
      year.goal = goal;
      year.baseline = progress - year.logs.length;
      // Recompute current/future targets after a manual goal correction; retain all past snapshots.
      for (const week of yearWeeks(yearNumber).filter(
        (week) => week >= monday(todayKey()),
      ))
        delete year.weeks[week];
    })
  )
    $("goalDialog").close();
});
$("heatmap").addEventListener("click", (event) => {
  const button = event.target.closest("[data-week]");
  if (!button || !state) return;
  selectedWeek = button.dataset.week;
  render();
});
$("currentWeek").addEventListener("click", () => {
  selectedWeek = monday(todayKey());
  render();
});
for (const [id, step] of [
  ["previousWeek", -1],
  ["nextWeek", 1],
]) {
  $(id).addEventListener("click", () => {
    const weeks = yearWeeks(yearNumber);
    selectedWeek = weeks[weeks.indexOf(selectedWeek) + step] || selectedWeek;
    render();
  });
}
$("recordZero").addEventListener("click", async () => {
  const week = selectedWeek;
  await save((draft, year) => {
    const entry = planYear(year, yearNumber).schedule[week] || {
      target: Math.max(
        1,
        Math.ceil((year.goal - year.baseline) / yearWeeks(yearNumber).length),
      ),
      volumes: [],
    };
    year.weeks[week] = { ...entry, recorded: true };
  });
});
$("mangaSearch").addEventListener("input", renderLibrary);
$("retryLibrary").addEventListener("click", () => {
  libraryUser = "";
  fetchLibrary();
});
$("mangaResults").addEventListener("click", (event) => {
  const button = event.target.closest("[data-pick]");
  if (!button) return;
  const id = Number(button.dataset.pick);
  selectManga(findManga(id) || library.find((m) => m.id === id));
});
$("backToLibrary").addEventListener("click", () => {
  $("picker").hidden = false;
  $("mangaForm").hidden = true;
  $("pickerHeading").textContent = "Add from AniList";
  renderLibrary();
});
$("mangaForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const totalVolumes = Number($("totalVolumes").value);
  const priorVolumes = Number($("priorVolumes").value);
  if (priorVolumes > totalVolumes) {
    $("mangaError").textContent =
      "Completed volumes cannot exceed total volumes.";
    return;
  }
  const logs = getYear().logs.filter((log) => log.mangaId === picked.id);
  if (
    logs.some((log) => log.volume <= priorVolumes || log.volume > totalVolumes)
  ) {
    $("mangaError").textContent =
      "These counts overlap or exclude a logged volume. Adjust or undo those records in Reading history before changing these counts.";
    return;
  }
  if (
    await save((draft, year) => {
      const existing = year.mangas.find((m) => m.id === picked.id);
      if (existing) {
        const restoring = existing.archived;
        Object.assign(existing, {
          totalVolumes,
          priorVolumes,
          archived: false,
        });
        if (restoring) {
          year.mangas = year.mangas.filter((m) => m.id !== existing.id);
          year.mangas.push(existing);
        }
      } else
        year.mangas.push({
          id: picked.id,
          title: picked.title,
          cover: picked.cover,
          totalVolumes,
          priorVolumes,
          archived: false,
        });
      // Queue changes may lower this week’s required tempo as well as raise it.
      const current = monday(todayKey());
      if (year.weeks[current])
        year.weeks[current].target = readCount(year, current);
    })
  )
    $("mangaDialog").close();
});
document.addEventListener("click", async (event) => {
  const logButton = event.target.closest("[data-log]");
  if (logButton) {
    openLog(logButton.dataset.log);
    return;
  }
  const close = event.target.closest("[data-close]");
  if (close && !busy) {
    close.closest("dialog").close();
    return;
  }
  const edit = event.target.closest("[data-edit]");
  if (edit) {
    selectManga(findManga(edit.dataset.edit), true);
    return;
  }
  const move = event.target.closest("[data-move]");
  if (move) {
    const id = Number(move.closest("[data-manga]").dataset.manga);
    const active = getYear().mangas.filter((m) => !m.archived);
    const target =
      active[active.findIndex((m) => m.id === id) + Number(move.dataset.move)];
    if (target) await reorder(id, target.id);
    return;
  }
  const remove = event.target.closest("[data-remove]");
  if (remove) {
    const manga = findManga(remove.dataset.remove);
    $("confirmText").textContent =
      `Remove ${manga.title} from the reading order? Completed volumes and reading history will be kept. You can add it again later.`;
    $("confirmDialog").showModal();
    $("confirmDialog").addEventListener(
      "close",
      async () => {
        if ($("confirmDialog").returnValue !== "remove") return;
        await save((draft, year) => {
          year.mangas.find((m) => m.id === manga.id).archived = true;
          const current = monday(todayKey());
          if (year.weeks[current])
            year.weeks[current].target = readCount(year, current);
        });
      },
      { once: true },
    );
  }
});
$("logForm").addEventListener("submit", async (event) => {
  event.preventDefault();
  const volume = { ...pendingVolume };
  const week = $("logWeek").value;
  if (
    await save((draft, year) => {
      const plan = planYear(year, yearNumber);
      for (const key of [monday(todayKey()), week]) {
        if (plan.schedule[key]) year.weeks[key] = plan.schedule[key];
      }
      if (!year.weeks[week])
        year.weeks[week] = {
          target: Math.max(
            1,
            Math.ceil(
              (year.goal - year.baseline) / yearWeeks(yearNumber).length,
            ),
          ),
          volumes: [],
        };
      const existing = year.logs.find(
        (log) => volumeKey(log) === volumeKey(volume),
      );
      if (existing) existing.week = week;
      else year.logs.push({ ...volume, week });
    })
  )
    $("logDialog").close();
});
$("undoLog").addEventListener("click", async () => {
  const key = volumeKey(pendingVolume);
  if (
    await save((draft, year) => {
      year.logs = year.logs.filter((log) => volumeKey(log) !== key);
    })
  )
    $("logDialog").close();
});
$("queue").addEventListener("dragstart", (event) => {
  const item = event.target.closest("[data-manga]");
  if (!item || busy) {
    event.preventDefault();
    return;
  }
  draggedId = Number(item.dataset.manga);
  event.dataTransfer.effectAllowed = "move";
  event.dataTransfer.setData("text/plain", String(draggedId));
  item.classList.add("dragging");
});
$("queue").addEventListener("dragover", (event) => {
  if (draggedId === null) return;
  event.preventDefault();
  event.dataTransfer.dropEffect = "move";
  $("queue")
    .querySelectorAll(".drop-target")
    .forEach((item) => item.classList.remove("drop-target"));
  event.target.closest("[data-manga]")?.classList.add("drop-target");
  const bounds = $("queue").getBoundingClientRect();
  if (event.clientX > bounds.right - 50) $("queue").scrollLeft += 15;
  if (event.clientX < bounds.left + 50) $("queue").scrollLeft -= 15;
});
$("queue").addEventListener("drop", async (event) => {
  event.preventDefault();
  const target = event.target.closest("[data-manga]");
  const id = draggedId;
  clearDrag();
  if (target && id !== null) await reorder(id, Number(target.dataset.manga));
});
$("queue").addEventListener("dragend", clearDrag);
// Touch users can drag the handle, or use the explicit move buttons with a keyboard.
$("queue").addEventListener("pointerdown", (event) => {
  const handle = event.target.closest(".drag-handle");
  if (!handle || event.pointerType === "mouse" || busy) return;
  event.preventDefault();
  const item = handle.closest("[data-manga]");
  const id = Number(item.dataset.manga);
  let targetId = id;
  handle.setPointerCapture(event.pointerId);
  item.classList.add("dragging");
  const move = (point) => {
    const candidates = [...$("queue").querySelectorAll("[data-manga]")];
    const closest = candidates.reduce((best, candidate) => {
      const bounds = candidate.getBoundingClientRect();
      const distance = Math.abs(
        point.clientX - (bounds.left + bounds.width / 2),
      );
      return !best || distance < best.distance ? { candidate, distance } : best;
    }, null);
    $("queue")
      .querySelectorAll(".drop-target")
      .forEach((card) => card.classList.remove("drop-target"));
    if (closest) {
      targetId = Number(closest.candidate.dataset.manga);
      closest.candidate.classList.add("drop-target");
    }
    const bounds = $("queue").getBoundingClientRect();
    if (point.clientX > bounds.right - 40) $("queue").scrollLeft += 15;
    if (point.clientX < bounds.left + 40) $("queue").scrollLeft -= 15;
  };
  const end = async (point) => {
    handle.removeEventListener("pointermove", move);
    handle.removeEventListener("pointerup", end);
    handle.removeEventListener("pointercancel", end);
    clearDrag();
    if (point.type !== "pointercancel") await reorder(id, targetId);
  };
  handle.addEventListener("pointermove", move);
  handle.addEventListener("pointerup", end);
  handle.addEventListener("pointercancel", end);
});
for (const dialog of document.querySelectorAll("dialog")) {
  dialog.addEventListener("cancel", (event) => {
    if (busy) event.preventDefault();
  });
}
setInterval(() => {
  if (
    state &&
    !busy &&
    dateAtRender !== todayKey() &&
    !document.querySelector("dialog[open]")
  )
    render();
}, 30000);
window.addEventListener("focus", () => {
  if (
    state &&
    !busy &&
    dateAtRender !== todayKey() &&
    !document.querySelector("dialog[open]")
  )
    render();
});
if ("serviceWorker" in navigator)
  navigator.serviceWorker.register("/service-worker.js").catch(() => {});
load();
