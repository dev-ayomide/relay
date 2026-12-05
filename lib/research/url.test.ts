import { describe, expect, it } from "vitest";
import { RelayError } from "@/lib/errors";
import { publicSiteUrl } from "./url";

describe("publicSiteUrl", () => {
  it("accepts bare domains and full URLs", () => {
    expect(publicSiteUrl("tempo.so").href).toBe("https://tempo.so/");
    expect(publicSiteUrl("  https://linear.app/pricing#plans ").href).toBe("https://linear.app/pricing");
    expect(publicSiteUrl("http://example.com:80").hostname).toBe("example.com");
  });

  it.each([
    ["localhost", "localhost"],
    ["a subdomain of localhost", "app.localhost"],
    ["an IPv4 address", "127.0.0.1"],
    ["a private range", "http://10.0.0.5"],
    ["cloud metadata", "169.254.169.254"],
    ["an IPv6 address", "http://[::1]/"],
    ["a single-label intranet host", "intranet"],
    ["a .internal host", "db.internal"],
    ["a non-standard port", "example.com:8080"],
    ["credentials in the URL", "https://user:pass@example.com"],
    ["a non-web scheme", "ftp://example.com"],
  ])("refuses %s", (_, input) => {
    expect(() => publicSiteUrl(input)).toThrow(RelayError);
  });

  it("explains empty or oversized input", () => {
    expect(() => publicSiteUrl("   ")).toThrow(/website address/);
    expect(() => publicSiteUrl(`${"a".repeat(301)}.com`)).toThrow(RelayError);
  });
});
