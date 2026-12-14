import { renderToStaticMarkup } from "react-dom/server";
import { describe, expect, it } from "vitest";
import { TagLogo } from "./TagLogo";

describe("TagLogo", () => {
  it("renders a reserved 14px lazy decorative image for an entity tag", () => {
    const html = renderToStaticMarkup(<TagLogo tag="nvidia" />);
    expect(html).toContain("size-3.5");
    expect(html).toContain('width="14"');
    expect(html).toContain('height="14"');
    expect(html).toContain('loading="lazy"');
    expect(html).toContain('alt=""');
    expect(html).toContain('aria-hidden="true"');
    expect(html).toContain("/media/providers/nvidia-v");
  });

  it("renders nothing for a tag that is not an entity", () => {
    expect(renderToStaticMarkup(<TagLogo tag="devtools" />)).toBe("");
  });
});
