import { isProductBarcode } from "@ferret/shared/utils";
import { describe, expect, it } from "vitest";

describe("isProductBarcode", () => {
  it("knows a maker's code by its check digit", () => {
    expect(isProductBarcode("036000291452")).toBe(true); // UPC-A
    expect(isProductBarcode("0036000291452")).toBe(true); // the same as EAN-13
    expect(isProductBarcode("9780306406157")).toBe(true); // an ISBN
    expect(isProductBarcode("978-0-306-40615-7")).toBe(true);
    expect(isProductBarcode("96385074")).toBe(true); // EAN-8
  });

  it("leaves asset tags and wrong check digits alone", () => {
    expect(isProductBarcode("036000291453")).toBe(false);
    expect(isProductBarcode("ASSET-0042")).toBe(false);
    expect(isProductBarcode("7HQ2MX")).toBe(false);
    expect(isProductBarcode("12345")).toBe(false);
    expect(isProductBarcode("00000000")).toBe(false);
    expect(isProductBarcode("https://example.com/036000291452")).toBe(false);
  });
});
