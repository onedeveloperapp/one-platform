"use client";

import { useTranslations } from "next-intl";
import { type ReactNode, useState } from "react";

import ConfirmActionDialog from "@/components/product/confirm-action-dialog";

/**
 * Closing an editor with what was typed and not saved asks first (the rule of the product: nothing typed is lost):
 * "Sair sem salvar?", what is lost, what stays, "Continuar escrevendo". Give it what the panel holds now (its fields,
 * or a draft ONE read from a document) and its own close; it compares with what the panel opened with, and its
 * `close` goes to the panel's X, its backdrop and its "Cancelar". A panel at work (`busy`) does not close.
 */
export function useUnsavedGuard(
  current: unknown,
  onClose: () => void,
  options: { busy?: boolean; active?: boolean } = {},
): { close: () => void; dialog: ReactNode; dirty: boolean } {
  const [initial] = useState(() => JSON.stringify(current));
  const [leaving, setLeaving] = useState(false);
  const dirty = (options.active ?? true) && JSON.stringify(current) !== initial;
  const close = () => {
    if (options.busy) return;
    if (dirty) setLeaving(true);
    else onClose();
  };
  const dialog = leaving ? (
    <UnsavedDialog
      onLeave={() => {
        setLeaving(false);
        onClose();
      }}
      onStay={() => setLeaving(false)}
    />
  ) : null;
  return { close, dialog, dirty };
}

/** The question itself, for an editor that keeps its own state of leaving. */
export default function UnsavedDialog({ onLeave, onStay }: { onLeave: () => void; onStay: () => void }) {
  const t = useTranslations("product");
  return (
    <ConfirmActionDialog
      title={t("unsaved-title")}
      consequences={[t("unsaved-does")]}
      staysTitle={t("confirm-stays-title")}
      stays={[t("unsaved-stays")]}
      requireReason={false}
      confirmLabel={t("unsaved-yes")}
      cancelLabel={t("unsaved-no")}
      busyLabel={t("unsaved-yes")}
      onConfirm={async () => {
        onLeave();
        return null;
      }}
      onClose={onStay}
    />
  );
}
