import type { NoteLink } from "../contract/brands.ts";
import type { Connector } from "../contract/connector.ts";
import type {
  DeckCopy,
  DeckInput,
  OpenOutcome,
} from "../contract/deck-core.ts";
import type { Intent, Signal, ViewSlot } from "../contract/recipes.ts";
import type { Lane, LaneMember } from "./lane.ts";
import type { MountedCopy, MountEnv } from "./mount.ts";
import { Screen } from "./screen-engine.ts";

export abstract class PlacedCopy<Shared, View> implements MountedCopy {
  protected readonly env: MountEnv;
  protected readonly copy: DeckCopy;
  protected readonly lane: Lane<Shared>;
  protected readonly screen: Screen;
  protected readonly member: LaneMember;
  readonly #viewSlot: ViewSlot<View>;
  #view: View;
  #savedForm: string;
  #disposed = false;

  constructor(
    env: MountEnv,
    connector: Connector<Shared>,
    viewSlot: ViewSlot<View>,
    copy: DeckCopy,
  ) {
    this.env = env;
    this.copy = copy;
    this.lane = env.laneFor(connector);
    this.screen = new Screen(
      env.ports.surface,
      copy.id,
      copy.control,
      env.ports.log,
      () => !this.#disposed,
    );
    this.member = { redraw: () => this.render() };
    this.#viewSlot = viewSlot;
    this.#view = viewSlot.parse(copy.saved);
    this.#savedForm = JSON.stringify(viewSlot.save(this.#view));
  }

  abstract start(): Promise<void>;
  abstract input(input: DeckInput): Promise<void>;
  protected abstract drawCurrent(view: View): Promise<void>;

  dispose(): void {
    this.#disposed = true;
    this.lane.leave(this.member);
  }

  protected currentView(): View {
    return this.#view;
  }

  protected render(): Promise<void> {
    return this.screen.serial(async () => {
      if (this.#disposed) return;
      await this.drawCurrent(this.#view);
      await this.#saveChangedView();
    });
  }

  protected async runIntent(intent: Intent<Shared, View>): Promise<void> {
    switch (intent.kind) {
      case "none":
        return;
      case "view":
        this.#view = intent.next;
        await this.render();
        return;
      case "open":
        await this.#open(intent.link);
        return;
      case "signal":
        await this.#signal(intent.signal);
        return;
      case "send":
        await this.lane.send({
          target: intent.target,
          control: this.copy.control,
          warn: () => this.#signal("warning"),
        });
        return;
      case "jump":
        this.#failed("jump");
        await this.#signal("warning");
        return;
      default:
        return intent satisfies never;
    }
  }

  async #saveChangedView(): Promise<void> {
    const saved = this.#viewSlot.save(this.#view);
    const form = JSON.stringify(saved);
    if (this.#disposed || form === this.#savedForm) return;
    const result = await this.env.ports.surface.saveView(this.copy.id, saved);
    if (result.ok) this.#savedForm = form;
    else this.#failed("save");
  }

  #failed(failed: "display" | "save" | "open" | "jump"): void {
    this.env.ports.log({
      kind: "surfaceFailed",
      control: this.copy.control,
      failed,
    });
  }

  async #open(link: NoteLink): Promise<void> {
    let outcome: OpenOutcome;
    try {
      outcome = await this.env.ports.open(link);
    } catch {
      outcome = { kind: "failed" };
    }
    if (this.#disposed || outcome.kind === "opened") return;
    this.#failed("open");
    await this.#signal("warning");
  }

  async #signal(signal: Signal): Promise<void> {
    if (this.#disposed) return;
    const result = await this.env.ports.surface.signal(this.copy.id, signal);
    if (!result.ok) this.#failed("display");
  }
}
