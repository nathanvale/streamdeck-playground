import type { Connector } from "../contract/connector.ts";
import type { DeckCopy, DeckInput } from "../contract/deck-core.ts";
import type { DialRecipe, Intent } from "../contract/recipes.ts";
import type { MountEnv } from "./mount.ts";
import { PlacedCopy } from "./placed-copy.ts";

export class DialCopy<Shared, View> extends PlacedCopy<Shared, View> {
  readonly #recipe: DialRecipe<Shared, View>;

  constructor(
    env: MountEnv,
    connector: Connector<Shared>,
    recipe: DialRecipe<Shared, View>,
    copy: DeckCopy,
  ) {
    super(env, connector, recipe.view, copy);
    this.#recipe = recipe;
  }

  async start(): Promise<void> {
    const firstRead = this.lane.join(this.member);
    const hinting = this.screen.serial(() =>
      this.screen.setHints(this.#recipe.hints),
    );
    await Promise.all([hinting, this.render(), firstRead]);
  }

  async input(input: DeckInput): Promise<void> {
    const reading = this.lane.reading;
    if (reading.kind !== "read") return;
    const intent = this.#intentFor(reading.state, input);
    if (intent !== undefined) await this.runIntent(intent);
  }

  protected drawCurrent(view: View): Promise<void> {
    return this.screen.drawStrip(this.#recipe.card(this.lane.reading, view));
  }

  #intentFor(
    state: Shared,
    input: DeckInput,
  ): Intent<Shared, View> | undefined {
    const view = this.currentView();
    switch (input.kind) {
      case "turn":
        return input.dial === "pushedIn"
          ? this.#recipe.pressedTurn(state, view, input.clicks)
          : this.#recipe.turn(state, view, input.clicks);
      case "dialPress":
        return this.#recipe.press(state, view);
      case "stripTap":
        return this.#recipe.tap(state, view, input.at);
      case "longTouch":
        return this.#recipe.longTouch(state, view, input.at);
      case "keyDown":
      case "keyUp":
        return undefined;
      default:
        return input satisfies never;
    }
  }
}
