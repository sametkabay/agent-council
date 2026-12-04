import { ArrowLeft } from "lucide-react";
import { useEffect, useId, useState } from "react";
import type { Locale, MessageKey } from "@/i18n";
import type { SaveModelInput } from "@/models/library";
import { type ModelEntry } from "@/models/types";
import { resolveZibbyTextModel, ZIBBY_TEXT_MODELS } from "@/providers-http";
import { Button, IconButton } from "@/ui/Button.tsx";
import { TextField } from "@/ui/Field.tsx";

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

export interface ZibbyModelFormProps {
  t: T;
  locale: Locale;
  /** Existing row being edited. Absent for add / duplicate. */
  entry?: ModelEntry;
  /** Prefill when duplicating (saved as a new row). */
  seed?: Pick<ModelEntry, "label" | "model">;
  onSave: (input: SaveModelInput) => Promise<"saved" | "cancelled">;
  onCancel: () => void;
  onDirty: (dirty: boolean) => void;
}

/**
 * Settings → Models form on the Zibby line: name + catalog model only. No API key,
 * custom endpoint, or header fields. Layout matches `ModelForm`'s sticky footer.
 */
export function ZibbyModelForm({ t, locale, entry, seed, onSave, onCancel, onDirty }: ZibbyModelFormProps) {
  const formId = useId();
  const initial = resolveZibbyTextModel(entry?.model ?? seed?.model ?? ZIBBY_TEXT_MODELS[0]!.id);
  const [label, setLabel] = useState(entry?.label ?? seed?.label ?? initial.label);
  const [modelId, setModelId] = useState(initial.id);
  const [saving, setSaving] = useState(false);
  const catalog = resolveZibbyTextModel(modelId);
  // Prefill from duplicate seed counts as clean until the visitor edits further.
  const baselineLabel = entry?.label ?? seed?.label ?? initial.label;
  const baselineModel = entry?.model ?? seed?.model ?? initial.id;
  const dirty = label.trim() !== baselineLabel || modelId !== baselineModel;

  useEffect(() => {
    onDirty(dirty);
    return () => onDirty(false);
  }, [dirty, onDirty]);

  // Match ModelForm: land focus in the form so Edit / Duplicate return from the row's ⋯.
  useEffect(() => {
    document.getElementById(`${formId}-model`)?.focus({ preventScroll: true });
  }, [formId]);

  const save = async () => {
    const name = label.trim() || catalog.label;
    setSaving(true);
    try {
      await onSave({
        draft: { label: name, provider: catalog.kind, model: catalog.id },
        remember: false,
        ...(entry ? { existing: entry } : {}),
      });
    } finally {
      setSaving(false);
    }
  };

  return (
    <div className="model-form" lang={locale}>
      <header className="model-form__head">
        <IconButton
          className="model-form__back"
          label={t("mdlBackToList")}
          icon={<ArrowLeft size={18} strokeWidth={1.75} />}
          onClick={onCancel}
        />
        <div className="model-form__head-text">
          <h3 className="model-form__title">
            {entry ? t("mdlEditTitle", { name: entry.label }) : t("mdlAddTitle", { provider: "Zibby" })}
          </h3>
        </div>
      </header>
      <p className="note">{t("mdlZibbyHint")}</p>
      <TextField
        id={`${formId}-label`}
        label={t("mdlLabel")}
        value={label}
        onChange={(event) => setLabel(event.target.value)}
      />
      <label className="field" htmlFor={`${formId}-model`}>
        <span className="field__label">{t("mdlModel")}</span>
        <span className="field__control">
          <select
            id={`${formId}-model`}
            className="input"
            value={catalog.id}
            onChange={(event) => {
              const next = resolveZibbyTextModel(event.target.value);
              setModelId(next.id);
              if (!label.trim() || ZIBBY_TEXT_MODELS.some((m) => m.label === label)) {
                setLabel(next.label);
              }
            }}
          >
            {ZIBBY_TEXT_MODELS.map((m) => (
              <option key={m.id} value={m.id}>
                {m.label} ({m.id})
              </option>
            ))}
          </select>
        </span>
      </label>
      <footer className="model-form__actions">
        <div className="model-form__bar">
          <span />
          <div className="model-form__buttons">
            <Button type="button" variant="ghost" onClick={onCancel}>
              {t("confirmCancel")}
            </Button>
            <Button type="button" variant="primary" disabled={saving || label.trim() === ""} onClick={() => void save()}>
              {t("mdlSave")}
            </Button>
          </div>
        </div>
      </footer>
    </div>
  );
}
