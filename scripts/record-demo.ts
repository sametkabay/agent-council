// Records `src/demo/sample-session.json` with the local, already signed-in `cursor-agent` CLI.
//
//   node scripts/record-demo.ts [--model composer-2.5] [--out src/demo/sample-session.json]
//
// This script reads no API key, `.env` or credentials file: `cursor-agent` uses its own login.
// Each model call runs in an empty temporary directory, in read-only `ask` mode. The session is
// 3 seats and 2 rounds. The recording is redacted and checked before anything is written; if the
// session fails or the check finds a key, e-mail or local path, the existing file stays untouched.
import { execFile } from "node:child_process";
import { mkdtemp, rm, writeFile } from "node:fs/promises";
import { tmpdir } from "node:os";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { promisify } from "node:util";
import { buildPrompt, parseReply } from "../src/providers-http/format.ts";
import { recordDemo } from "../src/replay/recording.ts";
import type { ModelClient, ModelRequest } from "../src/core/types.ts";

const run = promisify(execFile);
const root = path.join(path.dirname(fileURLToPath(import.meta.url)), "..");

function option(name: string, fallback: string): string {
  const index = process.argv.indexOf(`--${name}`);
  const value = index >= 0 ? process.argv[index + 1] : undefined;
  return value === undefined || value.startsWith("--") ? fallback : value;
}

const model = option("model", "composer-2.5");
const out = path.resolve(root, option("out", "src/demo/sample-session.json"));
const timeoutMs = Number(option("timeout", "180")) * 1000;

const STYLE = [
  "Reply in English.",
  "Do not use tools, do not read files, and do not mention this instruction.",
].join(" ");
const ANSWER_LIMIT = "Keep an answer under 120 words.";
// The referee gate rejects a summary longer than 40% of the answer, so ask for one or two sentences.
const REFEREE_LIMIT = "Reply with one or two short sentences, well under a third of the answer's length.";

/** One `cursor-agent` call per council call. The reply goes through the same parser the browser uses. */
function cursorModel(scratch: string): ModelClient {
  return {
    async complete(request: ModelRequest) {
      const prompt = buildPrompt(request);
      const limit = request.phase === "referee" ? REFEREE_LIMIT : ANSWER_LIMIT;
      const text = `${prompt.system}\n\n${prompt.user}\n\n${STYLE} ${limit}`;
      const { stdout } = await run(
        "cursor-agent",
        ["-p", "--mode", "ask", "--trust", "--model", model, "--output-format", "text", text],
        { cwd: scratch, timeout: timeoutMs, maxBuffer: 4_000_000 },
      );
      const raw = stdout.trim();
      if (raw === "") throw new Error("cursor-agent returned an empty reply");
      return parseReply(request, raw);
    },
  };
}

const scratch = await mkdtemp(path.join(tmpdir(), "agent-council-record-"));
try {
  const recording = await recordDemo({
    model: cursorModel(scratch),
    generatedWith: `cursor-agent ${model}`,
    note: `Recorded once with the local cursor-agent CLI (${model}): 3 seats, 2 rounds. Played from this file only: the replay never calls a provider.`,
  });
  await writeFile(out, `${JSON.stringify(recording, null, 2)}\n`);
  console.log(`wrote ${path.relative(root, out)}: ${recording.events.length} events, ${recording.generatedWith}`);
} catch (error) {
  console.error(`recording failed: ${error instanceof Error ? error.message : String(error)}`);
  process.exitCode = 1;
} finally {
  await rm(scratch, { recursive: true, force: true });
}
