import { expect, test } from "bun:test";
import { actionId, clicks } from "../plugin/brands.ts";
import type { ActionId, Clicks } from "../plugin/brands.ts";
import { DialEngine } from "../plugin/dial-engine.ts";
import type {
  ConnectorResult,
  DeckActionCopy,
  DialEngineLog,
} from "../plugin/dial-engine.ts";
import { peopleConnector } from "../plugin/people-connector.ts";
import type { PeopleLog } from "../plugin/people-connector.ts";
import type { PersonCard } from "../plugin/person-card.ts";
import type { PeopleFeed } from "../src/people-feed.ts";

const roster: PeopleFeed = {
  people: [
    {
      firstName: "Ada",
      plan: "Walk",
      when: "Sun 6 Dec, 10:30",
      noteLink: "obsidian://open?file=Ada",
    },
    { firstName: "Bea", noteLink: "obsidian://open?file=Bea" },
    { firstName: "Cy", plan: "Coffee", noteLink: "obsidian://open?file=Cy" },
  ],
};

function mustActionId(value: string): ActionId {
  const result = actionId(value);
  if (!result.ok) throw new Error(`invalid actionId: ${value}`);
  return result.value;
}

function mustClicks(value: number): Clicks {
  const result = clicks(value);
  if (!result.ok) throw new Error(`invalid clicks: ${String(value)}`);
  return result.value;
}

function harness() {
  let feed: PeopleFeed = roster;
  let failure = false;
  let openingFailure = false;
  const links: string[] = [];
  const logs: string[] = [];
  const scheduled = new Set<() => Promise<void>>();
  const delays: number[] = [];
  const log = (event: DialEngineLog | PeopleLog) => {
    logs.push(JSON.stringify(event));
  };
  const engine = new DialEngine(
    {
      log,
      schedule: (callback, milliseconds) => {
        scheduled.add(callback);
        delays.push(milliseconds);
        return () => {
          scheduled.delete(callback);
        };
      },
    },
    peopleConnector({
      feed: (): Promise<ConnectorResult<PeopleFeed>> =>
        failure
          ? Promise.resolve({ ok: false, kind: "feed" })
          : Promise.resolve({ ok: true, data: feed }),
      open: (link) => {
        if (openingFailure) return Promise.reject(new Error("Bea secret link"));
        links.push(link);
        return Promise.resolve();
      },
      log,
    }),
  );
  const dial = {
    appear: (action: DeckActionCopy<PersonCard>, remembered?: string) =>
      engine.appear(action, remembered),
    disappear: (id: string) => engine.disappear(mustActionId(id)),
    turn: (id: string, delta: number) =>
      engine.turn(mustActionId(id), mustClicks(delta)),
    dialPress: (id: string) => engine.dialPress(mustActionId(id)),
    stripTap: (id: string, longTouch: boolean) =>
      engine.stripTap(mustActionId(id), longTouch ? "long" : "short"),
  };
  function copy(rawId: string) {
    const id = mustActionId(rawId);
    const cards: PersonCard[] = [];
    const layouts: string[] = [];
    const saved: string[] = [];
    return {
      id,
      cards,
      layouts,
      saved,
      setFeedbackLayout: (layout: string) => {
        layouts.push(layout);
        return Promise.resolve();
      },
      setFeedback: (card: PersonCard) => {
        cards.push(card);
        return Promise.resolve();
      },
      saveRemembered: (name: string) => {
        saved.push(name);
        return Promise.resolve();
      },
    };
  }
  return {
    dial,
    copy,
    links,
    logs,
    scheduled,
    delays,
    replace: (value: PeopleFeed) => {
      feed = value;
    },
    fail: () => {
      failure = true;
    },
    recover: () => {
      failure = false;
    },
    failOpening: () => {
      openingFailure = true;
    },
    tick: async () => {
      const callbacks = [...scheduled];
      scheduled.clear();
      for (const callback of callbacks) await callback();
    },
  };
}

test("appear shows the four Person card fields and the saved Current person", async () => {
  const h = harness();
  const a = h.copy("a");
  await h.dial.appear(a, "Ada");
  expect(a.cards.at(-1)).toEqual({
    name: "Ada",
    position: "1/3",
    plan: "Walk",
    when: "Sun 6 Dec, 10:30",
  });
  expect(a.layouts).toEqual(["layouts/person-card.json"]);
  expect(h.delays).toEqual([60000]);
  h.dial.disappear("a");
});

test.each([-1, 2, 8, -7])(
  "Turn %i wraps by its complete signed Click count",
  async (clicksCount) => {
    const h = harness();
    const a = h.copy("a");
    await h.dial.appear(a);
    await h.dial.turn("a", clicksCount);
    expect(a.cards.at(-1)).toEqual({
      name: "Cy",
      position: "3/3",
      plan: "Coffee",
      when: "",
    });
    expect(a.saved.at(-1)).toBe("Cy");
    h.dial.disappear("a");
  },
);

test("Dial release and Strip tap open the Current person's Note link; Long touch does nothing", async () => {
  const h = harness();
  const a = h.copy("a");
  await h.dial.appear(a);
  await h.dial.turn("a", 1);
  await h.dial.dialPress("a");
  await h.dial.stripTap("a", false);
  await h.dial.stripTap("a", true);
  expect(h.links).toEqual([
    "obsidian://open?file=Bea",
    "obsidian://open?file=Bea",
  ]);
  h.dial.disappear("a");
});

test("refresh retains the Current person by name after the roster order changes", async () => {
  const h = harness();
  const a = h.copy("a");
  await h.dial.appear(a);
  await h.dial.turn("a", 1);
  h.replace({
    people: [roster.people[2], roster.people[0], roster.people[1]].filter(
      (p) => p !== undefined,
    ),
  });
  await h.tick();
  expect(a.cards.at(-1)).toEqual({
    name: "Bea",
    position: "3/3",
    plan: "",
    when: "",
  });
  expect(a.layouts).toEqual(["layouts/person-card.json"]);
  h.dial.disappear("a");
});

test("two copies keep independent Current people and disappear cancels their timers", async () => {
  const h = harness();
  const a = h.copy("a");
  const b = h.copy("b");
  await h.dial.appear(a);
  await h.dial.appear(b, "Cy");
  await h.dial.turn("a", 1);
  expect(a.cards.at(-1)?.name).toBe("Bea");
  expect(b.cards.at(-1)?.name).toBe("Cy");
  h.dial.disappear("a");
  h.dial.disappear("b");
  expect(h.scheduled.size).toBe(0);
  await h.dial.turn("a", 1);
  await h.dial.dialPress("a");
  expect(h.links).toEqual([]);
});

test("a single Feed failure preserves the card; two mark it offline and recovery removes that mark", async () => {
  const h = harness();
  const a = h.copy("a");
  await h.dial.appear(a);
  h.fail();
  await h.tick();
  expect(a.cards).toHaveLength(1);
  await h.tick();
  expect(a.cards.at(-1)).toEqual({
    name: "Ada",
    position: "1/3",
    plan: "Walk",
    when: "Offline",
  });
  h.recover();
  await h.tick();
  expect(a.cards.at(-1)?.when).toBe("Sun 6 Dec, 10:30");
  expect(h.logs.join(" ")).not.toMatch(/Ada|Bea|Walk|private|secret|obsidian/);
  h.failOpening();
  await h.dial.dialPress("a");
  expect(h.logs.join(" ")).not.toMatch(/Ada|Bea|Walk|private|secret|obsidian/);
  h.dial.disappear("a");
});

test("an unchanged refresh skips redraw and an empty roster makes opening a no-op", async () => {
  const h = harness();
  const a = h.copy("a");
  await h.dial.appear(a);
  await h.tick();
  expect(a.cards).toHaveLength(1);
  h.replace({ people: [] });
  await h.tick();
  await h.dial.turn("a", -5);
  await h.dial.dialPress("a");
  expect(a.cards.at(-1)).toEqual({
    name: "No people",
    position: "0/0",
    plan: "",
    when: "",
  });
  expect(h.links).toEqual([]);
  h.dial.disappear("a");
});

test("disappear during a pending Feed prevents a late card or another timer", async () => {
  const h = harness();
  const a = h.copy("a");
  let release: (feed: ConnectorResult<PeopleFeed>) => void = () => {};
  const pending = new Promise<ConnectorResult<PeopleFeed>>((resolve) => {
    release = resolve;
  });
  const dial = new DialEngine(
    {
      log: () => {},
      schedule: () => {
        throw new Error("disappeared copy scheduled a timer");
      },
    },
    peopleConnector({
      feed: () => pending,
      open: async () => {},
      log: () => {},
    }),
  );
  const appearing = dial.appear(a);
  dial.disappear(a.id);
  release({ ok: true, data: roster });
  await appearing;
  expect(a.cards).toEqual([]);
});

test("a failed settings write is retried on refresh even when the card is unchanged", async () => {
  const h = harness();
  const a = h.copy("a");
  let rejectSave = true;
  const placed = {
    ...a,
    saveRemembered: (name: string) => {
      if (rejectSave) return Promise.reject(new Error("settings unavailable"));
      return a.saveRemembered(name);
    },
  };
  await h.dial.appear(placed, "Ada");
  await h.dial.turn("a", 1);
  rejectSave = false;
  await h.tick();
  expect(a.saved.at(-1)).toBe("Bea");
  expect(a.cards.at(-1)?.name).toBe("Bea");
  h.dial.disappear("a");
});

test("Turn during a held read is preserved when the read completes", async () => {
  const h = harness();
  const a = h.copy("a");
  let call = 0;
  let release: (feed: ConnectorResult<PeopleFeed>) => void = () => {};
  const logs: string[] = [];
  const scheduled = new Set<() => Promise<void>>();
  const log = (event: DialEngineLog | PeopleLog) => {
    logs.push(JSON.stringify(event));
  };
  const dial = new DialEngine(
    {
      log,
      schedule: (callback) => {
        scheduled.add(callback);
        return () => {
          scheduled.delete(callback);
        };
      },
    },
    peopleConnector({
      feed: () => {
        call += 1;
        if (call === 1) return Promise.resolve({ ok: true, data: roster });
        return new Promise<ConnectorResult<PeopleFeed>>((resolve) => {
          release = resolve;
        });
      },
      open: async () => {},
      log,
    }),
  );
  await dial.appear(a, "Ada");
  const [refresh] = [...scheduled];
  scheduled.clear();
  const refreshing = refresh?.();
  await dial.turn(a.id, mustClicks(1));
  release({ ok: true, data: roster });
  await refreshing;
  expect(a.cards.map((card) => card.name)).toEqual(["Ada", "Bea"]);
  expect(a.saved).toEqual(["Bea"]);
  expect(logs).toEqual(['{"count":3}', '{"count":3}']);
  dial.disappear(a.id);
});

test("disappear during a successful read logs nothing", async () => {
  const h = harness();
  const a = h.copy("a");
  let release: (feed: ConnectorResult<PeopleFeed>) => void = () => {};
  let feedStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    feedStarted = resolve;
  });
  const logs: string[] = [];
  const log = (event: DialEngineLog | PeopleLog) => {
    logs.push(JSON.stringify(event));
  };
  const dial = new DialEngine(
    {
      log,
      schedule: () => () => {},
    },
    peopleConnector({
      feed: () => {
        feedStarted();
        return new Promise<ConnectorResult<PeopleFeed>>((resolve) => {
          release = resolve;
        });
      },
      open: async () => {},
      log,
    }),
  );
  const appearing = dial.appear(a);
  await started;
  dial.disappear(a.id);
  release({ ok: true, data: roster });
  await appearing;
  expect(a.cards).toEqual([]);
  expect(logs).toEqual([]);
});

test("disappear during a failed read logs nothing", async () => {
  const h = harness();
  const a = h.copy("a");
  let fail: (result: ConnectorResult<PeopleFeed>) => void = () => {};
  let feedStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    feedStarted = resolve;
  });
  const logs: string[] = [];
  const log = (event: DialEngineLog | PeopleLog) => {
    logs.push(JSON.stringify(event));
  };
  const dial = new DialEngine(
    {
      log,
      schedule: () => () => {},
    },
    peopleConnector({
      feed: () => {
        feedStarted();
        return new Promise<ConnectorResult<PeopleFeed>>((resolve) => {
          fail = resolve;
        });
      },
      open: async () => {},
      log,
    }),
  );
  const appearing = dial.appear(a);
  await started;
  dial.disappear(a.id);
  fail({ ok: false, kind: "feed" });
  await appearing;
  expect(a.cards).toEqual([]);
  expect(logs).toEqual([]);
});

test("layout failure after disappear still logs a display error", async () => {
  const h = harness();
  const a = h.copy("a");
  let failLayout: (error: Error) => void = () => {};
  const placed = {
    ...a,
    setFeedbackLayout: () =>
      new Promise<void>((_, reject) => {
        failLayout = reject;
      }),
  };
  const appearing = h.dial.appear(placed);
  h.dial.disappear("a");
  failLayout(new Error("layout failed"));
  await appearing;
  expect(a.cards).toEqual([]);
  expect(h.logs).toEqual(['{"errorKind":"display"}']);
});

test("render failure after disappear still logs a display error", async () => {
  const h = harness();
  const a = h.copy("a");
  let failRender: (error: Error) => void = () => {};
  let renderStarted: () => void = () => {};
  const started = new Promise<void>((resolve) => {
    renderStarted = resolve;
  });
  const placed = {
    ...a,
    setFeedback: () => {
      renderStarted();
      return new Promise<void>((_, reject) => {
        failRender = reject;
      });
    },
  };
  const appearing = h.dial.appear(placed);
  await started;
  h.dial.disappear("a");
  failRender(new Error("render failed"));
  await appearing;
  expect(h.logs).toEqual(['{"count":3}', '{"errorKind":"display"}']);
});
