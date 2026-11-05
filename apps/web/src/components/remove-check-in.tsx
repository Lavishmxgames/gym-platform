"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { deleteCheckInAction } from "@/app/actions/check-in";

/** Removing health data asks for a second tap. The first one only shows the question. */
export function RemoveCheckIn({ checkInId, dayLabel }: { checkInId: string; dayLabel: string }) {
  const t = useTranslations("CheckIn");
  const [asking, setAsking] = useState(false);
  const touch = "min-h-11 min-w-11 rounded border px-3 text-sm";

  if (!asking) {
    return (
      <button type="button" onClick={() => setAsking(true)} className={`${touch} border-neutral-500`} aria-label={t("deleteDay", { day: dayLabel })}>
        {t("delete")}
      </button>
    );
  }
  return (
    <form action={deleteCheckInAction} className="flex flex-wrap items-center gap-2" role="group" aria-label={t("confirmDelete", { day: dayLabel })}>
      <input type="hidden" name="checkInId" value={checkInId} />
      <span className="text-sm">{t("confirmDelete", { day: dayLabel })}</span>
      <button type="submit" className={`${touch} border-red-700 text-red-800`}>
        {t("confirmYes")}
      </button>
      <button type="button" onClick={() => setAsking(false)} className={`${touch} border-neutral-500`} autoFocus>
        {t("confirmNo")}
      </button>
    </form>
  );
}
