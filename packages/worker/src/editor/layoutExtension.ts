import type { Span } from "@essayist/core";
import { defineExtension } from "@lexical/extension";
import { MarkNode } from "@lexical/mark";
import { batch, type ReadonlySignal, type Signal } from "@preact/signals";
import { type LexicalEditor, mergeRegister } from "lexical";

import type { Layout } from "#/models/layout.ts";

import { getMeasureContext } from "./domMeasure.ts";
import {
  collectBlocks,
  collectFragments,
  collectPoints,
  measureFragments,
} from "./layoutMeasure.ts";
import {
  createRafScheduler,
  registerFontLoadObserver,
  registerResizeObserver,
  registerSignalsObserver,
} from "./observers.ts";
import { setIfChanged } from "./setIfChanged.ts";
import { trackNodeKeys } from "./trackNodeKeys.ts";

interface SidenoteConfig {
  layout: Pick<Layout, "fragments" | "blocks" | "starts">;
  spans: ReadonlySignal<ReadonlyMap<string, Span>>;
  fonts: ReadonlyArray<Signal<string>>;
}

export const SidenoteExtension = defineExtension({
  name: "sidenote",
  afterRegistration: (editor: LexicalEditor, { layout, spans, fonts }: SidenoteConfig) => {
    const retract = () =>
      batch(() => {
        setIfChanged(layout.fragments, []);
        setIfChanged(layout.blocks, []);
        setIfChanged(layout.starts, new Map());
      });

    const measure = () => {
      const ctx = getMeasureContext(editor.getRootElement());
      // A pass that cannot measure retracts every measured publication.
      if (ctx === null) {
        retract();
        return;
      }

      const points = collectPoints(editor, ctx, spans.value);
      const fragments = collectFragments(editor, nodeKeys);
      const { blocks, starts } = collectBlocks(editor, fragments, points);
      const measured = measureFragments(fragments, ctx);
      batch(() => {
        setIfChanged(layout.fragments, measured);
        setIfChanged(layout.blocks, blocks);
        setIfChanged(layout.starts, starts);
      });
    };

    const [schedule, disposeRafScheduler] = createRafScheduler(measure);

    const [nodeKeys, disposeTrackNodeKeys] = trackNodeKeys(editor, MarkNode, schedule);

    return mergeRegister(
      registerResizeObserver(editor, schedule),
      disposeTrackNodeKeys,
      editor.registerUpdateListener(schedule),
      registerFontLoadObserver(schedule),
      registerSignalsObserver([spans, ...fonts], schedule),
      disposeRafScheduler,
      retract,
    );
  },
});
