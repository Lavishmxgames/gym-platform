import { useTranslations } from "next-intl";
import { BlockError } from "@/components/ui/block-error";
import { Card } from "@/components/ui/card";
import { Section } from "@/components/ui/section";
import { TextLink } from "@/components/ui/text-link";
import type { KeyDataModel } from "./types";

const label = "text-sm font-semibold uppercase tracking-[0.06em] text-gray";
const value = "font-display text-title font-bold tracking-tight tabular-nums text-ink [overflow-wrap:anywhere]";
// The empty states are a sentence, not a figure: smaller, so they do not read as data
const emptyValue = "font-display text-section font-semibold tracking-tight text-ink";
const context = "text-sm text-gray";
// Three cards up to 767 px. From 768 px the list is one card and each tile loses its own box: only a hairline on its left stays, none on the first (ADR 0014 addendum of 2026-12-27)
const tileClass = "md:rounded-none md:border-y-0 md:border-r-0 md:bg-transparent md:first:border-l-0";

/**
 * Three facts: the latest weight, the last finished workout and the check-ins of the last seven days. Each is a label, a
 * value and a date or a line of context, all as text. The weight is only a value and its date: no change since the last one,
 * no arrow, no goal, no chart, no colour of good or bad (ADR 0014 and 0017). A person who hides their weight gets two tiles and
 * nothing that mentions it. From 768 px the tiles share one card with hairlines between them. The page reads and words the data, this component only draws it. Each tile fails on its own.
 */
export function KeyData({ model }: { model: KeyDataModel }) {
  const t = useTranslations("Dashboard");
  const { weight, workout, checkIns } = model;
  return (
    <Section id="key" title={t("keyData.title")} subtitle={weight === null ? t("keyData.subtitleHidden") : t("keyData.subtitle")}>
      <ul className={`grid gap-3 md:gap-0 md:overflow-hidden md:rounded-3xl md:border md:border-gray/25 md:bg-surface ${weight === null ? "sm:grid-cols-2" : "sm:grid-cols-3"}`}>
        {weight === null ? null : (
          <Card level="secondary" as="li" className={tileClass}>
            <dl className="flex flex-col gap-3.5">
              <dt className={label}>{t("keyData.weight.label")}</dt>
              <WeightTile weight={weight} />
            </dl>
          </Card>
        )}
        <Card level="secondary" as="li" className={tileClass}>
          <dl className="flex flex-col gap-3.5">
            <dt className={label}>{t("keyData.workout.label")}</dt>
            <WorkoutTile workout={workout} />
          </dl>
        </Card>
        <Card level="secondary" as="li" className={tileClass}>
          <dl className="flex flex-col gap-3.5">
            <dt className={label}>{t("keyData.checkIns.label")}</dt>
            <CheckInsTile checkIns={checkIns} />
          </dl>
        </Card>
      </ul>
    </Section>
  );
}

function TileError() {
  const t = useTranslations("Dashboard");
  return (
    <dd>
      <BlockError message={t("error")} retry={t("retry")} href="/app" />
    </dd>
  );
}

function WeightTile({ weight }: { weight: NonNullable<KeyDataModel["weight"]> }) {
  const t = useTranslations("Dashboard.keyData.weight");
  if (!weight.ok) return <TileError />;
  const data = weight.value;
  if (data === null) {
    return (
      <>
        <dd className={emptyValue}>{t("emptyTitle")}</dd>
        <dd className={context}>{t("emptyText")}</dd>
        <dd>
          <TextLink href="/app/check-in">{t("add")}</TextLink>
        </dd>
      </>
    );
  }
  return (
    <>
      <dd className={value}>{data.value}</dd>
      <dd className={context}>{data.ago === null ? t("dateOnly", { day: data.day }) : t("date", { day: data.day, days: data.ago })}</dd>
      <dd>
        <TextLink href="/app/progress">{t("seeProgress")}</TextLink>
      </dd>
    </>
  );
}

function WorkoutTile({ workout }: { workout: KeyDataModel["workout"] }) {
  const t = useTranslations("Dashboard.keyData.workout");
  if (!workout.ok) return <TileError />;
  const data = workout.value;
  if (data === null) {
    return (
      <>
        <dd className={emptyValue}>{t("emptyTitle")}</dd>
        <dd className={context}>{t("emptyText")}</dd>
        <dd>
          <TextLink href="/app/programs">{t("emptyLink")}</TextLink>
        </dd>
      </>
    );
  }
  return (
    <>
      <dd className={value}>{data.title ?? t("untitled")}</dd>
      <dd className={context}>{data.ago === null ? t("dateOnly", { day: data.day }) : t("date", { day: data.day, days: data.ago })}</dd>
      <dd>
        <TextLink href={`/app/log/${data.id}`}>{t("open")}</TextLink>
      </dd>
      <dd>
        <TextLink href="/app/programs/history">{t("seeHistory")}</TextLink>
      </dd>
    </>
  );
}

function CheckInsTile({ checkIns }: { checkIns: KeyDataModel["checkIns"] }) {
  const t = useTranslations("Dashboard.keyData.checkIns");
  if (!checkIns.ok) return <TileError />;
  const { count, total } = checkIns.value;
  return (
    <>
      <dd className={value}>{t("value", { count, total })}</dd>
      <dd className={context}>{count === 0 ? t("none") : t("context")}</dd>
      {count === 0 ? (
        <dd>
          <TextLink href="/app/check-in">{t("start")}</TextLink>
        </dd>
      ) : null}
    </>
  );
}
