import type { PeopleFeed } from "../src/people-feed.ts";
import { personCard } from "./person-card.ts";
import type { PersonCard } from "./person-card.ts";

export type DialLog =
  | { count: number }
  | { errorKind: "feed" | "open" | "display" };
export type DialPorts = {
  feed: () => Promise<PeopleFeed>;
  open: (link: string) => Promise<void>;
  log: (event: DialLog) => void;
  schedule: (callback: () => Promise<void>, milliseconds: number) => () => void;
};
export type DeckActionCopy = {
  id: string;
  setFeedbackLayout: (layout: string) => Promise<void>;
  setFeedback: (card: PersonCard) => Promise<void>;
  saveCurrentPerson: (name: string) => Promise<void>;
};
type DialCopy = {
  action: DeckActionCopy;
  feed: PeopleFeed;
  currentPerson: string | undefined;
  savedPerson: string | undefined;
  failures: number;
  card: string | undefined;
  cancel: (() => void) | undefined;
  rendering: Promise<void>;
};

export class PeopleDial {
  readonly #ports: DialPorts;
  readonly #copies = new Map<string, DialCopy>();

  constructor(ports: DialPorts) {
    this.#ports = ports;
  }

  async appear(action: DeckActionCopy, currentPerson?: string): Promise<void> {
    this.disappear(action.id);
    const copy: DialCopy = {
      action,
      feed: { people: [] },
      currentPerson,
      savedPerson: currentPerson,
      failures: 0,
      card: undefined,
      cancel: undefined,
      rendering: Promise.resolve(),
    };
    this.#copies.set(action.id, copy);
    try {
      await action.setFeedbackLayout("layouts/person-card.json");
    } catch {
      this.#ports.log({ errorKind: "display" });
    }
    await this.#refresh(copy);
  }

  disappear(id: string): void {
    this.#copies.get(id)?.cancel?.();
    this.#copies.delete(id);
  }

  async turn(id: string, clicks: number): Promise<void> {
    const copy = this.#copies.get(id);
    if (!copy || !Number.isSafeInteger(clicks) || copy.feed.people.length === 0)
      return;
    const position = Math.max(
      0,
      copy.feed.people.findIndex(
        (person) => person.firstName === copy.currentPerson,
      ),
    );
    const count = copy.feed.people.length;
    const next = (((position + (clicks % count)) % count) + count) % count;
    copy.currentPerson = copy.feed.people[next]?.firstName;
    await this.#render(copy);
  }

  async dialPress(id: string): Promise<void> {
    const copy = this.#copies.get(id);
    const person = copy?.feed.people.find(
      (entry) => entry.firstName === copy.currentPerson,
    );
    if (!person) return;
    try {
      await this.#ports.open(person.noteLink);
    } catch {
      this.#ports.log({ errorKind: "open" });
    }
  }

  async stripTap(id: string, longTouch: boolean): Promise<void> {
    if (!longTouch) await this.dialPress(id);
  }

  #active(copy: DialCopy): boolean {
    return this.#copies.get(copy.action.id) === copy;
  }

  async #refresh(copy: DialCopy): Promise<void> {
    if (!this.#active(copy)) return;
    try {
      const feed = await this.#ports.feed();
      if (!this.#active(copy)) return;
      copy.feed = feed;
      copy.failures = 0;
      if (
        !feed.people.some((person) => person.firstName === copy.currentPerson)
      ) {
        copy.currentPerson = feed.people[0]?.firstName;
      }
      this.#ports.log({ count: feed.people.length });
    } catch {
      if (!this.#active(copy)) return;
      copy.failures += 1;
      this.#ports.log({ errorKind: "feed" });
    }
    await this.#render(copy);
    if (this.#active(copy))
      copy.cancel = this.#ports.schedule(() => this.#refresh(copy), 60000);
  }

  #render(copy: DialCopy): Promise<void> {
    copy.rendering = copy.rendering
      .then(async () => {
        if (!this.#active(copy)) return;
        const card = personCard(
          copy.feed,
          copy.currentPerson,
          copy.failures >= 2,
        );
        const encoded = JSON.stringify(card);
        const currentPerson = copy.currentPerson;
        if (copy.card !== encoded) {
          await copy.action.setFeedback(card);
          if (!this.#active(copy)) return;
          copy.card = encoded;
        }
        if (currentPerson !== undefined && copy.savedPerson !== currentPerson) {
          await copy.action.saveCurrentPerson(currentPerson);
          copy.savedPerson = currentPerson;
        }
      })
      .catch(() => {
        this.#ports.log({ errorKind: "display" });
      });
    return copy.rendering;
  }
}
