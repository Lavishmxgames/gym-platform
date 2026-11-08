import { useTranslations } from "next-intl";
import { AccessLayout } from "@/components/access-layout";
import { Button } from "@/components/ui/button";

/** Where the person lands after erasing their account. Public: it shows no data and asks nothing from the session. */
export default function AccountDeletedPage() {
  const t = useTranslations("AccountDeleted");

  return (
    <AccessLayout screen="deleted" title={t("title")}>
      <p role="status" className="text-base">
        {t("body")}
      </p>
      <Button href="/" variant="secondary" className="self-start">
        {t("home")}
      </Button>
    </AccessLayout>
  );
}
