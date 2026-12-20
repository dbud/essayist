import { defineExtension } from "@lexical/extension";
import { MarkNode } from "@lexical/mark";
import { batch, type ReadonlySignal, type Signal } from "@preact/signals";
import { type LexicalEditor, mergeRegister } from "lexical";

import type { MeasuredMarks } from "#/geometry/sidenoteLayout.ts";
import type { MeasuredFragment } from "#/models/layout.ts";
import type { Mark } from "#/models/spans.ts";

import { getMeasureContext } from "./domMeasure.ts";
import {
  collectBlocks,
  collectFragments,
  collectPoints,
  measureFragments,
} from "./markGeometry.ts";
import {
  createRafScheduler,
  registerFontLoadObserver,
  registerResizeObserver,
  registerSignalsObserver,
} from "./observers.ts";
import { setIfChanged } from "./setIfChanged.ts";
import { trackNodeKeys } from "./trackNodeKeys.ts";

interface SidenoteConfig {
  measuredMarks: Signal<MeasuredMarks>;
  measuredFragments: Signal<readonly MeasuredFragment[]>;
  marks: ReadonlySignal<readonly Mark[]>;
  fonts: ReadonlyArray<Signal<string>>;
}

const EMPTY_MEASURED_MARKS: MeasuredMarks = { blocks: [] };

export const SidenoteExtension = defineExtension({
  name: "sidenote",
  afterRegistration: (
    editor: LexicalEditor,
    { measuredMarks, measuredFragments, marks, fonts }: SidenoteConfig,
  ) => {
    const retract = () =>
      batch(() => {
        setIfChanged(measuredMarks, EMPTY_MEASURED_MARKS);
        setIfChanged(measuredFragments, []);
      });

    const measure = () => {
      const ctx = getMeasureContext(editor.getRootElement());
      // A pass that cannot measure retracts every measured publication.
      if (ctx === null) {
        retract();
        return;
      }

      const points = collectPoints(
        editor,
        ctx,
        marks.value.filter((m) => m.length === 0),
      );
      const fragments = collectFragments(editor, nodeKeys);
      const blocks = collectBlocks(editor, fragments, points, marks.value);
      const measured = measureFragments(fragments, ctx);
      batch(() => {
        setIfChanged(measuredMarks, { blocks });
        setIfChanged(measuredFragments, measured);
      });
    };

    const [schedule, disposeRafScheduler] = createRafScheduler(measure);

    const [nodeKeys, disposeTrackNodeKeys] = trackNodeKeys(editor, MarkNode, schedule);

    return mergeRegister(
      registerResizeObserver(editor, schedule),
      disposeTrackNodeKeys,
      editor.registerUpdateListener(schedule),
      registerFontLoadObserver(schedule),
      registerSignalsObserver([marks, ...fonts], schedule),
      disposeRafScheduler,
      retract,
    );
  },
});
