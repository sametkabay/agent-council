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
});
