import { createElement } from "react";
import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { Markdown } from "./Markdown.tsx";

const render = (text: string) => renderToStaticMarkup(createElement(Markdown, null, text));

describe("Markdown renders model output safely", () => {
  it("renders ordinary markdown", () => {
    const html = render("# Title\n\n- one\n- **two**\n\n`code`");
    expect(html).toContain("<h1>Title</h1>");
    expect(html).toContain("<li>one</li>");
    expect(html).toContain("<strong>two</strong>");
    expect(html).toContain("<code>code</code>");
  });

  it("never emits a script, an event handler or a javascript: link", () => {
    const html = render(
      [
        "<script>alert(1)</script>",
        '<img src=x onerror="alert(2)">',
        "[click](javascript:alert(3))",
        '<a href="javascript:alert(4)" onclick="alert(5)">raw</a>',
        "<iframe src='https://evil.example'></iframe>",
        "<style>body{display:none}</style>",
      ].join("\n\n"),
    );
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/onerror|onclick/i);
    expect(html).not.toMatch(/javascript:/i);
    expect(html).not.toMatch(/<iframe/i);
    expect(html).not.toMatch(/<style/i);
  });

  it("renders GFM tables inside a scroll wrapper, plus strikethrough and task lists", () => {
    const html = render("| a | b |\n|---|---|\n| 1 | 2 |\n\n~~gone~~\n\n- [x] done\n- [ ] todo");
    expect(html).toContain('<div class="markdown__table"><table>');
    expect(html).toContain("<th>a</th>");
    expect(html).toContain("<del>gone</del>");
    expect(html).toMatch(/<input[^>]*type="checkbox"[^>]*disabled/);
  });

  it("opens links safely and autolinks bare URLs", () => {
    const html = render("see https://example.com/a/very/long/path and [x](https://example.org)");
    expect(html).toContain('href="https://example.com/a/very/long/path"');
    expect(html).toMatch(/<a [^>]*target="_blank"[^>]*rel="noopener noreferrer"/);
  });

  it("does not let GFM bring back raw HTML or script URLs", () => {
    const html = render("| a |\n|---|\n| <script>alert(1)</script> |\n\n<https://ok.example> [t](javascript:alert(1))");
    expect(html).not.toMatch(/<script/i);
    expect(html).not.toMatch(/javascript:/i);
  });
});
