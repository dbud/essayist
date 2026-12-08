import type { Signal } from "@preact/signals";
import { useState } from "preact/hooks";

import { FormShell } from "#/components/admin/ui/forms/FormShell.tsx";
import { TextareaRow } from "#/components/admin/ui/forms/TextareaRow.tsx";
import type { ReviewPassData } from "#/models/admin.data.ts";
import { type ReviewPassInput } from "#/models/admin.ts";
import { useAdminModels } from "#/pages/admin/models.ts";

export function ReviewPassForm({
  entity,
  open,
}: {
  entity?: ReviewPassData;
  open: Signal<boolean>;
}) {
  const { admin } = useAdminModels();
  const [document, setDocument] = useState(entity?.document ?? "");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: Event) {
    e.preventDefault();
    if (!document.trim()) return setError("The pass is empty.");
    const input: ReviewPassInput = { document };
    const ok = entity
      ? await admin.updateReviewPass(entity.id, input)
      : await admin.createReviewPass(input);
    if (ok) open.value = false;
  }

  return (
    <FormShell
      title={entity ? "Edit review pass" : "New review pass"}
      submitLabel={entity ? "Save" : "Create"}
      submitting={admin.mutating.value}
      onCancel={() => (open.value = false)}
      error={error}
      onSubmit={handleSubmit}
    >
      <TextareaRow label="pass" value={document} onInput={setDocument} rows={20} />
    </FormShell>
  );
}
