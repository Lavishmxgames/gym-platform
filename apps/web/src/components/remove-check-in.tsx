import { useTranslations } from "next-intl";
import { deleteCheckInAction } from "@/app/actions/check-in";
import { ConfirmRemove } from "@/components/confirm-remove";

/** Removing health data asks for a second tap. The first one only shows the question. */
export function RemoveCheckIn({ checkInId, dayLabel }: { checkInId: string; dayLabel: string }) {
  const t = useTranslations("CheckIn");
  return (
    <ConfirmRemove
      action={deleteCheckInAction}
      fields={{ checkInId }}
      triggerLabel={t("delete")}
      triggerName={t("deleteDay", { day: dayLabel })}
      question={t("confirmDelete", { day: dayLabel })}
      confirmLabel={t("confirmYes")}
      cancelLabel={t("confirmNo")}
      look="button"
    />
  );
}
