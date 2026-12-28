/**
 * Herald Phase 3 daily brief: pure offline/deterministic diff + format library.
 * No network. Reads a Sports Hub snapshot shape and optional prior state.
 */

import { TEAMS } from "../sports/js/normalize.js";

export const DEFAULT_TZ = "America/Indianapolis";
export const COLTS_MONDAY_RECAP_THROUGH = "2027-01-11";
export const RECENT_GAME_MS = 36 * 60 * 60 * 1000;
export const UFC_RECENT_MS = 48 * 60 * 60 * 1000;
export const COLTS_RECAP_MS = 7 * 24 * 60 * 60 * 1000;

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

/**
 * Pre-verified ET labels for a game/event start.
 * timeLabel is "TBD" when timeValid === false.
 */
export function formatStartEt(start, timeValid = true, timeZone = DEFAULT_TZ) {
  if (start == null || start === "") return null;
  const date = asDate(start);
  if (Number.isNaN(date.getTime())) return null;
  const stamp = formatGeneratedAt(date, timeZone);
  return {
    iso: stamp.generatedAt,
    weekday: stamp.weekday,
    dateLabel: stamp.dateLabel,
    timeLabel: timeValid === false ? "TBD" : stamp.timeLabel,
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

export function summarizeGame(game, timeZone = DEFAULT_TZ) {
  if (!game || typeof game !== "object") return null;
  const timeValid = game.timeValid !== false;
  return {
    id: String(game.id ?? ""),
    start: game.start ?? null,
    startEt: formatStartEt(game.start, timeValid, timeZone),
    status: game.status ?? null,
    detail: game.detail ?? null,
    timeValid,
    venue: game.venue ?? null,
    broadcast: game.broadcast ?? null,
    ours: game.ours ?? null,
    home: summarizeSide(game.home),
    away: summarizeSide(game.away),
  };
}

export function summarizeUfcEvent(event, timeZone = DEFAULT_TZ) {
  if (!event || typeof event !== "object") return null;
  const timeValid = event.timeValid !== false;
  return {
    id: String(event.id ?? ""),
    name: event.name ?? null,
    shortName: event.shortName ?? null,
    start: event.start ?? null,
    startEt: formatStartEt(event.start, timeValid, timeZone),
    status: event.status ?? null,
    detail: event.detail ?? null,
    timeValid,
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

function markIsNew(item, seenSet, firstRun) {
  if (!item) return null;
  const id = String(item.id ?? "");
  const isNew = !firstRun && id !== "" && !seenSet.has(id);
  return { ...item, isNew };
}

function recentGames(schedule, now, timeZone, windowMs = RECENT_GAME_MS) {
  return asArray(schedule)
    .filter((game) => game.status === "final" && withinPastMs(game.start, now, windowMs))
    .slice()
    .sort((a, b) => String(b.start).localeCompare(String(a.start)))
    .map((game) => summarizeGame(game, timeZone));
}

function finalsInWindow(schedule, now, timeZone, windowMs) {
  return asArray(schedule)
    .filter((game) => game.status === "final" && withinPastMs(game.start, now, windowMs))
    .slice()
    .sort((a, b) => String(b.start).localeCompare(String(a.start)))
    .map((game) => summarizeGame(game, timeZone));
}

function priorWeekWindow(now, timeZone) {
  const { monday } = weekWindow(now, timeZone);
  const priorMonday = addDaysYmd(monday, -7);
  const priorSunday = addDaysYmd(monday, -1);
  return { monday: priorMonday, sunday: priorSunday };
}

function finalsInPriorEtWeek(schedule, now, timeZone) {
  const { monday, sunday } = priorWeekWindow(now, timeZone);
  return asArray(schedule)
    .filter((game) => game.status === "final" && inYmdRange(game.start, monday, sunday, timeZone))
    .slice()
    .sort((a, b) => String(b.start).localeCompare(String(a.start)))
    .map((game) => summarizeGame(game, timeZone));
}

function tbdGames(schedule, timeZone) {
  return asArray(schedule)
    .filter((game) => (game.status === "scheduled" || game.status === "postponed") && game.timeValid === false)
    .map((game) => summarizeGame(game, timeZone));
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

function isTrackableStatus(status) {
  return status === "scheduled" || status === "postponed";
}

function trackableGames(schedule, timeZone) {
  return asArray(schedule)
    .filter((game) => isTrackableStatus(game.status))
    .map((game) => summarizeGame(game, timeZone));
}

function startMs(value) {
  if (value == null || value === "") return null;
  const ms = asDate(value).getTime();
  return Number.isFinite(ms) ? ms : null;
}

function sameInstant(a, b) {
  const left = startMs(a);
  const right = startMs(b);
  if (left == null || right == null) return String(a) === String(b);
  return left === right;
}

function scheduleSnapshot(game) {
  return {
    start: game.start,
    startEt: game.startEt ?? null,
    timeValid: game.timeValid,
    status: game.status,
  };
}

function diffOneGame(old, game, { kind, teamId, timeZone }) {
  const base = { kind, teamId, id: String(game.id), game };
  const from = scheduleSnapshot(old);
  const to = scheduleSnapshot(game);
  const wasTbd = old.timeValid === false;
  const nowValid = game.timeValid !== false;
  if (wasTbd && nowValid) {
    return { ...base, type: "tbd_resolved", from, to };
  }
  const oldDay = zonedYmd(old.start, timeZone);
  const newDay = zonedYmd(game.start, timeZone);
  if (oldDay && newDay && oldDay !== newDay) {
    return { ...base, type: "date_changed", from, to };
  }
  if (!sameInstant(old.start, game.start)) {
    return { ...base, type: "time_changed", from, to };
  }
  if (old.status && game.status && old.status !== game.status && isTrackableStatus(game.status)) {
    return { ...base, type: "status_changed", from, to };
  }
  if (game.status === "canceled") {
    return { ...base, type: "status_changed", from, to };
  }
  return null;
}

export function diffSchedule(currentGames, priorGames, {
  teamId = null,
  kind = "game",
  timeZone = DEFAULT_TZ,
  currentLookup = null,
} = {}) {
  if (!priorGames) return [];
  const curr = asArray(currentGames);
  const prev = asArray(priorGames);
  const prevById = new Map(prev.map((game) => [String(game.id), game]));
  const currById = new Map(curr.map((game) => [String(game.id), game]));
  const lookup = currentLookup instanceof Map
    ? currentLookup
    : new Map(curr.map((game) => [String(game.id), game]));
  const changes = [];

  for (const game of curr) {
    const old = prevById.get(String(game.id));
    if (!old) {
      changes.push({ kind, teamId, id: String(game.id), game, type: "added" });
      continue;
    }
    const change = diffOneGame(old, game, { kind, teamId, timeZone });
    if (change) changes.push(change);
  }

  for (const old of prev) {
    const id = String(old.id);
    if (currById.has(id)) continue;
    const current = lookup.get(id) || null;
    if (!current) {
      changes.push({
        kind,
        teamId,
        id,
        type: "removed",
        game: old,
        from: scheduleSnapshot(old),
        to: null,
      });
      continue;
    }
    // in/final are results, not schedule removals. Still compare kickoff if it moved.
    if (current.status === "in" || current.status === "final") {
      const change = diffOneGame(old, current, { kind, teamId, timeZone });
      if (change && change.type !== "status_changed") changes.push(change);
      continue;
    }
    if (current.status === "canceled") {
      changes.push({
        kind,
        teamId,
        id,
        type: "status_changed",
        game: current,
        from: scheduleSnapshot(old),
        to: scheduleSnapshot(current),
      });
      continue;
    }
    const change = diffOneGame(old, current, { kind, teamId, timeZone });
    if (change) changes.push(change);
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

function unionSeen(priorIds, ...idLists) {
  const set = new Set(asArray(priorIds).map(String));
  for (const list of idLists) {
    for (const id of asArray(list)) {
      if (id) set.add(String(id));
    }
  }
  return [...set].sort();
}

function resolveInjuries(team, prior, firstRun, warnings) {
  const hasKey = team && Object.hasOwn(team, "availability");
  const raw = hasKey ? team.availability : null;
  const priorInjuries = asArray(prior?.injuries).map(summarizeInjury);

  // Missing key, or empty feed after a prior non-empty list: keep prior (failed ESPN injury fetch).
  if (!hasKey || raw == null) {
    return { injuries: priorInjuries, injuryChanges: [], keptPrior: priorInjuries.length > 0 };
  }
  if (!Array.isArray(raw)) {
    return { injuries: priorInjuries, injuryChanges: [], keptPrior: priorInjuries.length > 0 };
  }
  if (raw.length === 0 && priorInjuries.length > 0) {
    if (warnings && team?.id) {
      warnings.push(`${team.id}: injury feed empty; keeping prior injuries.`);
    }
    return { injuries: priorInjuries, injuryChanges: [], keptPrior: true };
  }
  const injuries = raw.map(summarizeInjury);
  return {
    injuries,
    injuryChanges: firstRun ? [] : diffInjuries(injuries, prior?.injuries),
    keptPrior: false,
  };
}

function buildTeamBrief(team, prior, now, timeZone, {
  firstRun,
  includeMondayRecap = false,
  warnings = null,
} = {}) {
  if (!team) {
    return {
      record: null,
      seasonPhase: null,
      recentGames: [],
      lastCompletedGame: null,
      mondayRecapGames: includeMondayRecap ? [] : undefined,
      nextGame: null,
      injuries: [],
      injuryChanges: [],
      tbdGames: [],
      _seenFinalGameIds: [],
    };
  }
  const priorSeen = new Set(asArray(prior?.seenFinalGameIds).map(String));
  const { injuries, injuryChanges } = resolveInjuries(team, prior, firstRun, warnings);
  const recent = recentGames(team.schedule, now, timeZone, RECENT_GAME_MS)
    .map((game) => markIsNew(game, priorSeen, firstRun));
  const lastWindow = finalsInWindow(team.schedule, now, timeZone, COLTS_RECAP_MS)
    .map((game) => markIsNew(game, priorSeen, firstRun));
  const lastCompletedGame = lastWindow[0] || null;
  const recapWindow = includeMondayRecap
    ? finalsInPriorEtWeek(team.schedule, now, timeZone)
      .map((game) => markIsNew(game, priorSeen, firstRun))
    : [];
  const next = summarizeGame(team.nextGame, timeZone);
  const tbds = tbdGames(team.schedule, timeZone);
  // Only mark finals that this brief actually surfaces.
  const reportedIds = [
    ...recent.map((game) => game.id),
    ...(lastCompletedGame ? [lastCompletedGame.id] : []),
    ...recapWindow.map((game) => game.id),
  ];
  const result = {
    record: team.record ?? null,
    seasonPhase: seasonPhaseFor(team.seasonState),
    recentGames: recent,
    lastCompletedGame,
    nextGame: next,
    injuries,
    injuryChanges,
    tbdGames: tbds,
    _seenFinalGameIds: unionSeen(prior?.seenFinalGameIds, reportedIds),
  };
  if (includeMondayRecap) result.mondayRecapGames = recapWindow;
  return result;
}

function buildUfcBrief(ufc, prior, now, timeZone, firstRun) {
  const schedule = asArray(ufc?.schedule);
  const priorSeen = new Set(asArray(prior?.seenFinalGameIds).map(String));
  const recent = schedule
    .filter((event) => event.status === "final" && withinPastMs(event.start, now, UFC_RECENT_MS))
    .slice()
    .sort((a, b) => String(b.start).localeCompare(String(a.start)));
  const recentEvent = recent.length
    ? markIsNew(summarizeUfcEvent(recent[0], timeZone), priorSeen, firstRun)
    : null;
  return {
    recentEvent,
    nextEvent: summarizeUfcEvent(ufc?.nextEvent, timeZone),
    _seenFinalGameIds: unionSeen(prior?.seenFinalGameIds, recentEvent ? [recentEvent.id] : []),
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
      games.push({ teamId: id, ...summarizeGame(game, timeZone) });
    }
  }
  for (const event of asArray(snapshot?.ufc?.schedule)) {
    if (!inYmdRange(event.start, monday, sunday, timeZone)) continue;
    if (event.status === "canceled") continue;
    games.push({ teamId: "ufc", ...summarizeUfcEvent(event, timeZone) });
  }
  games.sort((a, b) => String(a.start).localeCompare(String(b.start)));
  return {
    window: { start: monday, end: sunday },
    games,
  };
}

function summarizeChanges(scheduleChanges, teams) {
  const injuryCount = TEAM_IDS.reduce(
    (sum, id) => sum + asArray(teams?.[id]?.injuryChanges).length,
    0,
  );
  const counts = {
    tbd_resolved: 0,
    time_changed: 0,
    date_changed: 0,
    added: 0,
    status_changed: 0,
    removed: 0,
  };
  for (const change of scheduleChanges) {
    if (Object.hasOwn(counts, change.type)) counts[change.type] += 1;
  }
  const bits = [];
  if (counts.added) bits.push(`${counts.added} added`);
  if (counts.tbd_resolved) bits.push(`${counts.tbd_resolved} TBD resolved`);
  if (counts.time_changed) bits.push(`${counts.time_changed} time change${counts.time_changed === 1 ? "" : "s"}`);
  if (counts.date_changed) bits.push(`${counts.date_changed} date change${counts.date_changed === 1 ? "" : "s"}`);
  if (counts.status_changed) bits.push(`${counts.status_changed} status change${counts.status_changed === 1 ? "" : "s"}`);
  if (counts.removed) bits.push(`${counts.removed} removed`);
  if (injuryCount) bits.push(`${injuryCount} injury change${injuryCount === 1 ? "" : "s"}`);
  if (!bits.length) return "No schedule or injury changes.";
  return bits.join("; ");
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
  if (dayMode.includeColtsMondayRecap) {
    const recap = asArray(teams?.colts?.mondayRecapGames);
    const last = teams?.colts?.lastCompletedGame;
    if (!recap.length && !last) {
      warnings.push("Monday Colts recap enabled but no Colts final in the prior Mon–Sun ET week.");
    }
  }
  return warnings;
}

function stripInternal(teamBrief) {
  const { _seenFinalGameIds, ...publicTeam } = teamBrief;
  void _seenFinalGameIds;
  return publicTeam;
}

/**
 * Build the next state blob to persist (for --write-state).
 */
export function buildBriefState(snapshot, {
  generatedAt,
  timeZone = DEFAULT_TZ,
  teamSeen = {},
  ufcSeen = [],
  teamInjuries = null,
} = {}) {
  const teams = {};
  for (const id of TEAM_IDS) {
    const team = findTeam(snapshot, id);
    teams[id] = {
      injuries: teamInjuries
        ? asArray(teamInjuries[id])
        : asArray(team?.availability).map(summarizeInjury),
      schedule: trackableGames(team?.schedule, timeZone),
      seenFinalGameIds: asArray(teamSeen[id]),
    };
  }
  return {
    schemaVersion: 1,
    generatedAt: generatedAt || null,
    teams,
    ufc: {
      schedule: asArray(snapshot?.ufc?.schedule)
        .filter((event) => event.status === "scheduled" || event.status === "postponed")
        .map((event) => summarizeUfcEvent(event, timeZone)),
      seenFinalGameIds: asArray(ufcSeen),
    },
  };
}

function hasNewResults(teams, ufc) {
  for (const id of TEAM_IDS) {
    if (asArray(teams?.[id]?.recentGames).some((game) => game.isNew)) return true;
    if (teams?.[id]?.lastCompletedGame?.isNew) return true;
    if (asArray(teams?.[id]?.mondayRecapGames).some((game) => game.isNew)) return true;
  }
  if (ufc?.recentEvent?.isNew) return true;
  return false;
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
  const firstRun = priorState == null;
  const earlyWarnings = [];

  // Season phase for dayMode needs a quick pass on Colts first.
  const coltsPhase = seasonPhaseFor(findTeam(snapshot, "colts")?.seasonState);
  const dayMode = computeDayMode(when, {
    coltsSeasonPhase: coltsPhase,
    timeZone,
  });

  const teamsRaw = {};
  for (const id of TEAM_IDS) {
    teamsRaw[id] = buildTeamBrief(
      findTeam(snapshot, id),
      priorTeamState(priorState, id),
      when,
      timeZone,
      {
        firstRun,
        includeMondayRecap: id === "colts" && dayMode.includeColtsMondayRecap,
        warnings: earlyWarnings,
      },
    );
  }

  const ufcRaw = buildUfcBrief(snapshot.ufc, priorState?.ufc, when, timeZone, firstRun);

  const scheduleChanges = [];
  if (!firstRun) {
    for (const id of TEAM_IDS) {
      const team = findTeam(snapshot, id);
      const lookup = new Map(
        asArray(team?.schedule).map((game) => [String(game.id), summarizeGame(game, timeZone)]),
      );
      scheduleChanges.push(
        ...diffSchedule(
          trackableGames(team?.schedule, timeZone),
          priorTeamState(priorState, id)?.schedule,
          { teamId: id, kind: "game", timeZone, currentLookup: lookup },
        ),
      );
    }
    const ufcLookup = new Map(
      asArray(snapshot?.ufc?.schedule).map((event) => [String(event.id), summarizeUfcEvent(event, timeZone)]),
    );
    scheduleChanges.push(
      ...diffSchedule(
        asArray(snapshot?.ufc?.schedule)
          .filter((event) => isTrackableStatus(event.status))
          .map((event) => summarizeUfcEvent(event, timeZone)),
        priorState?.ufc?.schedule,
        { teamId: "ufc", kind: "ufc", timeZone, currentLookup: ufcLookup },
      ),
    );
  }

  const teams = {};
  const teamSeen = {};
  for (const id of TEAM_IDS) {
    teamSeen[id] = teamsRaw[id]._seenFinalGameIds;
    teams[id] = stripInternal(teamsRaw[id]);
  }

  const hasInjuryChanges = TEAM_IDS.some((id) => asArray(teams[id].injuryChanges).length > 0);
  const hasScheduleChanges = scheduleChanges.length > 0;
  const hasNewGameResults = hasNewResults(teams, ufcRaw);

  const mondayWeeklyGames = buildMondayWeeklyGames(snapshot, when, timeZone);
  const ufc = {
    recentEvent: ufcRaw.recentEvent,
    nextEvent: ufcRaw.nextEvent,
  };

  return {
    generatedAt: stamp.generatedAt,
    weekday: stamp.weekday,
    dateLabel: stamp.dateLabel,
    timeLabel: stamp.timeLabel,
    timezone: timeZone,
    dayMode,
    teams,
    ufc,
    mondayWeeklyGames,
    scheduleChanges: firstRun ? [] : scheduleChanges,
    hasNewGameResults,
    hasInjuryChanges,
    hasScheduleChanges,
    changesSummary: firstRun
      ? "First run: baseline state initialized."
      : summarizeChanges(scheduleChanges, teams),
    warnings: [...earlyWarnings, ...collectWarnings(snapshot, teams, dayMode)],
    state: buildBriefState(snapshot, {
      generatedAt: stamp.generatedAt,
      timeZone,
      teamSeen,
      ufcSeen: ufcRaw._seenFinalGameIds,
      teamInjuries: Object.fromEntries(TEAM_IDS.map((id) => [id, teams[id].injuries])),
    }),
  };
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
  lines.push("## Change flags");
  lines.push(`- New game results: ${brief.hasNewGameResults}`);
  lines.push(`- Injury changes: ${brief.hasInjuryChanges}`);
  lines.push(`- Schedule changes: ${brief.hasScheduleChanges}`);
  lines.push("");
  for (const id of TEAM_IDS) {
    const team = brief.teams[id];
    lines.push(`## ${id}`);
    lines.push(`- Record: ${team.record ?? "—"}`);
    lines.push(`- Season phase: ${team.seasonPhase ?? "—"}`);
    const nextLabel = team.nextGame
      ? `${team.nextGame.away?.abbr} @ ${team.nextGame.home?.abbr} (${team.nextGame.startEt?.timeLabel ?? team.nextGame.start})`
      : "—";
    lines.push(`- Next: ${nextLabel}`);
    lines.push(`- Recent (36h): ${team.recentGames.length}`);
    if (team.lastCompletedGame) {
      lines.push(`- Last completed: ${team.lastCompletedGame.id} (${team.lastCompletedGame.startEt?.dateLabel ?? ""})`);
    }
    if (team.mondayRecapGames) {
      lines.push(`- Monday recap games: ${team.mondayRecapGames.length}`);
    }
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
    const et = game.startEt;
    const when = et
      ? `${et.weekday.slice(0, 3)}, ${et.dateLabel} ${et.timeLabel}`
      : (game.start || "—");
    lines.push(`- ${when}: [${game.teamId}] ${label}`);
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
