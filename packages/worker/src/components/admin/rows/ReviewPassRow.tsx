import { CircleCheck, Pencil, Trash2 } from "lucide-preact";

import { ActionBtn, EntityCard } from "#/components/admin/ui/EntityCard.tsx";
import type { ReviewPassData } from "#/models/admin.data.ts";

export function ReviewPassRow({
  pass,
  active,
  busy,
  showActivate,
  onActivate,
  onEdit,
  onDelete,
}: {
  pass: ReviewPassData;
  active: boolean;
  busy: boolean;
  showActivate: boolean;
  onActivate: () => void;
  onEdit: () => void;
  onDelete: () => void;
}) {
  return (
    <EntityCard
      title={
        <>
          <span>{pass.name}</span>
          {active && <span class="badge badge--success self-start">active</span>}
        </>
      }
      id={pass.id}
      actions={
        <>
          {showActivate && (
            <ActionBtn
              label="Set active review pass"
              icon={CircleCheck}
              disabled={busy}
              onClick={onActivate}
            />
          )}
          <ActionBtn label="Edit review pass" icon={Pencil} disabled={busy} onClick={onEdit} />
          <ActionBtn label="Delete review pass" icon={Trash2} disabled={busy} onClick={onDelete} />
        </>
      }
    />
  );
}
