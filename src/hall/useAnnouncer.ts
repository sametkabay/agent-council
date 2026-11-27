import { useEffect, useRef, useState } from "react";
import type { Note } from "./stage";

/** Phase announcements, joined so a burst of changes is read once a second at most. */
export function useAnnouncer(notes: readonly Note[], text: (note: Note) => string): string {
  const [spoken, setSpoken] = useState("");
  const seen = useRef(notes.at(-1)?.id ?? 0);
  const last = useRef(0);
  const buffer = useRef<string[]>([]);
  const timer = useRef<ReturnType<typeof setTimeout> | undefined>(undefined);
  const textRef = useRef(text);
  useEffect(() => {
    textRef.current = text;
  });

  useEffect(() => {
    const newest = notes.at(-1)?.id ?? 0;
    if (newest < seen.current) seen.current = 0;
    const fresh = notes.filter((note) => note.id > seen.current);
    if (fresh.length === 0) return;
    seen.current = newest;
    buffer.current.push(...fresh.map((note) => textRef.current(note)));
    if (timer.current !== undefined) return;
    const wait = Math.max(0, 1000 - (Date.now() - last.current));
    timer.current = setTimeout(() => {
      timer.current = undefined;
      last.current = Date.now();
      setSpoken(buffer.current.splice(0).join(". "));
    }, wait);
  }, [notes]);

  useEffect(
    () => () => {
      if (timer.current !== undefined) clearTimeout(timer.current);
    },
    [],
  );
  return spoken;
}
