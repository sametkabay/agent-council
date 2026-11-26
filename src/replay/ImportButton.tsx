import { useRef, type ReactElement } from "react";
import type { Translate } from "@/inspector/format";
import { LARGE_FILE_BYTES } from "./io";

/** A button that opens the file picker. The picker is the keyboard path; drag and drop is extra. */
export function ImportButton({ t, onFile }: { t: Translate; onFile: (file: File) => void }): ReactElement {
  const input = useRef<HTMLInputElement | null>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept=".json,.ndjson,application/json"
        data-testid="import-input"
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (!file) return;
          if (file.size > LARGE_FILE_BYTES && !globalThis.confirm(t("io_large"))) return;
          onFile(file);
        }}
      />
      <button type="button" className="ins-btn" onClick={() => input.current?.click()}>
        {t("io_import")}
      </button>
    </>
  );
}
