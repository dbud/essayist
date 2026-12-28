import { asMessage } from "@essayist/core";
import { useSignal } from "@preact/signals";
import type { ComponentChildren } from "preact";
import { useLayoutEffect, useRef } from "preact/hooks";

import WaveBars from "#/components/ui/WaveBars.tsx";

interface NavigationDialogProps {
  open: boolean;
  title: ComponentChildren;
  submit: { label: string; busy: string; disabled?: boolean };
  /** The action; a thrown error is shown in the dialog, which stays open. */
  onSubmit: () => unknown;
  onClose: () => void;
  onDone?: () => void;
  children?: ComponentChildren;
}

/** A form that takes the place of the navigation menus while open. */
export default function NavigationDialog({
  open,
  title,
  submit,
  onSubmit,
  onClose,
  onDone,
  children,
}: NavigationDialogProps) {
  const error = useSignal<string | null>(null);
  const submitting = useSignal(false);
  const form = useRef<HTMLFormElement>(null);

  useLayoutEffect(() => {
    if (!open) return;
    const input = form.current?.querySelector("input");
    input?.focus({ preventScroll: true });
    input?.select();
  }, [open]);

  function close(): void {
    error.value = null;
    onClose();
  }

  async function handleSubmit(e: Event) {
    e.preventDefault();
    if (submitting.value || submit.disabled) return;
    submitting.value = true;
    error.value = null;
    try {
      await onSubmit();
      close();
      onDone?.();
    } catch (err) {
      error.value = asMessage(err);
    } finally {
      submitting.value = false;
    }
  }

  return (
    <form
      ref={form}
      class={`dropdown dropdown--origin-start ${open ? "is-open" : ""}`}
      autocomplete="off"
      onSubmit={handleSubmit}
      onKeyDown={(e) => {
        if (e.key === "Escape" && open) {
          e.stopPropagation();
          close();
        }
      }}
    >
      <div class="menu">
        <div class="form" data-stagger>
          <div>{title}</div>
          {children}
          {/* TODO -- rethink how errors surface: dialogs, forms and toasts all differ */}
          {error.value && (
            <div class="text-[0.8rem] text-red-400" role="alert">
              {error.value}
            </div>
          )}
          <div class="form-actions">
            <button type="button" class="menu-btn" onClick={close} disabled={submitting.value}>
              Cancel
            </button>
            <button type="submit" class="menu-btn" disabled={submitting.value || submit.disabled}>
              {submitting.value ? submit.busy : submit.label}
              <WaveBars fill amplitude={submitting.value ? 1 : 0} />
            </button>
          </div>
        </div>
      </div>
    </form>
  );
}
