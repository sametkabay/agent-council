import { useState } from "react";
import { Check, Copy } from "lucide-react";
import { translate, type Locale, type MessageKey } from "@/i18n";
import { Button } from "@/ui/Button";
import { useFlash } from "@/ui/useFlash";

/**
 * "Technical detail" of a failed session (ui-ux-v3 §4.6): closed by default, the redacted text in a
 * monospace box that scrolls, and a Copy button that copies exactly that text.
 */
export function TechnicalDetail({ locale, text }: { locale: Locale; text: string }) {
  const t = (key: MessageKey) => translate(locale, key);
  const [copied, flashCopied] = useFlash();
  const [failed, setFailed] = useState(false);
  if (!text) return null;

  const copy = async () => {
    try {
      await globalThis.navigator.clipboard.writeText(text);
      setFailed(false);
      flashCopied();
    } catch {
      setFailed(true);
    }
  };
  const done = copied && !failed;

  return (
    <details className="result-tech">
      <summary>{t("result_techTitle")}</summary>
      <pre className="result-tech__box" tabIndex={0} aria-label={t("result_techTitle")}>
        {text}
      </pre>
      <div className="result-tech__actions">
        <Button size="sm" icon={done ? <Check size={16} /> : <Copy size={16} />} onClick={copy}>
          {t("result_techCopy")}
        </Button>
        <span role="status" className="result-tech__note">
          {failed ? t("result_techCopyFailed") : done ? t("result_techCopied") : ""}
        </span>
      </div>
    </details>
  );
}
