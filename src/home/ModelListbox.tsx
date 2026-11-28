import { Check, Plus, Search } from "lucide-react";
import { useEffect, useId, useMemo, useRef, useState, type KeyboardEvent } from "react";
import type { MessageKey } from "@/i18n";
import { keyState } from "@/models/library";
import type { ModelEntry } from "@/models/types";
import { ProviderBadge } from "@/settings/ProviderGrid";
import { providerName } from "@/settings/providerName";
import { cx } from "@/ui/cx.ts";
import { moveActive } from "@/ui/listboxKeys.ts";
import { scrollRowIntoView } from "@/ui/scrollRow.ts";
import type { KeyVault } from "@/vault/keyVault";
import { shortenModelName } from "@/stage/modelName";
import { modelSubtitle, SEARCH_ABOVE } from "./modelSubtitle";

/** Characters of a model name one row of the seat list shows next to its key flag; the full name is its `title`. */
const OPTION_NAME_MAX = 22;

type T = (key: MessageKey, vars?: Record<string, string | number>) => string;

const ADD = "__add__";

/**
 * The model picker of one seat: the library, searchable when it is long, and "Add a new model…"
 * at the end. There is no field to type a model into: Settings is where models are made. Focus
 * stays on the search field (or the list) and `aria-activedescendant` names the highlighted row.
 */
export function ModelListbox({
  t,
  seat,
  models,
  vault,
  selectedId,
  onSelect,
  onAdd,
}: {
  t: T;
  /** Zero-based seat index, for the name. */
  seat: number;
  models: readonly ModelEntry[];
  vault: KeyVault;
  selectedId: string | null;
  onSelect: (id: string) => void;
  onAdd: () => void;
}) {
  const id = useId();
  const [query, setQuery] = useState("");
  const showSearch = models.length > SEARCH_ABOVE;
  const shown = useMemo(() => {
    const needle = query.trim().toLowerCase();
    if (needle === "") return models;
    return models.filter((model) => `${model.label} ${model.model} ${providerName(model.provider, t)}`.toLowerCase().includes(needle));
  }, [models, query, t]);
  const rows = useMemo(() => [...shown.map((model) => ({ value: model.id, label: model.label })), { value: ADD, label: t("cmpAddModel") }], [shown, t]);
  const [active, setActive] = useState(() => Math.max(0, models.findIndex((model) => model.id === selectedId)));
  const listRef = useRef<HTMLUListElement>(null);
  const at = Math.min(active, rows.length - 1);

  useEffect(() => {
    scrollRowIntoView(globalThis.document.getElementById(`${id}-opt-${at}`), listRef.current);
  }, [id, at]);

  const commit = (index: number) => {
    const row = rows[index];
    if (!row) return;
    if (row.value === ADD) onAdd();
    else onSelect(row.value);
  };

  const onKeyDown = (event: KeyboardEvent) => {
    if (event.ctrlKey || event.metaKey || event.altKey) return;
    const { key } = event;
    if (key === "ArrowDown" || key === "ArrowUp" || key === "Home" || key === "End") {
      // Home and End stay with the search field's caret.
      if ((key === "Home" || key === "End") && showSearch) return;
      event.preventDefault();
      setActive(moveActive(key, at, rows));
    } else if (key === "Enter") {
      event.preventDefault();
      commit(at);
    }
  };

  return (
    // The wrapper only forwards keys to the list below; the focus stays on the field or the list.
    <div className="seat-list" role="presentation" onKeyDown={onKeyDown}>
      {showSearch ? (
        <label className="seat-list__search">
          <Search size={16} strokeWidth={1.75} aria-hidden="true" />
          <input
            data-autofocus=""
            type="search"
            role="combobox"
            aria-expanded="true"
            aria-controls={`${id}-list`}
            aria-activedescendant={`${id}-opt-${at}`}
            aria-label={t("cmpSearch")}
            autoComplete="off"
            spellCheck={false}
            placeholder={t("cmpSearch")}
            value={query}
            onChange={(event) => {
              setQuery(event.target.value);
              setActive(0);
            }}
          />
        </label>
      ) : null}
      <ul
        ref={listRef}
        data-autofocus={showSearch ? undefined : ""}
        id={`${id}-list`}
        role="listbox"
        aria-label={t("cmpModelsFor", { n: seat + 1 })}
        tabIndex={showSearch ? -1 : 0}
        aria-activedescendant={showSearch ? undefined : `${id}-opt-${at}`}
        className="seat-list__items"
      >
        {shown.map((model, index) => {
          const state = keyState(model, vault);
          return (
            <li
              key={model.id}
              id={`${id}-opt-${index}`}
              role="option"
              aria-selected={model.id === selectedId}
              className={cx("seat-option", index === at && "seat-option--active")}
              onMouseDown={(event) => event.preventDefault()}
              onMouseMove={() => setActive(index)}
              onClick={() => commit(index)}
            >
              <ProviderBadge provider={model.provider} />
              <span className="seat-option__text">
                <span className="seat-option__name" title={model.label}>
                  {shortenModelName(model.label, OPTION_NAME_MAX)}
                </span>
                <span className="seat-option__sub" lang="en" translate="no" title={modelSubtitle(model, t)}>
                  {modelSubtitle(model, t)}
                </span>
              </span>
              {state === "missing" ? <span className="seat-option__flag">{t("cmpKeyMissing")}</span> : null}
              {model.id === selectedId ? <Check size={16} strokeWidth={1.75} aria-hidden="true" /> : null}
            </li>
          );
        })}
        {shown.length === 0 ? (
          <li className="seat-option seat-option--empty" role="presentation">
            {t("cmpNoMatch")}
          </li>
        ) : null}
        <li
          id={`${id}-opt-${shown.length}`}
          role="option"
          aria-selected={false}
          className={cx("seat-option", "seat-option--add", shown.length === at && "seat-option--active")}
          onMouseDown={(event) => event.preventDefault()}
          onMouseMove={() => setActive(shown.length)}
          onClick={() => commit(shown.length)}
        >
          <span className="seat-option__plus" aria-hidden="true">
            <Plus size={16} strokeWidth={1.75} />
          </span>
          <span className="seat-option__name">{t("cmpAddModel")}</span>
        </li>
      </ul>
    </div>
  );
}
