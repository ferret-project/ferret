/**
 * Links to an entry in a password manager's web vault (Bitwarden, or Vaultwarden and self-hosted Bitwarden at their
 * own address), so a thing's page can show "Password in your vault" with a key. Recognised by the link's text only:
 * nothing is fetched and the password never reaches Ferret. A Bitwarden Send link is different — it holds a copy of
 * the entry and the key to read it — so the editor warns before one is saved. Without URL, which this package's types
 * don't have.
 */

/** Bitwarden's own cloud vaults. */
const BITWARDEN_HOSTS = /^vault\.bitwarden\.(?:com|eu)$/;
/** The web vault's entry page: #/vault?…itemId=<uuid> (or an organization's #/organizations/<id>/vault?…). */
const ENTRY = /^#\/(?:organizations\/[^/?#]+\/)?vault\?(?:[^#]*&)?itemId=[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}(?:&|$)/i;
/** A Send: send.bitwarden.com/#<id>/<key>, or #/send/<id>/<key> on a vault's own address. */
const SEND_HOSTS = /^send\.bitwarden\.(?:com|eu)$/;
const SEND = /^#\/send\/[^/]+\/[^/]+/;

function parts(url: string) {
  const m = /^https?:\/\/(?:[^/?#@]*@)?([^/?#:]+)(?::\d+)?[^#]*(#.*)?$/i.exec(url.trim());
  return m ? { host: m[1]!.toLowerCase(), hash: m[2] ?? "" } : null;
}

export type VaultLink =
  /** An entry in a web vault: `service` "Bitwarden" on Bitwarden's cloud, else null (a vault at its own address). */
  | { kind: "entry"; service: "Bitwarden" | null; host: string }
  /** A Bitwarden Send: anyone with the link can read what's in it. */
  | { kind: "send"; host: string };

/** What a link is, if it's a password manager's: an entry in a web vault, or a Send. Null for any other link. */
export function vaultLinkOf(url: string): VaultLink | null {
  const p = parts(url);
  if (!p) return null;
  if (SEND_HOSTS.test(p.host) || SEND.test(p.hash)) return { kind: "send", host: p.host };
  if (ENTRY.test(p.hash)) return { kind: "entry", service: BITWARDEN_HOSTS.test(p.host) ? "Bitwarden" : null, host: p.host };
  return null;
}
