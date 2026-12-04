import { expect, test } from "bun:test";
import {
  causeCode,
  connectorId,
  deckCore,
  diagnosticsKey,
  milliseconds,
  plug,
  valueOrThrow,
} from "../index.ts";
import type { CallTrace, Connector, DeckLog } from "../index.ts";
import { pageIndex, profileName } from "../contract/brands.ts";
import { fakeConnector } from "../testing/index.ts";
import {
  ada,
  copyOf,
  dialRecipe,
  every,
  grace,
  holdAfter,
  idOf,
  keyId,
  keyWith,
  noteOf,
  otherKeyId,
  press,
  rig,
  settle,
  stepKey,
  unknownKeyId,
} from "./support/rig.ts";
import type { Roster, Rig } from "./support/rig.ts";

const copy = copyOf("key-1");
const copyId = idOf("key-1");
const second = copyOf("key-2");
const secondId = idOf("key-2");
const people = valueOrThrow(connectorId("people"));
const recorded: CallTrace = {
  kind: "recorded",
  causeCode: valueOrThrow(causeCode("DOMAIN_DEADLINE_EXCEEDED")),
  diagnostics: valueOrThrow(diagnosticsKey("/state/run-0001.jsonl")),
};
const timedOut: CallTrace = { kind: "noAnswer", why: "timeout" };
const rejected: CallTrace = { kind: "noAnswer", why: "rejected" };

function labels(rigged: Rig): Array<string> {
  return rigged.surface.keys.map((key) => key.card.image);
}

function ofKind<Kind extends DeckLog["kind"]>(
  rigged: Rig,
  kind: Kind,
): Array<Extract<DeckLog, { kind: Kind }>> {
  return rigged.logs.filter(
    (entry): entry is Extract<DeckLog, { kind: Kind }> => entry.kind === kind,
  );
}

async function laterRead(rigged: Rig, data: Roster): Promise<void> {
  rigged.connector.answer({ ok: true, data });
  await rigged.clock.advance(every);
}

async function laterFailure(rigged: Rig): Promise<void> {
  rigged.connector.answer({ ok: false, kind: "feed", trace: timedOut });
  await rigged.clock.advance(every);
}

function twoPlugs(
  first: Connector<Roster>,
  other: Connector<Roster>,
  ids: readonly [typeof keyId, typeof keyId],
): Array<ReturnType<typeof plug>> {
  return [plug(ids[0], first, stepKey), plug(ids[1], other, stepKey)];
}

test("two Connector objects with one id throw", () => {
  const rigged = rig();
  const first = fakeConnector<Roster>({ id: "people", every });
  const other = fakeConnector<Roster>({ id: "people", every });

  expect(() =>
    deckCore(
      rigged.ports,
      rigged.timing,
      twoPlugs(first.connector, other.connector, [keyId, otherKeyId]),
    ),
  ).toThrow("held by two different Connector objects");
});

test("a duplicate Plug id throws", () => {
  const rigged = rig();
  const first = fakeConnector<Roster>({ id: "people", every });

  expect(() =>
    deckCore(
      rigged.ports,
      rigged.timing,
      twoPlugs(first.connector, first.connector, [keyId, keyId]),
    ),
  ).toThrow("appears twice");
});

test("a watch Connector throws before the Live feed", () => {
  const rigged = rig();
  const fake = fakeConnector<Roster>({ id: "people", every });
  const watching: Connector<Roster> = {
    ...fake.connector,
    read: {
      kind: "watch",
      fetch: fake.connector.read.fetch,
      watch: () => ({ stop: () => undefined }),
    },
  };

  expect(() =>
    deckCore(rigged.ports, rigged.timing, [plug(keyId, watching, stepKey)]),
  ).toThrow("watch Connector is refused");
});

test("a dial Plug throws before the Dial engine", () => {
  const rigged = rig();
  const fake = fakeConnector<Roster>({ id: "people", every });

  expect(() =>
    deckCore(rigged.ports, rigged.timing, [
      plug(keyId, fake.connector, dialRecipe),
    ]),
  ).toThrow("Dial recipe is refused");
});

test("a valid set of Plugs starts", async () => {
  const rigged = rig();
  const first = fakeConnector<Roster>({ id: "people", every });
  const other = fakeConnector<Roster>({ id: "lights", every });
  const core = deckCore(
    rigged.ports,
    rigged.timing,
    twoPlugs(first.connector, other.connector, [keyId, otherKeyId]),
  );
  first.answer({ ok: true, data: ada });

  expect(await core.appear(copy)).toEqual({ kind: "placed" });
});

test("appear for an unknown control returns unknownControl and logs", async () => {
  const rigged = rig();

  const result = await rigged.core.appear(
    copyOf("key-1", { control: unknownKeyId }),
  );

  expect(result).toEqual({ kind: "unknownControl", control: unknownKeyId });
  expect(rigged.logs).toEqual([
    { kind: "unknownControl", control: unknownKeyId },
  ]);
});

test("appear twice with one id replaces the old copy", async () => {
  const rigged = rig();
  await rigged.placed(copyOf("key-1", { saved: { step: 1 } }));
  await rigged.core.appear(copyOf("key-1", { saved: { step: 5 } }));
  const drawn = rigged.surface.keys.length;

  await laterRead(rigged, grace);

  expect(rigged.surface.keys.length).toBe(drawn + 1);
  expect(labels(rigged).at(-1)).toContain("Grace 5");
  await press(rigged, copyId, holdAfter);
  expect(rigged.surface.saves).toEqual([{ copy: copyId, saved: { step: 6 } }]);
  expect(rigged.clock.pending()).toBe(1);
});

test("input before the first read does nothing", async () => {
  const rigged = rig();
  const appearing = rigged.core.appear(copy);
  await rigged.core.input(copyId, { kind: "keyDown" });

  rigged.connector.land(ada);
  await appearing;
  await rigged.core.input(copyId, { kind: "keyUp" });

  expect(rigged.opened).toEqual([]);
  expect(rigged.surface.saves).toEqual([]);
});

test("input for an unknown copy does nothing", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await rigged.core.input(idOf("ghost"), { kind: "keyDown" });
  await rigged.core.input(idOf("ghost"), { kind: "keyUp" });

  expect(rigged.opened).toEqual([]);
  expect(rigged.logs.filter((entry) => entry.kind === "caught")).toEqual([]);
});

test("dial input on a key does nothing", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await rigged.core.input(copyId, { kind: "keyDown" });
  await rigged.core.input(copyId, { kind: "dialPress" });

  expect(rigged.opened).toEqual([]);
  expect(rigged.surface.signals).toEqual([]);
});

test("a key press on a read, known key copy returns its Intent", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await press(rigged, copyId);

  expect(rigged.opened).toEqual([noteOf]);
});

test("disappear between key down and key up fires nothing", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  await rigged.core.input(copyId, { kind: "keyDown" });

  rigged.core.disappear(copyId);
  await rigged.core.input(copyId, { kind: "keyUp" });

  expect(rigged.opened).toEqual([]);
  expect(rigged.surface.saves).toEqual([]);
});

test("a read that lands after disappear draws nothing", async () => {
  const rigged = rig();
  const appearing = rigged.core.appear(copy);
  await settle();
  const drawn = rigged.surface.keys.length;

  rigged.core.disappear(copyId);
  rigged.connector.land(ada);
  await appearing;

  expect(rigged.surface.keys.length).toBe(drawn);
  expect(rigged.clock.pending()).toBe(0);
});

test("a new first copy starts a fresh reading", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  rigged.core.disappear(copyId);

  const appearing = rigged.core.appear(second);
  await settle();
  await rigged.core.input(secondId, { kind: "keyDown" });
  await rigged.core.input(secondId, { kind: "keyUp" });

  expect(labels(rigged).at(-1)).toContain("Reading");
  expect(rigged.opened).toEqual([]);

  rigged.connector.land(grace);
  await appearing;
  expect(labels(rigged).at(-1)).toContain("Grace 0");
});

test("a read that lands while the copy is shown draws", async () => {
  const rigged = rig();
  const appearing = rigged.core.appear(copy);
  await settle();
  const drawn = rigged.surface.keys.length;

  rigged.connector.land(ada);
  await appearing;

  expect(rigged.surface.keys.length).toBe(drawn + 1);
  expect(labels(rigged).at(-1)).toContain("Ada 0");
});

test("events are ignored before the Live feed", () => {
  const rigged = rig();

  rigged.core.event({ kind: "systemWoke" });
  rigged.core.event({ kind: "systemWoke" });

  expect(rigged.logs).toEqual([{ kind: "eventIgnored", event: "systemWoke" }]);
});

test("stop cancels every timer", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  expect(rigged.clock.pending()).toBe(1);

  rigged.core.stop();
  await rigged.clock.advance(every * 3);

  expect(rigged.clock.pending()).toBe(0);
  expect(rigged.connector.fetches()).toBe(1);
});

test("a read that lands after stop draws nothing", async () => {
  const rigged = rig();
  const appearing = rigged.core.appear(copy);
  await settle();
  const drawn = rigged.surface.keys.length;

  rigged.core.stop();
  rigged.connector.land(ada);
  await appearing;

  expect(rigged.surface.keys.length).toBe(drawn);
});

test("a press after stop does nothing", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  rigged.core.stop();
  await press(rigged, copyId);
  expect(rigged.opened).toEqual([]);

  rigged.connector.answer({ ok: true, data: ada });
  expect(await rigged.core.appear(second)).toEqual({ kind: "placed" });
  expect(rigged.connector.fetches()).toBe(1);
});

test("two copies of one Connector appearing together share one read", async () => {
  const rigged = rig();
  const first = rigged.core.appear(copy);
  const other = rigged.core.appear(second);
  await settle();
  expect(rigged.connector.fetches()).toBe(1);

  rigged.connector.land(ada);
  await Promise.all([first, other]);

  expect(rigged.connector.fetches()).toBe(1);
  const lastCards = rigged.surface.keys.filter((key) =>
    key.card.image.includes("Ada 0"),
  );
  expect(lastCards.map((key) => key.copy).sort()).toEqual([copyId, secondId]);
});

test("a Connector call that rejects is logged and counts as a failed read", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  rigged.connector.answer("rejects", "rejects");
  await rigged.clock.advance(every);
  await rigged.clock.advance(every);

  expect(ofKind(rigged, "readFailed")).toHaveLength(2);
  expect(ofKind(rigged, "wentStale")).toHaveLength(1);
  expect(labels(rigged).at(-1)).toContain("Offline");
});

test("a scheduled callback that throws is logged and polling continues", async () => {
  const rigged = rig({
    recipe: {
      ...stepKey,
      card: (reading, view) => {
        if (reading.kind === "read" && reading.state.name === "Boom")
          throw new Error("The card throws.");
        return stepKey.card(reading, view);
      },
    },
  });
  await rigged.placed(copy);

  await laterRead(rigged, { name: "Boom" });
  expect(rigged.logs).toContainEqual({ kind: "caught", where: "schedule" });

  await laterRead(rigged, grace);
  expect(rigged.connector.fetches()).toBe(3);
  expect(labels(rigged).at(-1)).toContain("Grace 0");
});

test("one failed read keeps the card fresh", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await laterFailure(rigged);

  expect(labels(rigged).at(-1)).not.toContain("Offline");
  expect(ofKind(rigged, "wentStale")).toEqual([]);
});

test("two failed reads make a Stale card and a good read clears it", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await laterFailure(rigged);
  await laterFailure(rigged);
  expect(labels(rigged).at(-1)).toContain("Ada 0 Offline");

  await laterRead(rigged, ada);
  expect(labels(rigged).at(-1)).toContain("Ada 0");
  expect(labels(rigged).at(-1)).not.toContain("Offline");
});

test("two failed reads before any good read show the Offline card and a good read clears it", async () => {
  const rigged = rig();
  await rigged.placed(copy, { ok: false, kind: "feed", trace: timedOut });
  expect(labels(rigged).at(-1)).toContain("Reading");

  await laterFailure(rigged);
  expect(labels(rigged).at(-1)).toContain("Offline");
  expect(labels(rigged).at(-1)).not.toContain("Reading");
  expect(ofKind(rigged, "wentStale")).toHaveLength(1);

  await laterFailure(rigged);
  expect(ofKind(rigged, "wentStale")).toHaveLength(1);

  await laterRead(rigged, ada);
  expect(labels(rigged).at(-1)).toContain("Ada 0");
  expect(labels(rigged).at(-1)).not.toContain("Offline");
  expect(ofKind(rigged, "wentFresh")).toHaveLength(1);
});

test("a saved view comes back through a new deckCore", async () => {
  const first = rig();
  await first.placed(copy);
  await press(first, copyId, holdAfter);
  const saved = first.surface.saves.at(-1)?.saved;

  const reopened = rig();
  await reopened.placed(copyOf("key-1", { saved }));

  expect(labels(reopened).at(-1)).toContain("Ada 1");
});

test("a view Intent redraws and saves only its own copy", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  await rigged.core.appear(second);
  const secondDraws = rigged.surface.keys.filter(
    (key) => key.copy === secondId,
  ).length;

  await press(rigged, copyId, holdAfter);

  expect(rigged.surface.saves).toEqual([{ copy: copyId, saved: { step: 1 } }]);
  const drawn = rigged.surface.keys;
  expect(drawn.at(-1)?.copy).toBe(copyId);
  expect(drawn.filter((key) => key.copy === secondId)).toHaveLength(
    secondDraws,
  );

  await laterRead(rigged, grace);
  const lastSecond = drawn.filter((key) => key.copy === secondId).at(-1);
  expect(lastSecond?.card.image).toContain("Grace 0");
});

test("an unchanged view is not saved again", async () => {
  const rigged = rig({
    recipe: keyWith({
      hold: { kind: "view", next: { step: 3 } },
    }),
  });
  await rigged.placed(copy);

  await press(rigged, copyId, holdAfter);
  await press(rigged, copyId, holdAfter);

  expect(rigged.surface.saves).toEqual([{ copy: copyId, saved: { step: 3 } }]);
});

test("a failed save is retried on the next draw", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  rigged.surface.fail.saveView = true;

  await press(rigged, copyId, holdAfter);
  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: keyId,
    failed: "save",
  });
  expect(rigged.surface.saves).toHaveLength(1);

  rigged.surface.fail.saveView = false;
  await laterRead(rigged, grace);

  expect(rigged.surface.saves).toEqual([
    { copy: copyId, saved: { step: 1 } },
    { copy: copyId, saved: { step: 1 } },
  ]);
});

test("a failed open flashes warning on the asking copy only", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  await rigged.core.appear(second);
  rigged.open.next = "failed";

  await press(rigged, copyId);

  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: keyId,
    failed: "open",
  });
  expect(rigged.surface.signals).toEqual([{ copy: copyId, signal: "warning" }]);
});

test("an open that rejects is a failed open", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  rigged.open.next = "rejects";

  await press(rigged, copyId);

  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: keyId,
    failed: "open",
  });
  expect(rigged.surface.signals).toEqual([{ copy: copyId, signal: "warning" }]);
});

test("a signal Intent flashes its signal on the asking copy", async () => {
  const rigged = rig({
    recipe: keyWith({ press: { kind: "signal", signal: "tick" } }),
  });
  await rigged.placed(copy);

  await press(rigged, copyId);
  expect(rigged.surface.signals).toEqual([{ copy: copyId, signal: "tick" }]);

  rigged.surface.fail.signal = true;
  await press(rigged, copyId);
  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: keyId,
    failed: "display",
  });
});

test("a jump Intent flashes warning and logs jump", async () => {
  const rigged = rig({
    recipe: keyWith({
      press: {
        kind: "jump",
        profile: valueOrThrow(profileName("Wiki Deck")),
        page: valueOrThrow(pageIndex(1)),
      },
    }),
  });
  await rigged.placed(copy);

  await press(rigged, copyId);

  expect(rigged.logs).toContainEqual({
    kind: "surfaceFailed",
    control: keyId,
    failed: "jump",
  });
  expect(rigged.surface.signals).toEqual([{ copy: copyId, signal: "warning" }]);
});

test("a send Intent flashes warning until the send queue lands", async () => {
  const rigged = rig({
    recipe: keyWith({ press: { kind: "send", target: grace } }),
  });
  await rigged.placed(copy);

  await press(rigged, copyId);

  expect(rigged.surface.signals).toEqual([{ copy: copyId, signal: "warning" }]);
  expect(rigged.connector.fetches()).toBe(1);
});

test("a failed read logs its Connector, error kind and recorded trace", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  rigged.connector.answer({ ok: false, kind: "deadline", trace: recorded });
  await rigged.clock.advance(every);

  expect(ofKind(rigged, "readFailed")).toEqual([
    {
      kind: "readFailed",
      connector: people,
      took: valueOrThrow(milliseconds(0)),
      errorKind: "deadline",
      trace: recorded,
    },
  ]);
});

test("a landed read logs its duration from the injected clock", async () => {
  const rigged = rig();
  const appearing = rigged.core.appear(copy);
  await rigged.clock.advance(40);

  rigged.connector.land(ada);
  await appearing;

  expect(ofKind(rigged, "readLanded")).toEqual([
    {
      kind: "readLanded",
      connector: people,
      took: valueOrThrow(milliseconds(40)),
    },
  ]);
});

test("a process killed by its backstop timeout logs a noAnswer timeout trace", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  rigged.connector.answer({ ok: false, kind: "unreachable", trace: timedOut });
  await rigged.clock.advance(every);

  expect(ofKind(rigged, "readFailed").map((entry) => entry.trace)).toEqual([
    timedOut,
  ]);
});

test("a rejected Connector call logs a noAnswer rejected trace", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  rigged.connector.answer("rejects");
  await rigged.clock.advance(every);

  const failed = ofKind(rigged, "readFailed");
  expect(failed.map((entry) => entry.trace)).toEqual([rejected]);
  expect(failed.map((entry) => entry.errorKind)).toEqual(["unreachable"]);
});

test("the reading's change to stale and back is logged once each", async () => {
  const rigged = rig();
  await rigged.placed(copy);

  await laterFailure(rigged);
  await laterFailure(rigged);
  await laterFailure(rigged);
  await laterRead(rigged, ada);
  await laterRead(rigged, ada);

  expect(ofKind(rigged, "wentStale")).toHaveLength(1);
  expect(ofKind(rigged, "wentFresh")).toHaveLength(1);
});

test("no log entry carries a person's name or Note link", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  await press(rigged, copyId);
  rigged.open.next = "failed";
  await press(rigged, copyId);
  await press(rigged, copyId, holdAfter);
  await laterRead(rigged, grace);
  await laterFailure(rigged);
  await laterFailure(rigged);
  rigged.core.event({ kind: "systemWoke" });

  const written = JSON.stringify(rigged.logs);
  expect(rigged.logs.length).toBeGreaterThan(5);
  expect(written).not.toContain("Ada");
  expect(written).not.toContain("Grace");
  expect(written).not.toContain("obsidian");
  expect(written).not.toContain("Lovelace");
});

test("a draw that settles after disappear saves nothing", async () => {
  const rigged = rig();
  await rigged.placed(copy);
  rigged.surface.hold.drawKey = true;
  const holding = press(rigged, copyId, holdAfter);
  await settle();

  rigged.core.disappear(copyId);
  rigged.surface.hold.drawKey = false;
  rigged.surface.release();
  await holding;

  expect(rigged.surface.saves).toEqual([]);
  expect(rigged.logs.filter((entry) => entry.kind === "surfaceFailed")).toEqual(
    [],
  );
});
