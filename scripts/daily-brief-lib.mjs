/**
 * Herald Phase 3 daily brief: pure offline/deterministic diff + format library.
 * No network. Reads a Sports Hub snapshot shape and optional prior state.
 */

import { TEAMS, easternYmd } from "../sports/js/normalize.js";

export const DEFAULT_TZ = "America/Indianapolis";
export const COLTS_MONDAY_RECAP_THROUGH = "2027-01-11";
export const RECENT_GAME_MS = 36 * 60 * 60 * 1000;
export const UFC_RECENT_MS = 48 * 60 * 60 * 1000;

const TEAM_IDS = TEAMS.map((team) => team.id);

const SEASON_PHASE = Object.freeze({
  Offseason: "offseason",
  "Spring training": "spring",
  "Regular season": "regular",
  Postseason: "postseason",
  Preseason: "preseason",
  Bye: "bye",
  Playoffs: "playoffs",
  "NBA Cup": "nba_cup",
  "Play-in": "play_in",
});

function asArray(value) {
  return Array.isArray(value) ? value : [];
}

function asDate(value) {
  if (value instanceof Date) return value;
  return new Date(value);
}

function zonedParts(date, timeZone) {
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    weekday: "long",
    year: "numeric",
    month: "short",
    day: "numeric",
    hour: "numeric",
    minute: "2-digit",
    second: "2-digit",
    hourCycle: "h23",
    timeZoneName: "longOffset",
  }).formatToParts(date);
  const get = (type) => parts.find((part) => part.type === type)?.value;
  return {
    weekday: get("weekday"),
    year: get("year"),
    month: get("month"),
    day: get("day"),
    hour: get("hour"),
    minute: get("minute"),
    second: get("second"),
    timeZoneName: get("timeZoneName"),
  };
}

function offsetFromParts(timeZoneName) {
  const match = String(timeZoneName || "").match(/GMT([+-])(\d{1,2})(?::?(\d{2}))?/i);
  if (!match) return "-05:00";
  const sign = match[1];
  const hours = String(Number(match[2])).padStart(2, "0");
  const minutes = String(match[3] ? Number(match[3]) : 0).padStart(2, "0");
  return `${sign}${hours}:${minutes}`;
}

function pad2(value) {
  return String(value).padStart(2, "0");
}

function monthNumber(shortName) {
  const months = {
    Jan: "01", Feb: "02", Mar: "03", Apr: "04", May: "05", Jun: "06",
    Jul: "07", Aug: "08", Sep: "09", Oct: "10", Nov: "11", Dec: "12",
  };
  return months[shortName] || "01";
}

/**
 * Wall-clock stamp in the brief timezone, with a real -05:00 / -04:00 offset.
 */
export function formatGeneratedAt(now, timeZone = DEFAULT_TZ) {
  const date = asDate(now);
  const parts = zonedParts(date, timeZone);
  const offset = offsetFromParts(parts.timeZoneName);
  const hour24 = pad2(parts.hour);
  const generatedAt = `${parts.year}-${monthNumber(parts.month)}-${pad2(parts.day)}T${hour24}:${parts.minute}:${parts.second}${offset}`;

  const hour12Parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    hour: "numeric",
    minute: "2-digit",
    hour12: true,
  }).formatToParts(date);
  const hour12 = hour12Parts.find((part) => part.type === "hour")?.value;
  const minute = hour12Parts.find((part) => part.type === "minute")?.value;
  const dayPeriod = hour12Parts.find((part) => part.type === "dayPeriod")?.value;
  const timeLabel = `${hour12}:${minute} ${dayPeriod} ET`;
  const dateLabel = `${parts.month} ${Number(parts.day)}, ${parts.year}`;

  return {
    generatedAt,
    weekday: parts.weekday,
    dateLabel,
    timeLabel,
    offset,
  };
}

export function zonedYmd(isoOrDate, timeZone = DEFAULT_TZ) {
  if (isoOrDate == null || isoOrDate === "") return null;
  const date = asDate(isoOrDate);
  if (Number.isNaN(date.getTime())) return null;
  const parts = new Intl.DateTimeFormat("en-US", {
    timeZone,
    year: "numeric",
    month: "2-digit",
    day: "2-digit",
  }).formatToParts(date);
  const year = parts.find((part) => part.type === "year")?.value;
  const month = parts.find((part) => part.type === "month")?.value;
  const day = parts.find((part) => part.type === "day")?.value;
  if (!year || !month || !day) return null;
  return `${year}-${month}-${day}`;
}

export function weekdayName(isoOrDate, timeZone = DEFAULT_TZ) {
  const date = asDate(isoOrDate);
  return new Intl.DateTimeFormat("en-US", { timeZone, weekday: "long" }).format(date);
}

function addDaysYmd(ymd, days) {
  const [year, month, day] = ymd.split("-").map(Number);
  const date = new Date(Date.UTC(year, month - 1, day + days));
  return `${date.getUTCFullYear()}-${pad2(date.getUTCMonth() + 1)}-${pad2(date.getUTCDate())}`;
}

/** Instant that falls on this civil YMD in Eastern (17:00Z = noon EST / 1pm EDT). */
function etMiddayInstant(ymd) {
  const [year, month, day] = ymd.split("-").map(Number);
  return new Date(Date.UTC(year, month - 1, day, 17, 0, 0));
}

function mondayOfWeekYmd(ymd, timeZone = DEFAULT_TZ) {
  let cursor = ymd;
  for (let step = 0; step < 7; step += 1) {
    if (weekdayName(etMiddayInstant(cursor), timeZone) === "Monday") return cursor;
    cursor = addDaysYmd(cursor, -1);
  }
  return ymd;
}

export function seasonPhaseFor(seasonState) {
  if (seasonState == null || seasonState === "") return null;
  return SEASON_PHASE[seasonState] || String(seasonState).toLowerCase().replace(/\s+/g, "_");
}

function summarizeSide(side) {
  if (!side || typeof side !== "object") return null;
  return {
    abbr: side.abbr ?? null,
    name: side.name ?? null,
    shortName: side.shortName ?? null,
    score: side.score ?? null,
    winner: side.winner === true,
  };
}

export function summarizeGame(game) {
  if (!game || typeof game !== "object") return null;
  return {
    id: String(game.id ?? ""),
    start: game.start ?? null,
    status: game.status ?? null,
    detail: game.detail ?? null,
    timeValid: game.timeValid !== false,
    venue: game.venue ?? null,
    broadcast: game.broadcast ?? null,
    ours: game.ours ?? null,
    home: summarizeSide(game.home),
    away: summarizeSide(game.away),
  };
}

export function summarizeUfcEvent(event) {
  if (!event || typeof event !== "object") return null;
  return {
    id: String(event.id ?? ""),
    name: event.name ?? null,
    shortName: event.shortName ?? null,
    start: event.start ?? null,
    status: event.status ?? null,
    detail: event.detail ?? null,
    timeValid: event.timeValid !== false,
    venue: event.venue ?? null,
    broadcast: event.broadcast ?? null,
    fights: asArray(event.fights).length,
  };
}

function withinPastMs(start, now, windowMs) {
  if (!start) return false;
  const startMs = asDate(start).getTime();
  const nowMs = asDate(now).getTime();
  if (!Number.isFinite(startMs) || !Number.isFinite(nowMs)) return false;
  const age = nowMs - startMs;
  return age >= 0 && age <= windowMs;
}

function recentGames(schedule, now, windowMs = RECENT_GAME_MS) {
  return asArray(schedule)
    .filter((game) => game.status === "final" && withinPastMs(game.start, now, windowMs))
    .slice()
    .sort((a, b) => String(b.start).localeCompare(String(a.start)))
    .map(summarizeGame);
}

function tbdGames(schedule) {
  return asArray(schedule)
    .filter((game) => (game.status === "scheduled" || game.status === "postponed") && game.timeValid === false)
    .map(summarizeGame);
}

function injuryKey(row) {
  return String(row?.name ?? "").toLowerCase().replace(/\./g, "").replace(/\s+/g, " ").trim();
}

function summarizeInjury(row) {
  return {
    name: row.name,
    position: row.position ?? "",
    status: row.status,
    reason: row.reason ?? null,
  };
}

export function diffInjuries(current, prior) {
  const curr = asArray(current).map(summarizeInjury);
  const prev = asArray(prior).map(summarizeInjury);
  if (!prior) return [];
  const changes = [];
  const prevByKey = new Map(prev.map((row) => [injuryKey(row), row]));
  const currByKey = new Map(curr.map((row) => [injuryKey(row), row]));

  for (const [key, row] of currByKey) {
    const old = prevByKey.get(key);
    if (!old) {
      changes.push({ type: "added", name: row.name, injury: row });
      continue;
    }
    if (old.status !== row.status || old.reason !== row.reason) {
      changes.push({
        type: "status_changed",
        name: row.name,
        from: { status: old.status, reason: old.reason },
        to: { status: row.status, reason: row.reason },
      });
    }
  }
  for (const [key, row] of prevByKey) {
    if (!currByKey.has(key)) {
      changes.push({ type: "removed", name: row.name, injury: row });
    }
  }
  return changes;
}

function trackableGames(schedule) {
  return asArray(schedule)
    .filter((game) => game.status === "scheduled" || game.status === "postponed")
    .map(summarizeGame);
}

export function diffSchedule(currentGames, priorGames, { teamId = null, kind = "game" } = {}) {
  if (!priorGames) return [];
  const curr = asArray(currentGames);
  const prev = asArray(priorGames);
  const prevById = new Map(prev.map((game) => [String(game.id), game]));
  const changes = [];

  for (const game of curr) {
    const old = prevById.get(String(game.id));
    const base = {
      kind,
      teamId,
      id: String(game.id),
      game,
    };
    if (!old) {
      changes.push({ ...base, type: "added" });
      continue;
    }
    const wasTbd = old.timeValid === false;
    const nowValid = game.timeValid !== false;
    if (wasTbd && nowValid) {
      changes.push({
        ...base,
        type: "tbd_resolved",
        from: { start: old.start, timeValid: old.timeValid },
        to: { start: game.start, timeValid: game.timeValid },
      });
      continue;
    }
    const oldDay = easternYmd(old.start);
    const newDay = easternYmd(game.start);
    if (oldDay && newDay && oldDay !== newDay) {
      changes.push({
        ...base,
        type: "date_changed",
        from: { start: old.start, timeValid: old.timeValid },
        to: { start: game.start, timeValid: game.timeValid },
      });
      continue;
    }
    if (String(old.start) !== String(game.start)) {
      changes.push({
        ...base,
        type: "time_changed",
        from: { start: old.start, timeValid: old.timeValid },
        to: { start: game.start, timeValid: game.timeValid },
      });
    }
  }
  return changes;
}

export function computeDayMode(now, { coltsSeasonPhase = null, timeZone = DEFAULT_TZ } = {}) {
  const weekday = weekdayName(now, timeZone);
  const isMonday = weekday === "Monday";
  const isTuesday = weekday === "Tuesday";
  const today = zonedYmd(now, timeZone);
  const withinWindow = today != null && today <= COLTS_MONDAY_RECAP_THROUGH;
  const inPlayoffs = coltsSeasonPhase === "playoffs";
  const includeColtsMondayRecap = isMonday && (withinWindow || inPlayoffs);
  return { isMonday, isTuesday, includeColtsMondayRecap };
}

function findTeam(snapshot, id) {
  return asArray(snapshot?.teams).find((team) => team.id === id) || null;
}

function priorTeamState(priorState, id) {
  return priorState?.teams?.[id] || null;
}

function buildTeamBrief(team, prior, now) {
  if (!team) {
    return {
      record: null,
      seasonPhase: null,
      recentGames: [],
      nextGame: null,
      injuries: [],
      injuryChanges: [],
      tbdGames: [],
    };
  }
  const injuries = asArray(team.availability).map(summarizeInjury);
  const firstRun = !prior;
  return {
    record: team.record ?? null,
    seasonPhase: seasonPhaseFor(team.seasonState),
    recentGames: recentGames(team.schedule, now),
    nextGame: summarizeGame(team.nextGame),
    injuries,
    injuryChanges: firstRun ? [] : diffInjuries(injuries, prior?.injuries),
    tbdGames: tbdGames(team.schedule),
  };
}

function buildUfcBrief(ufc, now) {
  const schedule = asArray(ufc?.schedule);
  const recent = schedule
    .filter((event) => event.status === "final" && withinPastMs(event.start, now, UFC_RECENT_MS))
    .slice()
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  return {
    recentEvent: recent.length ? summarizeUfcEvent(recent[0]) : null,
    nextEvent: summarizeUfcEvent(ufc?.nextEvent),
  };
}

function weekWindow(now, timeZone) {
  const today = zonedYmd(now, timeZone);
  const monday = mondayOfWeekYmd(today, timeZone);
  const sunday = addDaysYmd(monday, 6);
  return { monday, sunday };
}

function inYmdRange(start, monday, sunday, timeZone) {
  const day = zonedYmd(start, timeZone);
  return day != null && day >= monday && day <= sunday;
}

export function buildMondayWeeklyGames(snapshot, now, timeZone = DEFAULT_TZ) {
  const { monday, sunday } = weekWindow(now, timeZone);
  const games = [];
  for (const id of TEAM_IDS) {
    const team = findTeam(snapshot, id);
    for (const game of asArray(team?.schedule)) {
      if (!inYmdRange(game.start, monday, sunday, timeZone)) continue;
      if (game.status === "canceled") continue;
      games.push({ teamId: id, ...summarizeGame(game) });
    }
  }
  for (const event of asArray(snapshot?.ufc?.schedule)) {
    if (!inYmdRange(event.start, monday, sunday, timeZone)) continue;
    if (event.status === "canceled") continue;
    games.push({ teamId: "ufc", ...summarizeUfcEvent(event) });
  }
  games.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return {
    window: { start: monday, end: sunday },
    games,
  };
}

function summarizeChanges(scheduleChanges, teams) {
  if (!scheduleChanges.length) {
    const injuryCount = TEAM_IDS.reduce(
      (sum, id) => sum + asArray(teams?.[id]?.injuryChanges).length,
      0,
    );
    if (injuryCount === 0) return "No schedule or injury changes.";
    return `${injuryCount} injury change${injuryCount === 1 ? "" : "s"}.`;
  }
  const counts = { tbd_resolved: 0, time_changed: 0, date_changed: 0, added: 0 };
  for (const change of scheduleChanges) {
    if (Object.hasOwn(counts, change.type)) counts[change.type] += 1;
  }
  const bits = [];
  if (counts.added) bits.push(`${counts.added} added`);
  if (counts.tbd_resolved) bits.push(`${counts.tbd_resolved} TBD resolved`);
  if (counts.time_changed) bits.push(`${counts.time_changed} time change${counts.time_changed === 1 ? "" : "s"}`);
  if (counts.date_changed) bits.push(`${counts.date_changed} date change${counts.date_changed === 1 ? "" : "s"}`);
  return bits.join("; ") || "Schedule changes detected.";
}

function collectWarnings(snapshot, teams, dayMode) {
  const warnings = [];
  for (const id of TEAM_IDS) {
    if (!findTeam(snapshot, id)) warnings.push(`Missing team ${id} in snapshot.`);
  }
  if (!snapshot?.ufc) warnings.push("Missing UFC block in snapshot.");
  for (const id of TEAM_IDS) {
    const tbd = asArray(teams?.[id]?.tbdGames);
    if (tbd.length) warnings.push(`${id}: ${tbd.length} TBD kickoff${tbd.length === 1 ? "" : "s"}.`);
  }
  if (dayMode.includeColtsMondayRecap && !asArray(teams?.colts?.recentGames).length) {
    warnings.push("Monday Colts recap enabled but no Colts final within 36h.");
  }
  return warnings;
}

/**
 * Build the next state blob to persist (for --write-state).
 */
export function buildBriefState(snapshot, { generatedAt } = {}) {
  const teams = {};
  for (const id of TEAM_IDS) {
    const team = findTeam(snapshot, id);
    teams[id] = {
      injuries: asArray(team?.availability).map(summarizeInjury),
      schedule: trackableGames(team?.schedule),
    };
  }
  return {
    schemaVersion: 1,
    generatedAt: generatedAt || null,
    teams,
    ufc: {
      schedule: asArray(snapshot?.ufc?.schedule)
        .filter((event) => event.status === "scheduled" || event.status === "postponed")
        .map(summarizeUfcEvent),
    },
  };
}

/**
 * Pure brief builder. priorState null/undefined => first-run baseline.
 */
export function buildDailyBrief({
  snapshot,
  priorState = null,
  now = new Date(),
  timeZone = DEFAULT_TZ,
} = {}) {
  if (!snapshot || typeof snapshot !== "object") {
    throw new Error("snapshot is required");
  }
  const when = asDate(now);
  if (Number.isNaN(when.getTime())) throw new Error("invalid now");

  const stamp = formatGeneratedAt(when, timeZone);
  const teams = {};
  for (const id of TEAM_IDS) {
    teams[id] = buildTeamBrief(findTeam(snapshot, id), priorTeamState(priorState, id), when);
  }

  const dayMode = computeDayMode(when, {
    coltsSeasonPhase: teams.colts.seasonPhase,
    timeZone,
  });

  const scheduleChanges = [];
  const firstRun = priorState == null;
  if (!firstRun) {
    for (const id of TEAM_IDS) {
      const team = findTeam(snapshot, id);
      scheduleChanges.push(
        ...diffSchedule(
          trackableGames(team?.schedule),
          priorTeamState(priorState, id)?.schedule,
          { teamId: id, kind: "game" },
        ),
      );
    }
    scheduleChanges.push(
      ...diffSchedule(
        asArray(snapshot?.ufc?.schedule)
          .filter((event) => event.status === "scheduled" || event.status === "postponed")
          .map(summarizeUfcEvent),
        priorState?.ufc?.schedule,
        { teamId: "ufc", kind: "ufc" },
      ),
    );
  }

  const mondayWeeklyGames = buildMondayWeeklyGames(snapshot, when, timeZone);
  const brief = {
    generatedAt: stamp.generatedAt,
    weekday: stamp.weekday,
    dateLabel: stamp.dateLabel,
    timeLabel: stamp.timeLabel,
    timezone: timeZone,
    dayMode,
    teams,
    ufc: buildUfcBrief(snapshot.ufc, when),
    mondayWeeklyGames,
    scheduleChanges: firstRun ? [] : scheduleChanges,
    changesSummary: firstRun
      ? "First run: baseline state initialized."
      : summarizeChanges(scheduleChanges, teams),
    warnings: collectWarnings(snapshot, teams, dayMode),
    state: buildBriefState(snapshot, { generatedAt: stamp.generatedAt }),
  };
  return brief;
}

export function formatDailyBrief(brief, format = "json") {
  if (format === "json") {
    const { state, ...publicBrief } = brief;
    void state;
    return `${JSON.stringify(publicBrief, null, 2)}\n`;
  }
  if (format !== "markdown") throw new Error(`Unsupported format: ${format}`);

  const lines = [];
  lines.push(`# Daily brief — ${brief.weekday}, ${brief.dateLabel}, ${brief.timeLabel}`);
  lines.push("");
  lines.push(`Generated: \`${brief.generatedAt}\` (${brief.timezone})`);
  lines.push("");
  lines.push("## Day mode");
  lines.push(`- Monday: ${brief.dayMode.isMonday}`);
  lines.push(`- Tuesday: ${brief.dayMode.isTuesday}`);
  lines.push(`- Colts Monday recap: ${brief.dayMode.includeColtsMondayRecap}`);
  lines.push("");
  for (const id of TEAM_IDS) {
    const team = brief.teams[id];
    lines.push(`## ${id}`);
    lines.push(`- Record: ${team.record ?? "—"}`);
    lines.push(`- Season phase: ${team.seasonPhase ?? "—"}`);
    lines.push(`- Next: ${team.nextGame ? `${team.nextGame.away?.abbr} @ ${team.nextGame.home?.abbr} (${team.nextGame.start})` : "—"}`);
    lines.push(`- Recent (36h): ${team.recentGames.length}`);
    lines.push(`- TBD games: ${team.tbdGames.length}`);
    lines.push(`- Injury changes: ${team.injuryChanges.length}`);
    lines.push("");
  }
  lines.push("## UFC");
  lines.push(`- Recent (48h): ${brief.ufc.recentEvent ? brief.ufc.recentEvent.name : "—"}`);
  lines.push(`- Next: ${brief.ufc.nextEvent ? brief.ufc.nextEvent.name : "—"}`);
  lines.push("");
  lines.push("## Weekly games (Mon–Sun ET)");
  lines.push(`- Window: ${brief.mondayWeeklyGames.window.start} → ${brief.mondayWeeklyGames.window.end}`);
  for (const game of brief.mondayWeeklyGames.games) {
    const label = game.name
      || `${game.away?.abbr ?? "?"} @ ${game.home?.abbr ?? "?"}`;
    lines.push(`- ${game.start}: [${game.teamId}] ${label}`);
  }
  lines.push("");
  lines.push("## Changes");
  lines.push(brief.changesSummary);
  if (brief.scheduleChanges.length) {
    for (const change of brief.scheduleChanges) {
      lines.push(`- ${change.type}: ${change.teamId} ${change.id}`);
    }
  }
  if (brief.warnings.length) {
    lines.push("");
    lines.push("## Warnings");
    for (const warning of brief.warnings) lines.push(`- ${warning}`);
  }
  lines.push("");
  return `${lines.join("\n")}\n`;
}
