import { useTranslations } from "next-intl";
import { discardWorkoutAction } from "@/app/actions/workouts";
import { Button } from "@/components/ui/button";
import { TrashIcon } from "@/components/ui/icons";

/**
 * Discards an open workout log from the card that shows it. Never a filled button (one filled button per screen,
 * ADR 0014): outlined, with an icon and the word. A POST form, never a link, and no client JavaScript.
 * With no sets logged one tap discards. With sets, a native `details` opens the confirmation in the same card: the
 * summary is the trigger and, once open, the Cancel (it closes the details), and the form with `confirm=yes` is the
 * Yes. The server counts the sets itself and refuses a log with sets that comes without `confirm`.
 * `tone` is the surface it sits on: "dark" is the navy card, "light" the stone, surface and tint ones.
 */
export function DiscardWorkout({ logId, sets, tone }: { logId: string; sets: number; tone: "light" | "dark" }) {
  const t = useTranslations("DiscardWorkout");
  const dark = tone === "dark";

  if (sets <= 0) {
    return (
      <form action={discardWorkoutAction}>
        <input type="hidden" name="workoutLogId" value={logId} />
        <Button type="submit" variant={dark ? "outline" : "secondary"}>
          <TrashIcon className="mr-2.5" />
          {t("discard")}
        </Button>
      </form>
    );
  }

  return (
    <details className="group">
      <summary
        className={`inline-flex min-h-11 cursor-pointer list-none items-center justify-center rounded-full border-2 px-6 text-center font-semibold [&::-webkit-details-marker]:hidden ${
          dark ? "border-surface text-surface hover:bg-surface hover:text-navy" : "border-royal text-royal hover:bg-royal hover:text-surface"
        }`}>
        <TrashIcon className="mr-2.5 group-open:hidden" />
        <span className="group-open:hidden">{t("discard")}</span>
        <span className="hidden group-open:inline">{t("cancel")}</span>
      </summary>
      <div className="mt-3 flex flex-col items-start gap-3">
        <p className={`max-w-prose text-base ${dark ? "text-surface" : "text-ink"}`}>{t("question", { count: sets })}</p>
        <form action={discardWorkoutAction}>
          <input type="hidden" name="workoutLogId" value={logId} />
          <input type="hidden" name="confirm" value="yes" />
          <Button type="submit" variant={dark ? "outline" : "danger"}>
            {t("confirm")}
          </Button>
        </form>
      </div>
    </details>
  );
}
