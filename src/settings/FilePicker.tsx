import { useRef, type ReactNode } from "react";
import { Button } from "@/ui/Button.tsx";

/** A button that opens the file picker; the chosen file goes to `onFile`. The picker is the keyboard path. */
export function FilePicker({
  children,
  icon,
  onFile,
  accept = ".json,application/json",
  testId,
  loading,
}: {
  children: ReactNode;
  icon?: ReactNode;
  onFile: (file: File) => void;
  accept?: string;
  testId?: string;
  loading?: boolean;
}) {
  const input = useRef<HTMLInputElement>(null);
  return (
    <>
      <input
        ref={input}
        type="file"
        hidden
        accept={accept}
        data-testid={testId}
        onChange={(event) => {
          const file = event.target.files?.[0];
          event.target.value = "";
          if (file) onFile(file);
        }}
      />
      <Button variant="secondary" icon={icon} loading={loading ?? false} onClick={() => input.current?.click()}>
        {children}
      </Button>
    </>
  );
}
