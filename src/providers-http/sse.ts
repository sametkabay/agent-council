/** One server-sent event: its `event:` name (if any) and its `data:` lines joined with a newline. */
export interface SseEvent {
  event: string | null;
  data: string;
}

/**
 * Reads a `text/event-stream` body. A line may be cut anywhere between two network chunks (and so
 * may a multi-byte character), so bytes are decoded as a stream and a line is only used once its
 * line break has arrived. An event ends at a blank line; one left open when the body ends is still
 * delivered. Comments (`:` lines) and fields other than `event` and `data` are dropped.
 */
export async function* readSse(body: ReadableStream<Uint8Array>, signal?: AbortSignal): AsyncGenerator<SseEvent> {
  const reader = body.getReader();
  const decoder = new TextDecoder();
  let buffer = "";
  let event: string | null = null;
  let data: string[] = [];
  let skipLf = false;

  const dispatch = (): SseEvent | null => {
    const out = data.length === 0 && event === null ? null : { event, data: data.join("\n") };
    event = null;
    data = [];
    return out;
  };

  const field = (line: string): SseEvent | null => {
    if (line === "") return dispatch();
    if (line.startsWith(":")) return null;
    const colon = line.indexOf(":");
    const name = colon < 0 ? line : line.slice(0, colon);
    let value = colon < 0 ? "" : line.slice(colon + 1);
    if (value.startsWith(" ")) value = value.slice(1);
    if (name === "event") event = value;
    else if (name === "data") data.push(value);
    return null;
  };

  const onAbort = () => void reader.cancel().catch(() => undefined);
  signal?.addEventListener("abort", onAbort, { once: true });
  try {
    for (;;) {
      const { done, value } = await reader.read();
      if (signal?.aborted) throw signal.reason ?? new DOMException("Aborted", "AbortError");
      buffer += done ? decoder.decode() : decoder.decode(value, { stream: true });
      if (skipLf && buffer.startsWith("\n")) buffer = buffer.slice(1);
      skipLf = false;
      let start = 0;
      for (let at = 0; at < buffer.length; at += 1) {
        const ch = buffer[at];
        if (ch !== "\n" && ch !== "\r") continue;
        const line = buffer.slice(start, at);
        if (ch === "\r") {
          // CRLF is one break; if the LF is in the next chunk it is skipped there.
          if (buffer[at + 1] === "\n") at += 1;
          else if (at + 1 >= buffer.length) skipLf = true;
        }
        start = at + 1;
        const ready = field(line);
        if (ready) yield ready;
      }
      buffer = buffer.slice(start);
      if (done) break;
    }
    if (buffer !== "") {
      const ready = field(buffer);
      if (ready) yield ready;
    }
    const last = dispatch();
    if (last) yield last;
  } finally {
    signal?.removeEventListener("abort", onAbort);
    // A consumer that stops early (or an abort) closes the connection.
    await reader.cancel().catch(() => undefined);
  }
}
