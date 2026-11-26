/**
 * The build is static and relative by default (`./`), so it runs from any Pages path or from a
 * folder. Set `BASE_PATH` (for example `/agent-council/`) to pin an absolute base.
 */
export function resolveBase(command: "build" | "serve", override: string | undefined): string {
  if (command === "serve") return "/";
  const wanted = override?.trim();
  if (!wanted || wanted === "./") return "./";
  return `/${wanted.replace(/^\/+|\/+$/g, "")}/`;
}
