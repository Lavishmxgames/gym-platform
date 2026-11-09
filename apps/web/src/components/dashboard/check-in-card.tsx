import { useTranslations } from "next-intl";
import { Button } from "@/components/ui/button";
import { StatusPill } from "./status-pill";
import type { CheckInModel } from "./types";

/**
 * Whether today's check-in exists, and the weekly weight reminder. The reminder rule is `weightReminderDue` of
 * packages/shared, the same one the check-in page uses: the dashboard page calls it and passes the answer here.
 */
export function CheckInCard({ model }: { model: CheckInModel }) {
  const t = useTranslations("Dashboard.checkIn");
  const { done, weight } = model;
  return (
    <>
      <section aria-labelledby="checkin-title" className="flex flex-col gap-3 rounded-3xl bg-tint p-6 text-ink">
        <StatusPill state={done ? "done" : "pending"} tone="tint">
          {done ? t("done") : t("pending")}
        </StatusPill>
        <h2 id="checkin-title" className="text-2xl font-bold tracking-tight text-navy">
          {t("title")}
        </h2>
        <p className="text-base">{done ? t("doneText") : t("pendingText")}</p>
        <Button href="/app/check-in" className="self-start">
          {done ? t("doDone") : t("doPending")}
        </Button>
      </section>

      {weight ? (
      <section aria-labelledby="weight-title" className="flex flex-col gap-3 rounded-3xl border border-gray/25 bg-surface p-6 text-gray">
        <h2 id="weight-title" className="text-xl font-bold tracking-tight text-ink">
          {weight.due ? t("weightTitle") : t("weightOkTitle", { weight: weight.last?.text ?? "" })}
        </h2>
        <p className="text-base">
          {weight.due
            ? weight.last
              ? t("weightDue", { day: weight.last.day, days: weight.last.days })
              : t("weightNever")
            : t("weightOk", { day: weight.last?.day ?? "" })}
        </p>
        {weight.due ? (
          <Button href="/app/check-in" variant="secondary" className="self-start">
            {t("weightDo")}
          </Button>
        ) : null}
      </section>
      ) : null}
    </>
  );
}
