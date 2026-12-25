import { describe, expect, it } from "vitest";
import { labelFamily, labelStatus, renderMarkdown } from "./format";

describe("labels", () => {
  it("turns raw enums into human labels", () => {
    expect(labelStatus("in_progress")).toBe("In progress");
    expect(labelFamily("anthropic")).toBe("Anthropic");
  });

  it("escapes markdown and keeps mentions", () => {
    const html = renderMarkdown("Hello <script> @ada");
    expect(html).toContain("&lt;script&gt;");
    expect(html).toContain("@ada");
    expect(html).not.toContain("<script>");
  });
});
