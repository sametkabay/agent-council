import { translate, type Locale } from "@/i18n";
import { PROVIDERS } from "@/providers-http";
import type { SetupIssue } from "./setup";

export function describeIssue(locale: Locale, issue: SetupIssue): string {
  switch (issue.code) {
    case "referee_unset":
      return translate(locale, "issueRefereeUnset");
    case "referee_provider":
      return translate(locale, "issueRefereeProvider");
    case "referee_model":
      return translate(locale, "issueRefereeModel");
    case "seat_provider":
      return translate(locale, "issueSeatProvider", { n: issue.seat + 1 });
    case "seat_model":
      return translate(locale, "issueSeatModel", { n: issue.seat + 1 });
    case "key_missing":
      return translate(locale, "issueKeyMissing", { provider: PROVIDERS[issue.provider].name });
  }
}
