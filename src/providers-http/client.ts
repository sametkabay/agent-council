import type { CouncilProfile } from "@/core/config";
import { redactText } from "@/core/redact";
import type { ModelClient, ModelRequest, ModelResponse } from "@/core/types";
import { buildPrompt, parseReply } from "./format.ts";
import { effectiveAuth, keyRefOf } from "./providers.ts";
import { buildWire, readWire } from "./wire.ts";

export interface HttpModelOptions {
  profiles: readonly CouncilProfile[];
  /** Profile id per seat. */
  seats: readonly string[];
  /**
   * The key in a vault slot (`keyRef`), or `null`. Called per request, so a key is never copied
   * here. A preset's `keyRef` is its provider id; a custom endpoint has its own.
   */
  getKey: (keyRef: string) => string | null;
  /** The values for a profile's extra header names. Called per request, like `getKey`. */
  getHeaders?: (keyRef: string, names: readonly string[]) => Record<string, string>;
  /** Every key held, so an error from one provider is scrubbed of the others' keys too. */
  secrets?: () => readonly string[];
  /** Default `globalThis.fetch`. Tests pass a fake: no test touches the network. */
  fetch?: typeof fetch;
  /** Per call. Default 240 s (analiz §5.5). */
  timeoutMs?: number;
  /** In-flight calls at once. Default 4 (analiz §5.5). */
  concurrency?: number;
}

export const DEFAULT_TIMEOUT_MS = 240_000;
export const DEFAULT_CONCURRENCY = 4;

class Gate {
  private active = 0;
  private readonly waiting: Array<() => void> = [];
  constructor(private readonly limit: number) {}

  async run<T>(task: () => Promise<T>): Promise<T> {
    if (this.active >= this.limit) {
      // The finishing call hands its slot over, so the count never exceeds the limit.
      await new Promise<void>((resolve) => this.waiting.push(resolve));
    } else {
      this.active += 1;
    }
    try {
      return await task();
    } finally {
      const next = this.waiting.shift();
      if (next) next();
      else this.active -= 1;
    }
  }
}

/** An error that already went through `redactText` with the key in hand. */
export class ProviderError extends Error {
  readonly status: number | null;
  constructor(message: string, status: number | null) {
    super(message);
    this.name = "ProviderError";
    this.status = status;
  }
}

function describeHttp(status: number, body: string, secrets: readonly string[]): string {
  // An auth failure body may echo a masked key. Say what it means and leave the body out.
  if (status === 401 || status === 403) {
    return `HTTP ${status}: the provider rejected the API key`;
  }
  const snippet = redactText(body.replace(/\s+/g, " ").slice(0, 180), secrets);
  return `HTTP ${status}${snippet ? `: ${snippet}` : ""}`;
}

export function createHttpModel(options: HttpModelOptions): ModelClient {
  const timeoutMs = options.timeoutMs ?? DEFAULT_TIMEOUT_MS;
  const gate = new Gate(Math.max(1, options.concurrency ?? DEFAULT_CONCURRENCY));
  const byId = new Map(options.profiles.map((profile) => [profile.id, profile]));

  const profileFor = (request: ModelRequest): CouncilProfile => {
    const id = request.seat === "hakem" ? request.hakemProfileId : options.seats[request.seat];
    const profile = id === undefined ? undefined : byId.get(id);
    if (!profile) throw new ProviderError("No model profile for this call", null);
    return profile;
  };

  const send = async (request: ModelRequest): Promise<ModelResponse> => {
    const profile = profileFor(request);
    const keyRef = keyRefOf(profile);
    const noKey = effectiveAuth(profile.provider, profile.auth) === "none";
    const apiKey = noKey ? "" : options.getKey(keyRef);
    if (apiKey === null || (apiKey === "" && !noKey)) {
      throw new ProviderError(`No API key for ${keyRef}`, null);
    }
    const names = profile.headerNames ?? [];
    const headers = names.length > 0 ? (options.getHeaders?.(keyRef, names) ?? {}) : {};
    const missing = names.find((name) => headers[name] === undefined);
    if (missing !== undefined) throw new ProviderError(`No value for the ${missing} header`, null);
    const secrets = [apiKey, ...Object.values(headers), ...(options.secrets?.() ?? [])];
    const prompt = buildPrompt(request);
    let wire: ReturnType<typeof buildWire>;
    try {
      wire = buildWire({
        provider: profile.provider,
        model: profile.model,
        apiKey,
        baseUrl: profile.baseUrl,
        auth: profile.auth,
        headers,
        system: prompt.system,
        user: prompt.user,
      });
    } catch (error) {
      throw new ProviderError(error instanceof Error ? error.message : "Bad model profile", null);
    }
    const limit = profile.timeoutSec === undefined ? timeoutMs : profile.timeoutSec * 1000;
    try {
      const doFetch = options.fetch ?? globalThis.fetch.bind(globalThis);
      const res = await doFetch(wire.url, {
        method: "POST",
        headers: wire.headers,
        body: JSON.stringify(wire.body),
        signal: AbortSignal.timeout(limit),
      });
      if (!res.ok) {
        const body = await res.text().catch(() => "");
        throw new ProviderError(describeHttp(res.status, body, secrets), res.status);
      }
      const text = readWire(profile.provider, await res.json());
      return parseReply(request, text);
    } catch (error) {
      if (error instanceof ProviderError) throw error;
      if (error instanceof Error && error.name === "TimeoutError") {
        throw new ProviderError(`Timed out after ${Math.round(limit / 1000)}s`, null);
      }
      const message = error instanceof Error ? error.message : String(error);
      const network = error instanceof TypeError ? "Network or CORS error" : message;
      throw new ProviderError(redactText(network, secrets), null);
    }
  };

  return { complete: (request) => gate.run(() => send(request)) };
}
