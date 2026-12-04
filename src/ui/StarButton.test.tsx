// @vitest-environment jsdom
import { cleanup, render, screen, waitFor } from "@testing-library/react";
import { afterEach, describe, expect, it, vi } from "vitest";
import { translate, type Locale } from "@/i18n";
import { StarButton } from "./StarButton.tsx";
import { clearStarCount, fetchStarCount, REPO_API_URL, REPO_URL } from "./starCount.ts";

afterEach(() => {
  cleanup();
  clearStarCount();
  vi.unstubAllGlobals();
});

function show(locale: Locale = "en") {
  render(<StarButton locale={locale} t={(key) => translate(locale, key)} />);
}

const reply = (body: unknown, status = 200) => vi.fn(() => Promise.resolve(new Response(JSON.stringify(body), { status })));

describe("StarButton", () => {
  it("links to the repository in a new tab", () => {
    vi.stubGlobal("fetch", reply({}));
    show();
    const link = screen.getByRole("link", { name: "Star on GitHub" });
    expect(link.getAttribute("href")).toBe(REPO_URL);
    expect(REPO_URL).toBe("https://github.com/sametkabay/agent-council");
    expect(link.getAttribute("target")).toBe("_blank");
    expect(link.getAttribute("rel")).toBe("noopener noreferrer");
  });

  it("shows the count, asked without credentials, headers or referrer", async () => {
    const fetchSpy = reply({ stargazers_count: 1234 });
    vi.stubGlobal("fetch", fetchSpy);
    show();
    expect(await screen.findByRole("link", { name: "Star on GitHub 1.2K stars" })).toBeTruthy();
    expect(fetchSpy).toHaveBeenCalledTimes(1);
    const [url, init] = fetchSpy.mock.calls[0] as unknown as [string, RequestInit];
    expect(url).toBe(REPO_API_URL);
    expect(init.credentials).toBe("omit");
    expect(init.referrerPolicy).toBe("no-referrer");
    expect(init.headers).toBeUndefined();
  });

  it("keeps the English label in Turkish", async () => {
    vi.stubGlobal("fetch", reply({ stargazers_count: 4 }));
    show("tr");
    const link = await screen.findByRole("link", { name: "Star on GitHub 4 yıldız" });
    expect(link.querySelector(".btn__label")?.getAttribute("lang")).toBe("en");
  });

  it("keeps the invitation and the link when the request fails", async () => {
    const fetchSpy = vi.fn(() => Promise.reject(new Error("offline")));
    vi.stubGlobal("fetch", fetchSpy);
    show("tr");
    await waitFor(() => expect(fetchSpy).toHaveBeenCalled());
    const link = screen.getByRole("link", { name: "Star on GitHub" });
    expect(link.getAttribute("href")).toBe(REPO_URL);
    expect(link.querySelector(".topbar__star-count")).toBeNull();
  });

  it("has no count on a rate limit, a timeout or an odd reply", async () => {
    vi.stubGlobal("fetch", reply({ message: "API rate limit exceeded" }, 403));
    expect(await fetchStarCount()).toBeNull();
    vi.stubGlobal("fetch", () => Promise.reject(new DOMException("timed out", "TimeoutError")));
    expect(await fetchStarCount()).toBeNull();
    for (const body of [null, {}, { stargazers_count: "7" }, { stargazers_count: -1 }]) {
      vi.stubGlobal("fetch", reply(body));
      expect(await fetchStarCount()).toBeNull();
    }
    vi.stubGlobal("fetch", reply({ stargazers_count: 0 }));
    expect(await fetchStarCount()).toBe(0);
  });
});
