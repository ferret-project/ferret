/**
 * An item's web links — the maker's product page, the manual online, the
 * support site: shown on the item page (opened in a new tab, nothing sent along)
 * and edited in the item editor. http(s) only; the server checks it too.
 */
import type { ItemLink, ItemListing } from "@ferret/shared";
import { amazonCartUrl, amazonProductOf, marketplaceOf, vaultLinkOf } from "@ferret/shared/utils";
import { t, ph } from "@lingui/core/macro";
import { Trans } from "@lingui/react/macro";

/** "dewalt.com" from "https://www.dewalt.com/product/…". */
export const siteOf = (url: string) => {
  try {
    return new URL(url).hostname.replace(/^www\./, "");
  } catch {
    return url;
  }
};

/** What someone typed, as a web address: "dewalt.com/dcd771" → "https://dewalt.com/dcd771". Null if it can't be one. */
export function asWebAddress(typed: string): string | null {
  const text = typed.trim();
  if (!text) return null;
  const withScheme = /^[a-z][a-z0-9+.-]*:/i.test(text) ? text : `https://${text}`;
  try {
    const url = new URL(withScheme);
    return (url.protocol === "https:" || url.protocol === "http:") && url.hostname ? url.href : null;
  } catch {
    return null;
  }
}

/**
 * The item's links. An Amazon product page among them also offers to buy it again (one in the cart); without one, a
 * thing that's kept stocked (`search`: amazonSearchUrl) gets "Search Amazon" for its part number instead.
 */
/**
 * A search for a thing's manual in the Internet Archive's manuals collection, when its brand and model say enough (a
 * model with a digit in it, like "DCD771"; not vehicles, cards or collectibles). Only a link: the browser opens it.
 */
export function manualSearchUrl(it: Pick<ItemListing, "brand" | "model" | "vehicle" | "card" | "collectible">) {
  const brand = it.brand?.trim();
  const model = it.model?.trim();
  if (!brand || !model || !/\d/.test(model) || model.replace(/[^A-Za-z0-9]/g, "").length < 3) return null;
  if (it.vehicle || it.card || it.collectible) return null;
  return `https://archive.org/details/manuals?${new URLSearchParams({ query: `${brand} ${model}` })}`;
}

/** A link's button text: its label, "Your eBay listing" for their own listing, "Password in Bitwarden" for an entry in a vault, else the site. */
export function linkText(l: ItemLink) {
  if (l.label) return l.label;
  const vault = vaultLinkOf(l.url);
  if (vault?.kind === "entry") return vault.service ? t`Password in ${ph({ service: vault.service })}` : t`Password in your vault`;
  const market = l.selling ? marketplaceOf(l.url) : null;
  return market ? t`Your ${ph({ market })} listing` : l.selling ? t`Your listing` : siteOf(l.url);
}

export function ItemLinks({ links, search }: { links: ItemLink[]; search?: string | null }) {
  const product = amazonProductOf(links);
  const cart = product && amazonCartUrl(product.site, [{ asin: product.asin, quantity: 1 }]);
  return (
    <ul className="mt-2 flex flex-wrap gap-2" aria-label={t`Links`}>
      {links.map((l) => {
        // An entry in a password manager: a key, and the vault's address when it's not Bitwarden's own. Only the link
        // is in Ferret; the vault asks for its own sign-in.
        const vault = vaultLinkOf(l.url);
        const entry = vault?.kind === "entry" ? vault : null;
        return (
          <li key={l.url}>
            <a
              href={l.url}
              target="_blank"
              rel="noopener noreferrer"
              className="btn btn-soft btn-secondary btn-sm max-w-full"
              title={entry ? t`Opens it in your password manager, which asks you to sign in. The password itself isn't in Ferret.` : l.url}
            >
              <span className={`${entry ? "icon-[tabler--key]" : l.selling ? "icon-[tabler--tag]" : "icon-[tabler--external-link]"} size-4 shrink-0`} />
              <span className="truncate">{linkText(l)}</span>
              {entry && !entry.service && !l.label && <span className="truncate font-normal opacity-80">· {entry.host}</span>}
            </a>
          </li>
        );
      })}
      {cart && (
        <li>
          <a href={cart} target="_blank" rel="noopener noreferrer" className="btn btn-soft btn-secondary btn-sm" title={t`Puts one in your Amazon cart (Amazon asks you to sign in if you aren't)`}>
            <span className="icon-[tabler--shopping-cart-plus] size-4 shrink-0" />
            <Trans>Add to Amazon cart</Trans>
          </a>
        </li>
      )}
      {!product && search && (
        <li>
          <a href={search} target="_blank" rel="noopener noreferrer" className="btn btn-soft btn-secondary btn-sm" title={t`Looks for it on Amazon by its part or model number — add the product's link here for an Add to cart button`}>
            <span className="icon-[tabler--search] size-4 shrink-0" />
            <Trans>Search Amazon</Trans>
          </a>
        </li>
      )}
    </ul>
  );
}

export type LinkDraft = { url: string; label: string; selling?: boolean };

/** Rows of label + address, with Add and Remove. Blank rows are dropped on save. */
export function LinksInput({ value, onChange }: { value: LinkDraft[]; onChange: (links: LinkDraft[]) => void }) {
  const set = (i: number, change: Partial<LinkDraft>) => onChange(value.map((l, j) => (j === i ? { ...l, ...change } : l)));
  return (
    <fieldset className="space-y-2">
      <legend className="label-text"><Trans>Links</Trans></legend>
      {value.map((l, i) => {
        const bad = l.url.trim() !== "" && !asWebAddress(l.url);
        return (
          <div key={i} className="flex flex-wrap items-start gap-2 sm:flex-nowrap">
            <input
              className="input sm:w-40"
              placeholder={t`Label (optional)`}
              aria-label={t`Link ${ph({ number: i + 1 })} label`}
              maxLength={80}
              value={l.label}
              onChange={(e) => set(i, { label: e.target.value })}
            />
            <div className="min-w-0 flex-1">
              <input
                className={`input ${bad ? "is-invalid" : ""}`}
                placeholder="dewalt.com/support"
                aria-label={t`Link ${ph({ number: i + 1 })} address`}
                inputMode="url"
                autoCapitalize="off"
                autoCorrect="off"
                spellCheck={false}
                maxLength={2000}
                value={l.url}
                onChange={(e) => set(i, { url: e.target.value })}
              />
              {bad && <p className="mt-1 text-xs text-error"><Trans>That doesn't look like a web address.</Trans></p>}
              {!bad && vaultLinkOf(asWebAddress(l.url) ?? "")?.kind === "send" && (
                <p className="alert alert-soft alert-warning mt-1 text-sm" role="alert">
                  <span className="icon-[tabler--alert-triangle] size-4 align-[-3px] me-1" />
                  <Trans>This is a Bitwarden Send: anyone who can see this thing could open it and read what's in it. Link the entry in your vault instead.</Trans>
                </p>
              )}
              {!bad && marketplaceOf(asWebAddress(l.url) ?? "") && (
                <label className="mt-1 flex items-center gap-2 text-sm">
                  <input type="checkbox" className="checkbox checkbox-sm" checked={Boolean(l.selling)} onChange={(e) => set(i, { selling: e.target.checked })} />
                  <Trans>My listing — I'm selling it on {ph({ market: marketplaceOf(asWebAddress(l.url) ?? "") ?? "" })}</Trans>
                </label>
              )}
            </div>
            <button
              type="button"
              className="btn btn-text btn-square btn-sm btn-error mt-1"
              aria-label={t`Remove link ${ph({ number: i + 1 })}`}
              onClick={() => onChange(value.filter((_, j) => j !== i))}
            >
              <span className="icon-[tabler--x] size-4" />
            </button>
          </div>
        );
      })}
      {value.length < 10 && (
        <button type="button" className="btn btn-soft btn-secondary btn-sm" onClick={() => onChange([...value, { url: "", label: "", selling: false }])}>
          <span className="icon-[tabler--link-plus] size-4" />
          <Trans>Add a link</Trans>
        </button>
      )}
    </fieldset>
  );
}

/** Drafts → what the API takes; null if any filled-in address isn't one. */
export function linksToSave(drafts: LinkDraft[]): ItemLink[] | null {
  const out: ItemLink[] = [];
  for (const d of drafts) {
    if (!d.url.trim()) continue;
    const url = asWebAddress(d.url);
    if (!url) return null;
    out.push({ url, label: d.label.trim() || null, ...(d.selling && marketplaceOf(url) ? { selling: true } : {}) });
  }
  return out;
}
