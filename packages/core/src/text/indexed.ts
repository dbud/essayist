import { Words } from "./words.ts";

/** A text with its indexes, each built on first use. */
export class IndexedText {
  readonly text: string;
  #words: Words | undefined;

  constructor(text: string) {
    this.text = text;
  }

  get words(): Words {
    return (this.#words ??= new Words(this.text));
  }
}
