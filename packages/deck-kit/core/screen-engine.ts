import type { ActionId, ControlId } from "../contract/brands.ts";
import type { DeckCorePorts } from "../contract/deck-core.ts";
import type { KeyCard } from "../contract/recipes.ts";
import type { Surface } from "../contract/surface.ts";

export class Screen {
  readonly #surface: Surface;
  readonly #copy: ActionId;
  readonly #control: ControlId;
  readonly #log: DeckCorePorts["log"];
  readonly #active: () => boolean;
  #tail: Promise<unknown> = Promise.resolve();
  #lastImage: string | undefined;

  constructor(
    surface: Surface,
    copy: ActionId,
    control: ControlId,
    log: DeckCorePorts["log"],
    active: () => boolean,
  ) {
    this.#surface = surface;
    this.#copy = copy;
    this.#control = control;
    this.#log = log;
    this.#active = active;
  }

  serial<Result>(task: () => Promise<Result>): Promise<Result> {
    const run = this.#tail.then(task);
    this.#tail = run.then(
      () => undefined,
      () => undefined,
    );
    return run;
  }

  async drawKey(card: KeyCard): Promise<void> {
    if (!this.#active() || card.image === this.#lastImage) return;
    const result = await this.#surface.drawKey(this.#copy, card);
    if (!this.#active()) return;
    if (result.ok) this.#lastImage = card.image;
    else
      this.#log({
        kind: "surfaceFailed",
        control: this.#control,
        failed: "display",
      });
  }
}
