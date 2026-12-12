import { describe, expect, it } from "vitest";
import { rewriteWithProxy } from "../src/delivery/proxy.js";

describe("proxy URL rewriter", () => {
  const upstream =
    "https://github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos.apk?token=1";

  it("supports {url} placeholder", () => {
    expect(rewriteWithProxy(upstream, "https://gh-proxy.com/{url}")).toBe(
      `https://gh-proxy.com/${upstream}`,
    );
  });

  it("supports {encodedUrl} placeholder", () => {
    expect(
      rewriteWithProxy(upstream, "https://proxy.example.com/fetch?target={encodedUrl}"),
    ).toBe(
      `https://proxy.example.com/fetch?target=${encodeURIComponent(upstream)}`,
    );
  });

  it("supports {host} and {path} placeholders", () => {
    expect(rewriteWithProxy(upstream, "https://cdn.example.com/{host}/{path}")).toBe(
      "https://cdn.example.com/github.com/ente-io/ente/releases/download/photos-v1.3.71/ente-photos.apk?token=1",
    );
  });

  it("appends original URL when template has no placeholders", () => {
    expect(rewriteWithProxy(upstream, "https://mirror.ghproxy.com/")).toBe(
      `https://mirror.ghproxy.com/${upstream}`,
    );
    expect(rewriteWithProxy(upstream, "https://mirror.ghproxy.com")).toBe(
      `https://mirror.ghproxy.com/${upstream}`,
    );
  });
});
