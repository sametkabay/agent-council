import { useState } from "react";
import type { ProviderId } from "@/core/config";
import type { MessageKey } from "@/i18n";
import { ProviderBadge } from "@/settings/ProviderGrid";
import { providerName } from "@/settings/providerName";
import type { KeyVault } from "@/vault/keyVault";
import { Banner } from "@/ui/Banner.tsx";
import { Button } from "@/ui/Button.tsx";
import { Checkbox } from "@/ui/Checkbox.tsx";
import { Dialog } from "@/ui/Dialog.tsx";
import { PasswordField } from "@/ui/Field.tsx";
import type { ModelEntry } from "./types.ts";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

function Body({
  t,
  provider,
  keyRef,
  models,
  vault,
  submitLabel,
  onSaved,
}: {
  t: T;
  provider: ProviderId;
  keyRef: string;
  models: readonly Pick<ModelEntry, "label">[];
  vault: KeyVault;
  submitLabel: string;
  onSaved: () => void;
}) {
  const [key, setKey] = useState("");
  const [remember, setRemember] = useState(vault.isRemembered(keyRef));
  const [empty, setEmpty] = useState(false);

  return (
    <form
      className="key-prompt"
      noValidate
      onSubmit={(event) => {
        event.preventDefault();
        if (key.trim() === "") {
          setEmpty(true);
          return;
        }
        vault.set(keyRef, key, remember);
        onSaved();
      }}
    >
      <div className="key-prompt__who">
        <ProviderBadge provider={provider} size="lg" />
        <div>
          <p className="key-prompt__provider">{providerName(provider, t)}</p>
          <p className="note">{t("keyPromptUsedBy", { models: models.map((model) => model.label).join(", ") })}</p>
        </div>
      </div>
      <PasswordField
        data-autofocus
        label={t("mdlApiKey")}
        showLabel={t("mdlKeyShow")}
        hideLabel={t("mdlKeyHide")}
        value={key}
        mono
        hint={t("mdlKeyNote")}
        onChange={(event) => {
          setKey(event.target.value);
          setEmpty(false);
        }}
        {...(empty ? { error: t("fi_key_required") } : {})}
      />
      <Checkbox label={t("keyRemember")} checked={remember} onChange={(event) => setRemember(event.target.checked)} />
      {remember ? <Banner tone="warning">{t("keyRememberWarning")}</Banner> : <Banner tone="info">{t("keySessionOnlyHint")}</Banner>}
      <div className="key-prompt__actions">
        <Button type="submit" variant="primary">
          {submitLabel}
        </Button>
      </div>
    </form>
  );
}

/**
 * Asks for one provider's key in a small dialog, without opening Settings (ui-ux-v2 §5.5). It names
 * the models the key will serve. Saving puts the key in the vault and calls `onSaved`; the owner
 * carries on from there (the composer starts the session).
 */
export function KeyPromptDialog({
  t,
  open,
  provider,
  keyRef,
  models,
  vault,
  submitLabel,
  onSaved,
  onClose,
}: {
  t: T;
  open: boolean;
  provider: ProviderId;
  keyRef: string;
  /** The models that read this key. */
  models: readonly Pick<ModelEntry, "label">[];
  vault: KeyVault;
  /** Defaults to "Save". The composer passes "Save and start". */
  submitLabel?: string;
  onSaved: () => void;
  onClose: () => void;
}) {
  return (
    <Dialog open={open} onClose={onClose} title={t("keyPromptTitle")} closeLabel={t("keyPromptClose")} size="sm">
      {open ? (
        <Body t={t} provider={provider} keyRef={keyRef} models={models} vault={vault} submitLabel={submitLabel ?? t("mdlSave")} onSaved={onSaved} />
      ) : null}
    </Dialog>
  );
}
