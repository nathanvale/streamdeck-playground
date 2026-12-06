import type { ActionId, ControlId, LayoutPath } from "../contract/brands.ts";
import type { DeckCorePorts } from "../contract/deck-core.ts";
import type { DialHints, KeyCard, StripCard } from "../contract/recipes.ts";
import type { Surface } from "../contract/surface.ts";

function stripForm(card: StripCard): string {
  const entries = [...card.values.entries()].sort(([a], [b]) =>
    a < b ? -1 : a > b ? 1 : 0,
  );
  return JSON.stringify([card.layout, entries]);
}

export class Screen {
  readonly #surface: Surface;
  readonly #copy: ActionId;
  readonly #control: ControlId;
  readonly #log: DeckCorePorts["log"];
  readonly #active: () => boolean;
  #tail: Promise<unknown> = Promise.resolve();
  #lastImage: string | undefined;
  #lastLayout: LayoutPath | undefined;
  #lastStrip: string | undefined;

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
    else this.#displayFailed();
  }

  async setHints(hints: DialHints): Promise<void> {
    if (!this.#active()) return;
    const result = await this.#surface.setHints(this.#copy, hints);
    if (!this.#active()) return;
    if (!result.ok) this.#displayFailed();
  }

  async drawStrip(card: StripCard): Promise<void> {
    if (!this.#active()) return;
    if (card.layout !== this.#lastLayout) {
      const layoutResult = await this.#surface.setStripLayout(
        this.#copy,
        card.layout,
      );
      if (!this.#active()) return;
      if (layoutResult.ok) this.#lastLayout = card.layout;
      else this.#displayFailed();
    }
    const form = stripForm(card);
    if (form === this.#lastStrip) return;
    const result = await this.#surface.drawStrip(this.#copy, card);
    if (!this.#active()) return;
    if (result.ok) this.#lastStrip = form;
    else this.#displayFailed();
  }

  #displayFailed(): void {
    this.#log({
      kind: "surfaceFailed",
      control: this.#control,
      failed: "display",
    });
  }
}
