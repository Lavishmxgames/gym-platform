import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { StatusChip } from "@/components/ui/status-chip";
import { TextLink } from "@/components/ui/text-link";
import type { Loaded, TodoModel } from "./types";

// The title and the chip are always stacked, never wrapped: a wrap decided by the width of the font moves the card when the font loads
// Rows of the card: a hairline between them, none at the ends because the card has its own border
const rowClass = "flex min-h-18 items-center gap-4 py-3 first:pt-0 last:pb-0";

/**
 * "Still to do": the check-in of today, pending or done, and the weekly weight reminder only when it is due and the person
 * has not chosen to hide their weight (ADR 0017). A card of the secondary level with hairlines between its rows, so it lines up with the week next to it. The reminder rule is `weightReminderDue`
 * of packages/shared, the same one the check-in page uses: the page calls it and passes the answer here.
 */
export function TodoList({ model }: { model: Loaded<TodoModel> }) {
  const t = useTranslations("Dashboard");
  return (
    <Section id="todo" title={t("todo.title")}>
      {model.ok ? <Rows model={model.value} /> : <Card level="secondary"><BlockError message={t("error")} retry={t("retry")} href="/app" /></Card>}
    </Section>
  );
}

function Rows({ model }: { model: TodoModel }) {
  const t = useTranslations("Dashboard.todo");
  const td = useTranslations("Dashboard");
  const { checkIn, weight } = model;
  const failed = (
    <li className={rowClass}>
      <BlockError message={td("error")} retry={td("retry")} href="/app" />
    </li>
  );
  return (
    <Card level="secondary">
      <ul className="flex flex-col divide-y divide-gray/25">
        {checkIn.ok ? (
          <li className={rowClass}>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-col items-start gap-1">
                <span className="text-row font-semibold text-ink">{t("checkIn")}</span>
                <StatusChip state={checkIn.value ? "done" : "pending"}>{checkIn.value ? t("checkInDone") : t("checkInPending")}</StatusChip>
              </span>
              <span className="text-sm text-gray">{checkIn.value ? t("checkInDoneText") : t("checkInPendingText")}</span>
            </span>
            <TextLink href="/app/check-in">{checkIn.value ? t("doDone") : t("doPending")}</TextLink>
          </li>
        ) : (
          failed
        )}
        {weight && !weight.ok ? failed : null}
        {weight && weight.ok && weight.value.due ? (
          <li className={rowClass}>
            <span className="flex min-w-0 flex-1 flex-col gap-1">
              <span className="flex flex-col items-start gap-1">
                <span className="text-row font-semibold text-ink">{t("weight")}</span>
                <StatusChip state="pending">{t("weightPending")}</StatusChip>
              </span>
              <span className="text-sm text-gray">{weight.value.last ? t("weightDue", { day: weight.value.last.day, days: weight.value.last.days }) : t("weightNever")}</span>
            </span>
            <TextLink href="/app/check-in">{t("weightDo")}</TextLink>
          </li>
        ) : null}
      </ul>
    </Card>
  );
}
