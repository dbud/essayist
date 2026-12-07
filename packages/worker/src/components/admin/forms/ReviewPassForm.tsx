import type { Signal } from "@preact/signals";
import { useState } from "preact/hooks";

import { FormShell } from "#/components/admin/ui/forms/FormShell.tsx";
import { TextRow } from "#/components/admin/ui/forms/TextRow.tsx";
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
  const [name, setName] = useState(entity?.name ?? "");
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(e: Event) {
    e.preventDefault();
    if (!name.trim()) return setError("Name is required.");
    const base: ReviewPassInput = { name: name.trim() };
    const ok = entity
      ? await admin.updateReviewPass(entity.id, base)
      : await admin.createReviewPass(base);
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
      <TextRow label="name" value={name} onInput={setName} />
    </FormShell>
  );
}
