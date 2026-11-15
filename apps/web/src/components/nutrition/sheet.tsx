"use client";

import { useTranslations } from "next-intl";
import { useEffect, useId, useRef, type ReactNode } from "react";
import { summaryLinkClass } from "@/components/ui/text-link";

/**
 * A sheet for a short form (add an entry, edit an entry, add water): the native `dialog` opened with `showModal`, so the browser traps the focus
 * inside, closes it with Escape and gives the focus back to the control that opened it. It is mounted only while it is open, so the closed page
 * holds no second form and no second filled button. A full height panel on the right from 640 px, the whole screen below. The title is the
 * accessible name. The only action outside the form is a plain Close link.
 */
export function Sheet({ title, onClose, children }: { title: string; onClose: () => void; children: ReactNode }) {
  const t = useTranslations("Nutrition.entry");
  const ref = useRef<HTMLDialogElement>(null);
  const titleId = useId();
  // Once something was typed or chosen, a tap on the dim background does not close the sheet and throw it away (Escape and Close still do)
  const dirty = useRef(false);

  // Opens as a modal when it mounts. The control that opened it gets the focus back when the sheet goes away (a dialog that is removed from the page
  // does not do it by itself). It is not closed in the cleanup: React runs the effect twice in development, and closing there would shut the sheet at once
  useEffect(() => {
    const dialog = ref.current;
    const opener = document.activeElement instanceof HTMLElement ? document.activeElement : null;
    if (dialog && !dialog.open) dialog.showModal();
    return () => opener?.focus();
  }, []);

  return (
    <dialog
      ref={ref}
      aria-labelledby={titleId}
      onClose={onClose}
      onClick={(event) => {
        // A tap on the dim background closes an untouched sheet, a tap inside does not
        if (event.target === ref.current && !dirty.current) onClose();
      }}
      className="m-0 ml-auto h-dvh max-h-dvh w-full max-w-none overflow-y-auto bg-stone p-0 text-ink backdrop:bg-ink/60 sm:max-w-lg">
      <div onInput={() => (dirty.current = true)} className="flex flex-col gap-5 p-4 sm:p-7">
        <div className="flex items-start justify-between gap-4">
          <h2 id={titleId} className="text-xl font-bold tracking-tight text-ink">
            {title}
          </h2>
          <button type="button" onClick={onClose} className={`${summaryLinkClass} shrink-0 justify-center`}>
            {t("close")}
          </button>
        </div>
        {children}
      </div>
    </dialog>
  );
}
