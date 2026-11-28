import { describe, expect, it } from "vitest";
import { describeExport } from "./transfer.ts";

const t = (key: string, vars?: Record<string, string | number>) => `${key}:${vars?.n}`;

describe("describeExport", () => {
  it("uses the singular wording for one model and the plural for any other count", () => {
    expect(describeExport(1, t as never)).toBe("mdlExportedOne:1");
    expect(describeExport(2, t as never)).toBe("mdlExported:2");
    expect(describeExport(12, t as never)).toBe("mdlExported:12");
  });
});
