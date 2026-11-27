import { describe, expect, it } from "vitest";
import { readSse, type SseEvent } from "./sse.ts";

function bodyOf(chunks: Array<string | Uint8Array>): ReadableStream<Uint8Array> {
  const encoder = new TextEncoder();
  let index = 0;
  return new ReadableStream<Uint8Array>({
    pull(controller) {
      const chunk = chunks[index];
      if (chunk === undefined) return controller.close();
      index += 1;
      controller.enqueue(typeof chunk === "string" ? encoder.encode(chunk) : chunk);
    },
  });
}

async function collect(chunks: Array<string | Uint8Array>): Promise<SseEvent[]> {
  const out: SseEvent[] = [];
  for await (const event of readSse(bodyOf(chunks))) out.push(event);
  return out;
}

describe("readSse", () => {
  it("reads events that end at a blank line", async () => {
    expect(await collect(["data: one\n\ndata: two\n\n"])).toEqual([
      { event: null, data: "one" },
      { event: null, data: "two" },
    ]);
  });

  it("joins an event that was cut between any two chunks, mid-line and mid-word", async () => {
    const text = "event: ping\ndata: hel";
    expect(await collect([text, "lo wor", "ld\n", "\n", "data: x\n\n"])).toEqual([
      { event: "ping", data: "hello world" },
      { event: null, data: "x" },
    ]);
  });

  it("joins several data lines with a newline and drops comments and other fields", async () => {
    expect(await collect([": keep-alive\nid: 7\nretry: 5\ndata: a\ndata: b\nfoo\n\n"])).toEqual([{ event: null, data: "a\nb" }]);
  });

  it("accepts CRLF and bare CR line breaks, even when the pair is split across chunks", async () => {
    expect(await collect(["data: a\r\n\r\ndata: b\r", "\n\r", "\ndata: c\r\r"])).toEqual([
      { event: null, data: "a" },
      { event: null, data: "b" },
      { event: null, data: "c" },
    ]);
  });

  it("keeps a multi-byte character that is cut between two chunks", async () => {
    const bytes = new TextEncoder().encode("data: ağ ü\n\n");
    const cut = bytes.indexOf(0xc4) + 1;
    expect(await collect([bytes.slice(0, cut), bytes.slice(cut)])).toEqual([{ event: null, data: "ağ ü" }]);
  });

  it("delivers an event the body ended without a blank line, and an unterminated last line", async () => {
    expect(await collect(["data: tail"])).toEqual([{ event: null, data: "tail" }]);
    expect(await collect(["data: a\n"])).toEqual([{ event: null, data: "a" }]);
  });

  it("strips only one space after the colon, and takes a field with no colon as an empty value", async () => {
    expect(await collect(["data:  two spaces\n\ndata\n\n"])).toEqual([
      { event: null, data: " two spaces" },
      { event: null, data: "" },
    ]);
  });

  it("ignores empty events", async () => {
    expect(await collect(["\n\n: only a comment\n\n"])).toEqual([]);
  });

  it("stops and closes the body when the signal aborts", async () => {
    const controller = new AbortController();
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(stream) {
        stream.enqueue(new TextEncoder().encode("data: a\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    const seen: string[] = [];
    await expect(
      (async () => {
        for await (const event of readSse(body, controller.signal)) {
          seen.push(event.data);
          controller.abort();
        }
      })(),
    ).rejects.toBeTruthy();
    expect(seen).toEqual(["a"]);
    expect(cancelled).toBe(true);
  });

  it("closes the body when the consumer stops early", async () => {
    let cancelled = false;
    const body = new ReadableStream<Uint8Array>({
      pull(stream) {
        stream.enqueue(new TextEncoder().encode("data: a\n\ndata: b\n\n"));
      },
      cancel() {
        cancelled = true;
      },
    });
    for await (const event of readSse(body)) {
      expect(event.data).toBe("a");
      break;
    }
    expect(cancelled).toBe(true);
  });
});
