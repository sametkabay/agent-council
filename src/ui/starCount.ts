import { useEffect, useState } from "react";

export const REPO_URL = "https://github.com/sametkabay/agent-council";
export const REPO_API_URL = "https://api.github.com/repos/sametkabay/agent-council";
/** A slower answer counts as no answer: the button stays without a number. */
export const STAR_TIMEOUT_MS = 4000;

let pending: Promise<number | null> | null = null;

/**
 * The public star count, or null on any failure (offline, rate limit, timeout, odd reply).
 * The request carries no token, no cookie and no referrer.
 */
export async function fetchStarCount(): Promise<number | null> {
  try {
    const response = await fetch(REPO_API_URL, {
      credentials: "omit",
      referrerPolicy: "no-referrer",
      signal: AbortSignal.timeout(STAR_TIMEOUT_MS),
    });
    if (!response.ok) return null;
    const body = (await response.json()) as { stargazers_count?: unknown } | null;
    const count = body?.stargazers_count;
    return typeof count === "number" && Number.isInteger(count) && count >= 0 ? count : null;
  } catch {
    return null;
  }
}

export function clearStarCount(): void {
  pending = null;
}

/** Asks once per page load. */
export function useStarCount(): number | null {
  const [count, setCount] = useState<number | null>(null);
  useEffect(() => {
    let live = true;
    pending ??= fetchStarCount();
    void pending.then((value) => {
      if (live) setCount(value);
    });
    return () => {
      live = false;
    };
  }, []);
  return count;
}
