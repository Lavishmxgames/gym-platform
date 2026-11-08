"use client";

import { useTranslations } from "next-intl";
import { useState } from "react";
import { deleteCheckInAction } from "@/app/actions/check-in";
import { Button } from "@/components/ui/button";

/** Removing health data asks for a second tap. The first one only shows the question. */
export function RemoveCheckIn({ checkInId, dayLabel }: { checkInId: string; dayLabel: string }) {
  const t = useTranslations("CheckIn");
  const [asking, setAsking] = useState(false);

  if (!asking) {
    return (
      <Button variant="secondary" onClick={() => setAsking(true)} aria-label={t("deleteDay", { day: dayLabel })}>
        {t("delete")}
      </Button>
    );
  }
  return (
    <form action={deleteCheckInAction} className="flex flex-wrap items-center gap-3" role="group" aria-label={t("confirmDelete", { day: dayLabel })}>
      <input type="hidden" name="checkInId" value={checkInId} />
      <span className="text-base">{t("confirmDelete", { day: dayLabel })}</span>
      <Button type="submit" variant="danger">
        {t("confirmYes")}
      </Button>
      <Button variant="secondary" onClick={() => setAsking(false)} autoFocus>
        {t("confirmNo")}
      </Button>
    </form>
  );
}
