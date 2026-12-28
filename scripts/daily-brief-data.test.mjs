import test from "node:test";
import assert from "node:assert/strict";
import { mkdtempSync, readFileSync, writeFileSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, dirname } from "node:path";
import { fileURLToPath } from "node:url";
import { spawnSync } from "node:child_process";
import {
  COLTS_MONDAY_RECAP_THROUGH,
  buildDailyBrief,
  buildMondayWeeklyGames,
  computeDayMode,
  diffInjuries,
  diffSchedule,
  formatDailyBrief,
  formatGeneratedAt,
  seasonPhaseFor,
  summarizeGame,
} from "./daily-brief-lib.mjs";
import { parseArgs, runDailyBrief, writeStateAtomic } from "./daily-brief-data.mjs";

const root = join(dirname(fileURLToPath(import.meta.url)), "..");
const cli = join(root, "scripts/daily-brief-data.mjs");

function game(overrides = {}) {
  return {
    id: "g1",
    // Sunday 4:30 PM ET — inside the 36h window from Monday 1:00 PM ET.
    start: "2026-12-27T21:30:00.000Z",
    status: "final",
    detail: "Final",
    timeValid: true,
    venue: "Lucas Oil Stadium",
    broadcast: "NFL Network",
    ours: "home",
    home: { abbr: "IND", name: "Indianapolis Colts", shortName: "Colts", score: "23", winner: false },
    away: { abbr: "CIN", name: "Cincinnati Bengals", shortName: "Bengals", score: "41", winner: true },
    ...overrides,
  };
}

function team(id, overrides = {}) {
  const defaults = {
    colts: {
      name: "Indianapolis Colts",
      record: "4-11",
      seasonState: "Regular season",
      availability: [
        { name: "Justin Walley", position: "CB", status: "Out", reason: "Concussion" },
        { name: "Alec Pierce", position: "WR", status: "IR", reason: "Concussion" },
      ],
      nextGame: game({
        id: "next-colts",
        start: "2027-01-03T18:00:00.000Z",
        status: "scheduled",
        detail: "1:00 PM ET",
        home: { abbr: "CLE", name: "Cleveland Browns", score: null, winner: false },
        away: { abbr: "IND", name: "Indianapolis Colts", score: null, winner: false },
        ours: "away",
      }),
      recent: [game()],
      schedule: [
        game(),
        game({
          id: "next-colts",
          start: "2027-01-03T18:00:00.000Z",
          status: "scheduled",
          detail: "1:00 PM ET",
          home: { abbr: "CLE", name: "Cleveland Browns", score: null, winner: false },
          away: { abbr: "IND", name: "Indianapolis Colts", score: null, winner: false },
          ours: "away",
        }),
        game({
          id: "tbd-colts",
          start: "2027-01-10T05:00:00.000Z",
          status: "scheduled",
          detail: "TBD",
          timeValid: false,
          broadcast: null,
          home: { abbr: "IND", name: "Indianapolis Colts", score: null, winner: false },
          away: { abbr: "JAX", name: "Jacksonville Jaguars", score: null, winner: false },
          ours: "home",
        }),
      ],
    },
    pacers: {
      name: "Indiana Pacers",
      record: "14-18",
      seasonState: "Regular season",
      availability: [
        { name: "Tyrese Haliburton", position: "G", status: "Out", reason: "Hamstring" },
      ],
      nextGame: game({
        id: "next-pacers",
        start: "2026-12-30T00:00:00.000Z",
        status: "scheduled",
        detail: "7:00 PM ET",
        home: { abbr: "IND", name: "Indiana Pacers", score: null, winner: false },
        away: { abbr: "LAC", name: "LA Clippers", score: null, winner: false },
        ours: "home",
      }),
      recent: [],
      schedule: [
        game({
          id: "pacers-utah",
          // Sunday evening ET — inside the 36h recent window.
          start: "2026-12-27T22:00:00.000Z",
          status: "final",
          home: { abbr: "UTA", name: "Utah Jazz", score: "114", winner: false },
          away: { abbr: "IND", name: "Indiana Pacers", score: "118", winner: true },
          ours: "away",
        }),
        game({
          id: "pacers-denver",
          // Monday 8:00 PM ET — inside Mon–Sun weekly window.
          start: "2026-12-29T01:00:00.000Z",
          status: "scheduled",
          home: { abbr: "DEN", name: "Denver Nuggets", score: null, winner: false },
          away: { abbr: "IND", name: "Indiana Pacers", score: null, winner: false },
          ours: "away",
        }),
        game({
          id: "next-pacers",
          start: "2026-12-30T00:00:00.000Z",
          status: "scheduled",
          detail: "7:00 PM ET",
          home: { abbr: "IND", name: "Indiana Pacers", score: null, winner: false },
          away: { abbr: "LAC", name: "LA Clippers", score: null, winner: false },
          ours: "home",
        }),
      ],
    },
    reds: {
      name: "Cincinnati Reds",
      record: "83-79",
      seasonState: "Offseason",
      availability: [],
      nextGame: game({
        id: "reds-opener",
        start: "2027-03-26T17:10:00.000Z",
        status: "scheduled",
        detail: "TBD",
        timeValid: false,
        home: { abbr: "CIN", name: "Cincinnati Reds", score: null, winner: false },
        away: { abbr: "STL", name: "St. Louis Cardinals", score: null, winner: false },
        ours: "home",
      }),
      recent: [],
      schedule: [
        game({
          id: "reds-opener",
          start: "2027-03-26T17:10:00.000Z",
          status: "scheduled",
          detail: "TBD",
          timeValid: false,
          home: { abbr: "CIN", name: "Cincinnati Reds", score: null, winner: false },
          away: { abbr: "STL", name: "St. Louis Cardinals", score: null, winner: false },
          ours: "home",
        }),
      ],
    },
  };
  return {
    id,
    league: id === "colts" ? "NFL" : id === "pacers" ? "NBA" : "MLB",
    ...defaults[id],
    ...overrides,
  };
}

function snapshot(overrides = {}) {
  return {
    schemaVersion: 1,
    updatedAt: "2026-12-28T18:00:00.000Z",
    timezone: "America/New_York",
    teams: [team("colts"), team("pacers"), team("reds")],
    ufc: {
      id: "ufc",
      league: "UFC",
      name: "UFC",
      shortName: "UFC",
      seasonState: null,
      nextEvent: {
        id: "ufc-next",
        name: "UFC Fight Night: Rodriguez vs. Garcia",
        shortName: "UFC Fight Night",
        start: "2027-01-16T22:00:00.000Z",
        status: "scheduled",
        detail: "8:00 PM ET",
        timeValid: true,
        venue: "Dallas",
        broadcast: "Paramount+",
        fights: [{ id: "1" }, { id: "2" }],
      },
      recent: [
        {
          id: "ufc-old",
          name: "UFC 335: Oliveira vs. Lopes",
          start: "2026-12-12T22:00:00.000Z",
          status: "final",
          timeValid: true,
          fights: [],
        },
      ],
      schedule: [
        {
          id: "ufc-old",
          name: "UFC 335: Oliveira vs. Lopes",
          start: "2026-12-12T22:00:00.000Z",
          status: "final",
          timeValid: true,
          fights: [],
        },
        {
          id: "ufc-next",
          name: "UFC Fight Night: Rodriguez vs. Garcia",
          shortName: "UFC Fight Night",
          start: "2027-01-16T22:00:00.000Z",
          status: "scheduled",
          detail: "8:00 PM ET",
          timeValid: true,
          venue: "Dallas",
          broadcast: "Paramount+",
          fights: [{ id: "1" }, { id: "2" }],
        },
      ],
    },
    ...overrides,
  };
}

const MONDAY = "2026-12-28T18:00:00.000Z"; // Monday afternoon ET
const TUESDAY = "2026-12-29T18:00:00.000Z";

test("formatGeneratedAt uses Indianapolis offset and labels", () => {
  const winter = formatGeneratedAt("2026-12-28T18:00:00.000Z");
  assert.match(winter.generatedAt, /2026-12-28T13:00:00-05:00/);
  assert.equal(winter.weekday, "Monday");
  assert.equal(winter.dateLabel, "Dec 28, 2026");
  assert.equal(winter.timeLabel, "1:00 PM ET");
  assert.equal(winter.offset, "-05:00");

  const summer = formatGeneratedAt("2026-07-06T18:00:00.000Z");
  assert.match(summer.generatedAt, /-04:00$/);
  assert.equal(summer.offset, "-04:00");
});

test("dayMode flags Monday/Tuesday and Colts Monday recap window", () => {
  assert.deepEqual(
    computeDayMode(MONDAY, { coltsSeasonPhase: "regular" }),
    { isMonday: true, isTuesday: false, includeColtsMondayRecap: true },
  );
  assert.deepEqual(
    computeDayMode(TUESDAY, { coltsSeasonPhase: "regular" }),
    { isMonday: false, isTuesday: true, includeColtsMondayRecap: false },
  );

  const onCutoff = computeDayMode("2027-01-11T18:00:00.000Z", { coltsSeasonPhase: "offseason" });
  assert.equal(onCutoff.isMonday, true);
  assert.equal(COLTS_MONDAY_RECAP_THROUGH, "2027-01-11");
  assert.equal(onCutoff.includeColtsMondayRecap, true);

  const afterCutoff = computeDayMode("2027-01-18T18:00:00.000Z", { coltsSeasonPhase: "offseason" });
  assert.equal(afterCutoff.isMonday, true);
  assert.equal(afterCutoff.includeColtsMondayRecap, false);

  const playoffOverride = computeDayMode("2027-01-18T18:00:00.000Z", { coltsSeasonPhase: "playoffs" });
  assert.equal(playoffOverride.includeColtsMondayRecap, true);
});

test("seasonPhase maps Reds labels", () => {
  assert.equal(seasonPhaseFor("Offseason"), "offseason");
  assert.equal(seasonPhaseFor("Spring training"), "spring");
  assert.equal(seasonPhaseFor("Regular season"), "regular");
  assert.equal(seasonPhaseFor("Postseason"), "postseason");
  assert.equal(seasonPhaseFor("Playoffs"), "playoffs");
});

test("first run with missing state initializes a clean baseline", () => {
  const brief = buildDailyBrief({
    snapshot: snapshot(),
    priorState: null,
    now: MONDAY,
  });
  assert.deepEqual(brief.scheduleChanges, []);
  assert.deepEqual(brief.teams.colts.injuryChanges, []);
  assert.deepEqual(brief.teams.pacers.injuryChanges, []);
  assert.deepEqual(brief.teams.reds.injuryChanges, []);
  assert.match(brief.changesSummary, /First run/i);
  assert.equal(brief.state.schemaVersion, 1);
  assert.ok(brief.state.teams.colts.schedule.some((g) => g.id === "tbd-colts"));
  assert.equal(brief.dayMode.isMonday, true);
  assert.equal(brief.dayMode.includeColtsMondayRecap, true);
});

test("builds teams.colts/pacers/reds with recentGames, nextGame, injuries, tbd", () => {
  const brief = buildDailyBrief({
    snapshot: snapshot(),
    priorState: null,
    now: MONDAY,
  });

  assert.equal(brief.teams.colts.record, "4-11");
  assert.equal(brief.teams.colts.seasonPhase, "regular");
  assert.equal(brief.teams.colts.recentGames.length, 1);
  assert.equal(brief.teams.colts.recentGames[0].id, "g1");
  assert.equal(brief.teams.colts.nextGame.id, "next-colts");
  assert.equal(brief.teams.colts.injuries.length, 2);
  assert.equal(brief.teams.colts.tbdGames[0].id, "tbd-colts");

  assert.equal(brief.teams.pacers.record, "14-18");
  assert.equal(brief.teams.pacers.seasonPhase, "regular");
  assert.equal(brief.teams.pacers.recentGames[0].id, "pacers-utah");

  assert.equal(brief.teams.reds.seasonPhase, "offseason");
  assert.equal(brief.teams.reds.tbdGames[0].id, "reds-opener");

  const spring = buildDailyBrief({
    snapshot: snapshot({
      teams: [
        team("colts"),
        team("pacers"),
        team("reds", { seasonState: "Spring training" }),
      ],
    }),
    now: MONDAY,
  });
  assert.equal(spring.teams.reds.seasonPhase, "spring");
});

test("ufc recentEvent respects the 48h window", () => {
  const base = snapshot();
  const withRecent = snapshot({
    ufc: {
      ...base.ufc,
      schedule: [
        {
          id: "ufc-fresh",
          name: "UFC Fight Night: Fresh",
          start: "2026-12-27T02:00:00.000Z",
          status: "final",
          timeValid: true,
          fights: [{ id: "a" }],
        },
        base.ufc.nextEvent,
      ],
      recent: [
        {
          id: "ufc-fresh",
          name: "UFC Fight Night: Fresh",
          start: "2026-12-27T02:00:00.000Z",
          status: "final",
          fights: [{ id: "a" }],
        },
      ],
    },
  });

  const brief = buildDailyBrief({ snapshot: withRecent, now: MONDAY });
  assert.equal(brief.ufc.recentEvent.id, "ufc-fresh");
  assert.equal(brief.ufc.nextEvent.id, "ufc-next");

  const stale = buildDailyBrief({ snapshot: snapshot(), now: MONDAY });
  assert.equal(stale.ufc.recentEvent, null);
});

test("mondayWeeklyGames covers Mon–Sun ET window", () => {
  const weekly = buildMondayWeeklyGames(snapshot(), MONDAY);
  assert.deepEqual(weekly.window, { start: "2026-12-28", end: "2027-01-03" });
  const ids = weekly.games.map((g) => g.id);
  assert.ok(ids.includes("pacers-denver"));
  assert.ok(ids.includes("next-pacers"));
  assert.ok(ids.includes("next-colts"));
  assert.ok(!ids.includes("ufc-next"));
  assert.ok(!ids.includes("g1")); // Sunday Dec 27 is prior week
});

test("scheduleChanges detects tbd_resolved, time_changed, date_changed, added", () => {
  const prior = [
    summarizeGame(game({
      id: "tbd-colts",
      start: "2027-01-10T05:00:00.000Z",
      status: "scheduled",
      timeValid: false,
    })),
    summarizeGame(game({
      id: "kickoff",
      start: "2027-01-03T18:00:00.000Z",
      status: "scheduled",
      timeValid: true,
    })),
    summarizeGame(game({
      id: "moved-day",
      start: "2027-01-04T01:00:00.000Z",
      status: "scheduled",
      timeValid: true,
    })),
  ];
  const current = [
    summarizeGame(game({
      id: "tbd-colts",
      start: "2027-01-10T18:00:00.000Z",
      status: "scheduled",
      timeValid: true,
    })),
    summarizeGame(game({
      id: "kickoff",
      start: "2027-01-03T21:25:00.000Z",
      status: "scheduled",
      timeValid: true,
    })),
    summarizeGame(game({
      id: "moved-day",
      start: "2027-01-05T01:00:00.000Z",
      status: "scheduled",
      timeValid: true,
    })),
    summarizeGame(game({
      id: "brand-new",
      start: "2027-01-17T18:00:00.000Z",
      status: "scheduled",
      timeValid: true,
    })),
  ];
  const changes = diffSchedule(current, prior, { teamId: "colts" });
  const byType = Object.fromEntries(changes.map((c) => [c.type, c]));
  assert.equal(byType.tbd_resolved.id, "tbd-colts");
  assert.equal(byType.time_changed.id, "kickoff");
  assert.equal(byType.date_changed.id, "moved-day");
  assert.equal(byType.added.id, "brand-new");
});

test("injuryChanges diffs vs prior state", () => {
  const changes = diffInjuries(
    [
      { name: "Justin Walley", position: "CB", status: "Questionable", reason: "Concussion" },
      { name: "Jonathan Taylor", position: "RB", status: "Out", reason: "Ankle" },
    ],
    [
      { name: "Justin Walley", position: "CB", status: "Out", reason: "Concussion" },
      { name: "Alec Pierce", position: "WR", status: "IR", reason: "Concussion" },
    ],
  );
  const types = changes.map((c) => c.type).sort();
  assert.deepEqual(types, ["added", "removed", "status_changed"]);
});

test("buildDailyBrief wires scheduleChanges from prior state", () => {
  const first = buildDailyBrief({ snapshot: snapshot(), priorState: null, now: MONDAY });
  const nextSnap = snapshot({
    teams: [
      team("colts", {
        schedule: [
          game(),
          game({
            id: "next-colts",
            start: "2027-01-03T21:25:00.000Z",
            status: "scheduled",
            home: { abbr: "CLE", name: "Cleveland Browns", score: null, winner: false },
            away: { abbr: "IND", name: "Indianapolis Colts", score: null, winner: false },
            ours: "away",
          }),
          game({
            id: "tbd-colts",
            start: "2027-01-10T18:00:00.000Z",
            status: "scheduled",
            detail: "1:00 PM ET",
            timeValid: true,
            home: { abbr: "IND", name: "Indianapolis Colts", score: null, winner: false },
            away: { abbr: "JAX", name: "Jacksonville Jaguars", score: null, winner: false },
            ours: "home",
          }),
          game({
            id: "added-bowl",
            start: "2027-01-17T18:00:00.000Z",
            status: "scheduled",
            timeValid: true,
            home: { abbr: "IND", name: "Indianapolis Colts", score: null, winner: false },
            away: { abbr: "KC", name: "Kansas City Chiefs", score: null, winner: false },
            ours: "home",
          }),
        ],
        availability: [
          { name: "Justin Walley", position: "CB", status: "Questionable", reason: "Concussion" },
          { name: "Alec Pierce", position: "WR", status: "IR", reason: "Concussion" },
        ],
      }),
      team("pacers"),
      team("reds"),
    ],
  });
  const second = buildDailyBrief({
    snapshot: nextSnap,
    priorState: first.state,
    now: MONDAY,
  });
  const types = new Set(second.scheduleChanges.map((c) => c.type));
  assert.ok(types.has("tbd_resolved"));
  assert.ok(types.has("time_changed"));
  assert.ok(types.has("added"));
  assert.equal(second.teams.colts.injuryChanges.some((c) => c.type === "status_changed"), true);
});

test("format json and markdown", () => {
  const brief = buildDailyBrief({ snapshot: snapshot(), now: MONDAY });
  const json = formatDailyBrief(brief, "json");
  assert.equal(JSON.parse(json).weekday, "Monday");

  const md = formatDailyBrief(brief, "markdown");
  assert.match(md, /^# Daily brief — Monday/);
  assert.match(md, /## colts/);
  assert.match(md, /## UFC/);
  assert.match(md, /Weekly games/);
});

test("parseArgs reads CLI flags", () => {
  const args = parseArgs([
    "--snapshot", "snap.json",
    "--state", "state.json",
    "--write-state",
    "--now", MONDAY,
    "--tz", "America/Indianapolis",
    "--format", "markdown",
  ]);
  assert.deepEqual(args, {
    snapshot: "snap.json",
    state: "state.json",
    writeState: true,
    now: MONDAY,
    tz: "America/Indianapolis",
    format: "markdown",
  });
});

test("--write-state writes atomically; dry-run leaves state missing", async () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-brief-"));
  const snapPath = join(dir, "snap.json");
  const statePath = join(dir, "state.json");
  writeFileSync(snapPath, `${JSON.stringify(snapshot(), null, 2)}\n`);

  const dry = await runDailyBrief({
    snapshot: snapPath,
    state: statePath,
    writeState: false,
    now: MONDAY,
    tz: "America/Indianapolis",
    format: "json",
  }, { stdout: { write() {} } });
  assert.equal(existsSync(statePath), false);
  assert.ok(dry.state);

  await writeStateAtomic(statePath, dry.state);
  assert.equal(existsSync(statePath), true);
  const written = JSON.parse(readFileSync(statePath, "utf8"));
  assert.equal(written.schemaVersion, 1);

  const viaCli = spawnSync(process.execPath, [
    cli,
    "--snapshot", snapPath,
    "--state", join(dir, "cli-state.json"),
    "--write-state",
    "--now", MONDAY,
    "--format", "json",
  ], { encoding: "utf8" });
  assert.equal(viaCli.status, 0, viaCli.stderr);
  assert.equal(existsSync(join(dir, "cli-state.json")), true);
  const parsed = JSON.parse(viaCli.stdout);
  assert.equal(parsed.weekday, "Monday");
  assert.deepEqual(parsed.scheduleChanges, []);
});

test("CLI --format markdown and missing-state first run", () => {
  const dir = mkdtempSync(join(tmpdir(), "daily-brief-md-"));
  const snapPath = join(dir, "snap.json");
  writeFileSync(snapPath, `${JSON.stringify(snapshot(), null, 2)}\n`);
  const result = spawnSync(process.execPath, [
    cli,
    "--snapshot", snapPath,
    "--state", join(dir, "missing-state.json"),
    "--now", MONDAY,
    "--format", "markdown",
  ], { encoding: "utf8" });
  assert.equal(result.status, 0, result.stderr);
  assert.match(result.stdout, /Daily brief — Monday/);
  assert.match(result.stdout, /First run/);
  assert.equal(existsSync(join(dir, "missing-state.json")), false);
});
