import { Upload } from "lucide-react";
import { useRef, type ReactElement } from "react";
import { Button } from "@/ui/Button";
import type { Translate } from "@/inspector/format";
import { LARGE_FILE_BYTES } from "./io";

/** A button that opens the file picker (History: "Import a record"). The picker is the keyboard path; drag and drop is extra. */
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
      <Button variant="secondary" size="sm" icon={<Upload size={16} strokeWidth={1.75} />} onClick={() => input.current?.click()}>
        {t("hsImport")}
      </Button>
    </>
  );
}
