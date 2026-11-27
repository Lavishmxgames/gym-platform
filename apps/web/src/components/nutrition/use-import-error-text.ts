import { useTranslations } from "next-intl";

/** The errors the actions of the import return that are told with the shared sentences of the Nutrition namespace */
const SHARED = new Set(["consent_required", "unavailable", "feature_off", "nutrition_off", "save_failed"]);
/** The ones that have a sentence of their own in the import messages */
const OWN = new Set(["invalid_file", "rejected", "unresolved", "not_confirmed", "no_targets", "targets_hidden", "limit_menus", "limit_foods", "limit_targets", "limit_reached", "session_expired", "duplicate_draft"]);

/**
 * Turns an error code of an import action into its fixed sentence, in the language of the person. It never takes text from the action: a code that is not
 * known becomes the generic refusal, so nothing the server or the file said can reach the screen
 */
export function useImportErrorText(): (code: string) => string {
  const shared = useTranslations("Nutrition.errors");
  const own = useTranslations("Nutrition.import.errors");
  return (code) => {
    if (code === "invalid_input") return own("invalid_file");
    if (SHARED.has(code)) return shared(code as "unavailable");
    if (OWN.has(code)) return own(code as "rejected");
    return own("rejected");
  };
}
