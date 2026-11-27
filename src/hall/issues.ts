import { translate, type Locale } from "@/i18n";
import { providerName } from "@/settings/providerName";
import type { SetupIssue } from "./setup";

/** One sentence per reason the composer cannot start, in the user's language. */
export function describeIssue(locale: Locale, issue: SetupIssue): string {
  const t = (key: Parameters<typeof translate>[1], vars?: Record<string, string | number>) => translate(locale, key, vars);
  switch (issue.code) {
    case "question_empty":
      return t("cmpIssueQuestion");
    case "seat_empty":
      return t("cmpIssueSeat", { n: issue.seat + 1 });
    case "seat_model_missing":
      return t("cmpIssueSeatGone", { n: issue.seat + 1 });
    case "referee_unset":
      return t("cmpIssueReferee");
    case "referee_model_missing":
      return t("cmpIssueRefereeGone");
    case "key_missing":
      return t("cmpIssueKey", { provider: providerName(issue.provider, (key) => t(key)) });
  }
}
