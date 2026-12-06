import type { Connector } from "../contract/connector.ts";
import type { DeckCopy, DeckInput } from "../contract/deck-core.ts";
import type { Gesture, Intent, KeyRecipe } from "../contract/recipes.ts";
import { KeyEngine } from "./key-engine.ts";
import type { MountEnv } from "./mount.ts";
import { PlacedCopy } from "./placed-copy.ts";

export class KeyCopy<Shared, View> extends PlacedCopy<Shared, View> {
  readonly #recipe: KeyRecipe<Shared, View>;
  readonly #engine: KeyEngine;

  constructor(
    env: MountEnv,
    connector: Connector<Shared>,
    recipe: KeyRecipe<Shared, View>,
    copy: DeckCopy,
  ) {
    super(env, connector, recipe.view, copy);
    this.#recipe = recipe;
    this.#engine = new KeyEngine(env.timing.holdAfter);
  }

  async start(): Promise<void> {
    const firstRead = this.lane.join(this.member);
    await Promise.all([this.render(), firstRead]);
  }

  async input(input: DeckInput): Promise<void> {
    if (this.lane.reading.kind !== "read") return;
    if (input.kind === "keyDown") {
      this.#engine.down(this.env.ports.now());
      return;
    }
    if (input.kind !== "keyUp") return;
    const release = this.#engine.up(this.env.ports.now());
    if (release === undefined) return;
    await this.runIntent(this.#gesture(release));
  }

  protected drawCurrent(view: View): Promise<void> {
    return this.screen.drawKey(this.#recipe.card(this.lane.reading, view));
  }

  #gesture(release: "press" | "hold"): Intent<Shared, View> {
    const reading = this.lane.reading;
    if (reading.kind !== "read") return { kind: "none" };
    const gesture: Gesture<Shared, View> =
      release === "press" ? this.#recipe.press : this.#recipe.hold;
    return gesture(reading.state, this.currentView());
  }
}
