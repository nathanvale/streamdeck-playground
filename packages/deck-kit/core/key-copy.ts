import type { NoteLink } from "../contract/brands.ts";
import type { Connector } from "../contract/connector.ts";
import type {
  DeckCopy,
  DeckInput,
  OpenOutcome,
} from "../contract/deck-core.ts";
import type {
  Gesture,
  Intent,
  KeyRecipe,
  Signal,
} from "../contract/recipes.ts";
import { KeyEngine } from "./key-engine.ts";
import type { Lane, LaneMember } from "./lane.ts";
import type { MountedCopy, MountEnv } from "./mount.ts";
import { Screen } from "./screen-engine.ts";

export class KeyCopy<Shared, View> implements MountedCopy {
  readonly #env: MountEnv;
  readonly #copy: DeckCopy;
  readonly #recipe: KeyRecipe<Shared, View>;
  readonly #lane: Lane<Shared>;
  readonly #engine: KeyEngine;
  readonly #screen: Screen;
  readonly #member: LaneMember;
  #view: View;
  #savedForm: string;
  #disposed = false;

  constructor(
    env: MountEnv,
    connector: Connector<Shared>,
    recipe: KeyRecipe<Shared, View>,
    copy: DeckCopy,
  ) {
    this.#env = env;
    this.#copy = copy;
    this.#recipe = recipe;
    this.#lane = env.laneFor(connector);
    this.#engine = new KeyEngine(env.timing.holdAfter);
    this.#screen = new Screen(
      env.ports.surface,
      copy.id,
      copy.control,
      env.ports.log,
      () => !this.#disposed,
    );
    this.#member = { redraw: () => this.#render() };
    this.#view = recipe.view.parse(copy.saved);
    this.#savedForm = JSON.stringify(recipe.view.save(this.#view));
  }

  async start(): Promise<void> {
    const firstRead = this.#lane.join(this.#member);
    await Promise.all([this.#render(), firstRead]);
  }

  dispose(): void {
    this.#disposed = true;
    this.#lane.leave(this.#member);
  }

  async input(input: DeckInput): Promise<void> {
    if (this.#lane.reading.kind === "unread") return;
    if (input.kind === "keyDown") {
      this.#engine.down(this.#env.ports.now());
      return;
    }
    if (input.kind !== "keyUp") return;
    const release = this.#engine.up(this.#env.ports.now());
    if (release === undefined) return;
    await this.#run(this.#gesture(release));
  }

  #gesture(release: "press" | "hold"): Intent<Shared, View> {
    const reading = this.#lane.reading;
    if (reading.kind === "unread") return { kind: "none" };
    const gesture: Gesture<Shared, View> =
      release === "press" ? this.#recipe.press : this.#recipe.hold;
    return gesture(reading.state, this.#view);
  }

  #render(): Promise<void> {
    return this.#screen.serial(async () => {
      if (this.#disposed) return;
      await this.#screen.drawKey(
        this.#recipe.card(this.#lane.reading, this.#view),
      );
      await this.#saveChangedView();
    });
  }

  async #saveChangedView(): Promise<void> {
    const saved = this.#recipe.view.save(this.#view);
    const form = JSON.stringify(saved);
    if (this.#disposed || form === this.#savedForm) return;
    const result = await this.#env.ports.surface.saveView(this.#copy.id, saved);
    if (result.ok) this.#savedForm = form;
    else this.#failed("save");
  }

  #failed(failed: "display" | "save" | "open" | "jump"): void {
    this.#env.ports.log({
      kind: "surfaceFailed",
      control: this.#copy.control,
      failed,
    });
  }

  async #run(intent: Intent<Shared, View>): Promise<void> {
    switch (intent.kind) {
      case "none":
        return;
      case "view":
        this.#view = intent.next;
        await this.#render();
        return;
      case "open":
        await this.#open(intent.link);
        return;
      case "signal":
        await this.#signal(intent.signal);
        return;
      case "send":
        await this.#signal("warning");
        return;
      case "jump":
        this.#failed("jump");
        await this.#signal("warning");
        return;
      default:
        return intent satisfies never;
    }
  }

  async #open(link: NoteLink): Promise<void> {
    let outcome: OpenOutcome;
    try {
      outcome = await this.#env.ports.open(link);
    } catch {
      outcome = { kind: "failed" };
    }
    if (this.#disposed || outcome.kind === "opened") return;
    this.#failed("open");
    await this.#signal("warning");
  }

  async #signal(signal: Signal): Promise<void> {
    if (this.#disposed) return;
    const result = await this.#env.ports.surface.signal(this.#copy.id, signal);
    if (!result.ok) this.#failed("display");
  }
}
