import { vaultLinkOf } from "@ferret/shared/utils";
import { describe, expect, it } from "vitest";

const ID = "fced56b3-d83c-4b01-8751-ae9301551da7";

describe("vaultLinkOf", () => {
  it("knows an entry in Bitwarden's web vault", () => {
    expect(vaultLinkOf(`https://vault.bitwarden.com/#/vault?itemId=${ID}`)).toEqual({ kind: "entry", service: "Bitwarden", host: "vault.bitwarden.com" });
    expect(vaultLinkOf(`https://vault.bitwarden.eu/#/vault?type=login&itemId=${ID}&action=view`)?.kind).toBe("entry");
  });

  it("knows one in a vault at its own address (Vaultwarden, self-hosted Bitwarden), an organization's too", () => {
    expect(vaultLinkOf(`https://vault.example.lan/#/vault?itemId=${ID}`)).toEqual({ kind: "entry", service: null, host: "vault.example.lan" });
    expect(vaultLinkOf(`http://10.0.0.5:8080/#/organizations/abc/vault?itemId=${ID.toUpperCase()}`)).toEqual({ kind: "entry", service: null, host: "10.0.0.5" });
  });

  it("knows a Send, which holds the entry's contents", () => {
    expect(vaultLinkOf("https://send.bitwarden.com/#AbCdEf/KeyKeyKey")?.kind).toBe("send");
    expect(vaultLinkOf("https://vault.example.lan/#/send/AbCdEf/KeyKeyKey")?.kind).toBe("send");
  });

  it("leaves other links alone", () => {
    for (const url of [
      "https://vault.example.lan/#/vault",
      `https://vault.example.lan/#/vault?itemId=not-an-id`,
      `https://example.com/vault?itemId=${ID}`,
      `https://example.com/#/vaults?itemId=${ID}`,
      `https://example.com/#/vault?myitemId=${ID}`,
      "https://www.dewalt.com/support",
      "not a link",
    ])
      expect(vaultLinkOf(url), url).toBeNull();
  });

  it("reads a link with a sign-in name before the host", () => {
    expect(vaultLinkOf(`https://me@vault.bitwarden.com/#/vault?itemId=${ID}`)).toEqual({ kind: "entry", service: "Bitwarden", host: "vault.bitwarden.com" });
  });

  it("stays quick on a long link that isn't one", () => {
    const start = performance.now();
    for (const url of [`http://"${"0".repeat(50_000)}#\n`, `http://${"a:".repeat(50_000)}`, `http://${"@".repeat(50_000)}x`])
      expect(vaultLinkOf(url)).toBeNull();
    expect(performance.now() - start).toBeLessThan(200);
  });
});
