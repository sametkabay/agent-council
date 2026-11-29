import { describe, expect, it } from "vitest";
import { plainText } from "./plainText";

describe("plainText", () => {
  it("strips Markdown marks for a card of a few lines", () => {
    expect(plainText("# Title\n\n**Bold** and _italic_ with `code`.")).toBe("Title Bold and italic with code.");
    expect(plainText("- one\n- two\n1. three")).toBe("one two three");
    expect(plainText("[a link](https://example.com) and ![img](x.png)")).toBe("a link and");
    expect(plainText("before\n```js\nlet x = 1;\n```\nafter")).toBe("before after");
    expect(plainText("  ")).toBe("");
  });
});
