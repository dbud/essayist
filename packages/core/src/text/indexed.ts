import { Lines } from "./lines.ts";
import { Words } from "./words.ts";

/** A text with its indexes, each built on first use. */
export class IndexedText {
  readonly text: string;
  #lines: Lines | undefined;
  #words: Words | undefined;

  constructor(text: string) {
    this.text = text;
  }

  get lines(): Lines {
    return (this.#lines ??= new Lines(this.text));
  }

  get words(): Words {
    return (this.#words ??= new Words(this.text));
  }
}
