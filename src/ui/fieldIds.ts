/** The `aria-describedby` value for a field: its hint and its error, whichever are on screen. */
export const describedBy = (id: string, hint?: string, error?: string): string | undefined => {
  const ids = [hint ? `${id}-hint` : "", error ? `${id}-error` : ""].filter(Boolean).join(" ");
  return ids || undefined;
};
