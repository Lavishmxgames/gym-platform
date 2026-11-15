import type { NutritionPreferences } from "@gym/shared";
import { useTranslations } from "next-intl";
import { AccountCard } from "@/components/ui/account-card";
import { Button } from "@/components/ui/button";
import { NutritionPreferencesForm } from "./preferences-form";

/**
 * The nutrition block of My account (s1b off, s3 on): the only door to nutrition while it is off (owner decision 1). Fails closed: a state that
 * could not be read draws no switch, because a switch drawn on a guess could turn something on or off the person did not mean. It is the
 * anchor `#nutrition` that the foot of every nutrition screen links to.
 */
export function NutritionAccountBlock({ prefs }: { prefs: NutritionPreferences }) {
  const t = useTranslations("Nutrition.account");
  return (
    <AccountCard id="nutrition" title={t("title")}>
      {prefs.status === "on" ? (
        <NutritionPreferencesForm hideCalories={prefs.hideCalories} hideMacros={prefs.hideMacros} />
      ) : prefs.status === "off" ? (
        <div className="flex flex-col gap-5">
          <p className="text-base text-ink">{t("offBody")}</p>
          <Button href="/app/nutrition" variant="secondary" className="sm:self-start">
            {t("seeHow")}
          </Button>
        </div>
      ) : (
        <div className="flex flex-col gap-5">
          <p role="status" className="text-base text-ink">
            {t("unreadable")}
          </p>
        </div>
      )}
    </AccountCard>
  );
}
