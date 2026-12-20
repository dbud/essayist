import { defineExtension } from "@lexical/extension";
import { MarkNode } from "@lexical/mark";
import type { ReadonlySignal, Signal } from "@preact/signals";
import { type LexicalEditor, mergeRegister } from "lexical";

import type { MeasuredMarks } from "#/geometry/sidenoteLayout.ts";
import type { SpanFragmentBadge, MarkOrdinals, SpanFragmentRect } from "#/models/sidenotes.ts";
import type { Mark } from "#/models/spans.ts";

import { getMeasureContext } from "./domMeasure.ts";
import { collectBlocks, collectFragments, collectPoints } from "./markGeometry.ts";
import {
  createRafScheduler,
  registerFontLoadObserver,
  registerResizeObserver,
  registerSignalsObserver,
} from "./observers.ts";
import { setIfChanged } from "./setIfChanged.ts";
import { computeSpanFragmentBadges } from "./spanFragmentBadges.ts";
import { computeSpanFragmentRects } from "./spanFragmentRects.ts";
import { trackNodeKeys } from "./trackNodeKeys.ts";

interface SidenoteConfig {
  measuredMarks: Signal<MeasuredMarks>;
  markOrdinals: ReadonlySignal<MarkOrdinals>;
  spanFragmentBadges: Signal<SpanFragmentBadge[]>;
  spanFragmentRects: Signal<SpanFragmentRect[]>;
  marks: ReadonlySignal<readonly Mark[]>;
  fonts: ReadonlyArray<Signal<string>>;
}

const EMPTY_MEASURED_MARKS: MeasuredMarks = { blocks: [] };

export const SidenoteExtension = defineExtension({
  name: "sidenote",
  afterRegistration: (
    editor: LexicalEditor,
    {
      measuredMarks,
      markOrdinals,
      spanFragmentBadges,
      spanFragmentRects,
      marks,
      fonts,
    }: SidenoteConfig,
  ) => {
    const retract = () => {
      setIfChanged(measuredMarks, EMPTY_MEASURED_MARKS);
      setIfChanged(spanFragmentBadges, []);
      setIfChanged(spanFragmentRects, []);
    };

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
      setIfChanged(measuredMarks, { blocks });

      setIfChanged(
        spanFragmentBadges,
        computeSpanFragmentBadges(fragments, markOrdinals.value, ctx),
      );
      setIfChanged(spanFragmentRects, computeSpanFragmentRects(fragments, ctx));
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
