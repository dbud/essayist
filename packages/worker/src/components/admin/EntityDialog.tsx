import type { Signal } from "@preact/signals";
import type { ComponentChildren } from "preact";

import Dialog from "#/components/ui/Dialog.tsx";

import { CategoryForm } from "./forms/CategoryForm.tsx";
import { ModelPoolForm } from "./forms/ModelPoolForm.tsx";
import { PromptForm } from "./forms/PromptForm.tsx";
import { ReviewPassForm } from "./forms/ReviewPassForm.tsx";
import { ReviewUnitForm } from "./forms/ReviewUnitForm.tsx";
import MarkSwatches from "./MarkSwatches.tsx";
import type { DialogRequest } from "./types.ts";

export default function EntityDialog({
  open,
  request,
  stamp,
}: {
  open: Signal<boolean>;
  request: DialogRequest | null;
  stamp: number;
}) {
  if (!request) return null;
  let form: ComponentChildren;
  let aside: ComponentChildren;
  switch (request.kind) {
    case "pool":
      form = <ModelPoolForm entity={request.entity} open={open} />;
      break;
    case "prompt":
      form = <PromptForm entity={request.entity} open={open} />;
      break;
    case "category":
      form = <CategoryForm entity={request.entity} open={open} />;
      aside = <MarkSwatches />;
      break;
    case "pass":
      form = <ReviewPassForm entity={request.entity} open={open} />;
      break;
    case "unit":
      form = <ReviewUnitForm pass={request.pass} unitId={request.unitId} open={open} />;
      break;
  }
  return (
    <Dialog open={open} aside={aside}>
      <div key={stamp}>{form}</div>
    </Dialog>
  );
}
