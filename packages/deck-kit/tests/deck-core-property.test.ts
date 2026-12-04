import { expect, test } from "bun:test";
import type { ActionId } from "../contract/brands.ts";
import {
  ada,
  copyOf,
  every,
  grace,
  press,
  rig,
  settle,
} from "./support/rig.ts";
import type { Rig, Roster } from "./support/rig.ts";
import { seeded } from "./support/random.ts";
import type { Random } from "./support/random.ts";

const names: ReadonlyArray<Roster> = [
  ada,
  grace,
  { name: "Bea" },
  { name: "Cy" },
];
const copies = [copyOf("key-1"), copyOf("key-2"), copyOf("key-3")];

type Model = {
  readonly mounted: Set<ActionId>;
  readonly lastImage: Map<ActionId, string | undefined>;
  readonly lastSaved: Map<ActionId, string | undefined>;
  readonly violations: Array<string>;
  checkedKeys: number;
  checkedSaves: number;
  stopped: boolean;
};

function scriptAnswer(rigged: Rig, random: Random): void {
  const roll = random.below(10);
  if (roll < 6) rigged.connector.answer({ ok: true, data: random.pick(names) });
  else if (roll < 9)
    rigged.connector.answer({
      ok: false,
      kind: "feed",
      trace: { kind: "noAnswer", why: "timeout" },
    });
  else rigged.connector.answer("rejects");
}

function audit(rigged: Rig, model: Model, step: string): void {
  for (const key of rigged.surface.keys.slice(model.checkedKeys)) {
    if (!model.mounted.has(key.copy))
      model.violations.push(`${step}: drew for ${key.copy} while not shown`);
    if (model.lastImage.get(key.copy) === key.card.image)
      model.violations.push(`${step}: drew an unchanged card for ${key.copy}`);
    model.lastImage.set(key.copy, key.card.image);
  }
  model.checkedKeys = rigged.surface.keys.length;
  for (const saved of rigged.surface.saves.slice(model.checkedSaves)) {
    const form = JSON.stringify(saved.saved);
    if (!model.mounted.has(saved.copy))
      model.violations.push(`${step}: saved for ${saved.copy} while not shown`);
    if (model.lastSaved.get(saved.copy) === form)
      model.violations.push(
        `${step}: saved an unchanged view for ${saved.copy}`,
      );
    model.lastSaved.set(saved.copy, form);
  }
  model.checkedSaves = rigged.surface.saves.length;
  if (rigged.surface.overlaps() > 0)
    model.violations.push(`${step}: two draws overlapped`);
  if (model.stopped && rigged.clock.pending() > 0)
    model.violations.push(`${step}: a timer is pending after stop`);
}

async function stepOf(
  rigged: Rig,
  model: Model,
  random: Random,
  step: string,
): Promise<void> {
  const copy = random.pick(copies);
  const roll = random.below(100);
  if (roll < 20) {
    model.mounted.add(copy.id);
    model.lastImage.set(copy.id, undefined);
    model.lastSaved.set(copy.id, undefined);
    scriptAnswer(rigged, random);
    await rigged.core.appear(copy);
  } else if (roll < 30) {
    model.mounted.delete(copy.id);
    rigged.core.disappear(copy.id);
  } else if (roll < 60) {
    await press(rigged, copy.id, random.below(900));
  } else if (roll < 95) {
    scriptAnswer(rigged, random);
    await rigged.clock.advance(every);
  } else if (roll < 97) {
    model.stopped = true;
    model.mounted.clear();
    rigged.core.stop();
  } else {
    await rigged.core.input(copy.id, { kind: "dialPress" });
  }
  await settle();
  audit(rigged, model, step);
}

test("random sequences of the five calls keep every Deck core invariant", async () => {
  let draws = 0;
  let opens = 0;
  for (let seed = 1; seed <= 120; seed += 1) {
    const random = seeded(seed);
    const rigged = rig();
    const model: Model = {
      mounted: new Set(),
      lastImage: new Map(),
      lastSaved: new Map(),
      violations: [],
      checkedKeys: 0,
      checkedSaves: 0,
      stopped: false,
    };
    for (let step = 0; step < 40; step += 1)
      await stepOf(
        rigged,
        model,
        random,
        `seed ${String(seed)} step ${String(step)}`,
      );

    expect(model.violations).toEqual([]);
    const written = JSON.stringify(rigged.logs);
    expect(written).not.toMatch(/Ada|Grace|Bea|Cy|obsidian/);
    draws += rigged.surface.keys.length;
    opens += rigged.opened.length;
  }

  expect(draws).toBeGreaterThan(500);
  expect(opens).toBeGreaterThan(50);
});
