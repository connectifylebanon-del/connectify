/* Market Pricing dashboard: HTML builders and scoped styles for the read-only competitor check.
   Pure functions: no DOM access except ensureDashboardStyles(), no network, no database.
   Everything shown comes from a market-quotes answer that validateReport() already accepted.

   Tiers, never upgraded here:
     exact    (green)  every required detail matches, in stock, safe store link
     possible (amber)  same model, something missing: price is unverified market information
     rejected (red)    conflicting specification, out of stock, or unusable (collapsed by default) */
import {
  escapeHtml, exactSourcesText, FIELD_LABEL, fieldValue, plainReason, priceText, reviewLink, shownTier, storeLinesHtml, whenText
} from "./manual-quotes.mjs";

const TIER = {
  exact: {label: "Exact match", long: "Exact verified match", tone: "ok"},
  possible: {label: "Needs review", long: "Possible match — manual review", tone: "warn"},
  rejected: {label: "Rejected", long: "Rejected — conflicting or unusable", tone: "bad"}
};
const STOCK = {in_stock: "In stock", out_of_stock: "Out of stock", not_stated: "Stock not stated"};
const MISSING_ORDER = ["warrantyYears", "warrantyProvider", "sim", "region", "activation", "condition", "storage", "color"];

const isUsd = currency => String(currency || "USD").toUpperCase() === "USD";

/* "We're $11 higher" / "We're $40 lower" / "Same price". Only USD against USD; never for a
   rejected listing or a whole-product price range. */
export function priceDifference(ours, theirs, currency) {
  const a = Number(ours);
  const b = Number(theirs);
  if (!(a > 0) || !(b > 0) || !isUsd(currency)) return null;
  const gap = Math.round((a - b) * 100) / 100;
  if (gap === 0) return {gap, text: "Same price"};
  const amount = priceText(Math.abs(gap), "USD");
  return {gap, text: gap > 0 ? "We're " + amount + " higher" : "We're " + amount + " lower"};
}

function chipList(rows, kind) {
  return rows.map(row => `<span class="mpd-chip ${kind}">${escapeHtml(row)}</span>`).join("");
}

function missingFields(candidate) {
  const set = new Set([].concat(candidate.missing || []));
  return MISSING_ORDER.filter(field => set.has(field));
}

function detailBody(candidate) {
  const matched = (candidate.verified || []).map(row => (FIELD_LABEL[row.field] || row.field) + ": " + fieldValue(row.field, row.value));
  const stated = (candidate.stated || []).map(row => (FIELD_LABEL[row.field] || row.field) + ": " + fieldValue(row.field, row.value) + (row.matches ? "" : " (we don't record this)"));
  const missing = missingFields(candidate).map(field => FIELD_LABEL[field] || field);
  const ours = (candidate.ours || []).map(field => FIELD_LABEL[field] || field);
  const conflicts = (candidate.conflicts || []).map(row => (FIELD_LABEL[row.field] || row.field) + ": ours " + fieldValue(row.field, row.ours) + ", listing " + fieldValue(row.field, row.theirs));
  const when = whenText(candidate.checkedAt);
  const lines = [
    matched.length ? `<div class="mpd-dl"><span>Matches</span><p>${chipList(matched, "ok")}</p></div>` : "",
    conflicts.length ? `<div class="mpd-dl"><span>Conflicts</span><p>${chipList(conflicts, "bad")}</p></div>` : "",
    missing.length ? `<div class="mpd-dl"><span>Listing doesn't state</span><p>${chipList(missing, "warn")}</p></div>` : "",
    ours.length ? `<div class="mpd-dl"><span>Our record lacks</span><p>${chipList(ours, "muted")}</p></div>` : "",
    stated.length ? `<div class="mpd-dl"><span>Listing states</span><p>${chipList(stated, "muted")}</p></div>` : "",
    `<div class="mpd-dl"><span>Stock</span><p>${escapeHtml(STOCK[candidate.stock] || STOCK.not_stated)}${when ? " · checked " + escapeHtml(when) : ""}</p></div>`,
    candidate.reason ? `<p class="mpd-why">${escapeHtml(candidate.reason)}</p>` : ""
  ];
  return lines.filter(Boolean).join("");
}

function priceCell(candidate, tier) {
  if (Number(candidate.price) > 0) {
    const tag = tier === "exact" ? `<span class="mpd-tag ok">Verified</span>` : (tier === "possible" ? `<span class="mpd-tag warn">Unverified</span>` : `<span class="mpd-tag bad">Not usable</span>`);
    return `<b class="mpd-num">${escapeHtml(priceText(candidate.price, candidate.currency))}</b>${tag}`;
  }
  if (candidate.listed && Number(candidate.listed.min) > 0) {
    const low = priceText(candidate.listed.min, candidate.listed.currency || candidate.currency);
    const high = priceText(candidate.listed.max, candidate.listed.currency || candidate.currency);
    return `<b class="mpd-num">${escapeHtml(low === high ? low : low + "–" + high)}</b><span class="mpd-tag warn">${low === high ? "Whole product" : "Range, not a variant price"}</span>`;
  }
  return `<span class="mpd-dim">No variant price</span>`;
}

function differenceCell(current, candidate, tier) {
  if (tier === "rejected") return `<span class="mpd-dim">—</span>`;
  const diff = Number(candidate.price) > 0 ? priceDifference(current, candidate.price, candidate.currency) : null;
  if (!diff) return `<span class="mpd-dim">—</span>`;
  const direction = diff.gap > 0 ? "up" : (diff.gap < 0 ? "down" : "even");
  const tag = tier === "possible" ? (candidate.similar === true ? "Similar item" : "Unverified") : "";
  return `<span class="mpd-diff ${direction}${tier === "possible" ? " unverified" : ""}">${escapeHtml(diff.text)}</span>${tag ? `<span class="mpd-tag warn">${tag}</span>` : ""}`;
}

function linkCell(candidate, hosts) {
  const link = reviewLink(candidate.url, hosts);
  const store = escapeHtml(candidate.store || "store");
  return link
    ? `<a class="mpd-open" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer" aria-label="Open the ${store} listing in a new tab">Open<svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true"><path d="M7 17 17 7M9 7h8v8" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"/></svg></a>`
    : `<span class="mpd-dim">No safe link</span>`;
}

function productCell(row) {
  return `<b>${escapeHtml(row.title)}</b>${row.detail ? `<small>${escapeHtml(row.detail)}</small>` : ""}`;
}

/* Remembers an opened Details panel across re-renders. Built from the store and listing name,
   never the URL, so no link text ends up in an attribute. */
function rowKey(row, candidate) {
  return "row:" + row.sku + "|" + (candidate.storeId || "") + "|" + String(candidate.name || "").slice(0, 80);
}

function candidateRow(row, candidate, hosts, first, isOpen) {
  const tier = shownTier(candidate, hosts);
  // A similar item (other maker's case, own-brand accessory) is a reference price, never the same product.
  const t = tier === "possible" && candidate.similar === true ? {label: "Similar item", long: "Similar item — reference price only", tone: "warn"} : TIER[tier];
  const missing = missingFields(candidate).length;
  const key = rowKey(row, candidate);
  return `<tr class="mpd-row t-${tier}${first ? " first" : ""}" data-tier="${tier}" data-store="${escapeHtml(candidate.storeId || "")}">
    <td class="mpd-prod" data-label="Product">${first ? productCell(row) : `<span class="mpd-same">${escapeHtml(row.title)}</span>`}</td>
    <td class="mpd-ours${first ? "" : " cont"}" data-label="Our price">${row.current == null ? `<span class="mpd-dim">—</span>` : `<b class="mpd-num">${escapeHtml(priceText(row.current, "USD"))}</b>`}</td>
    <td class="mpd-comp" data-label="Competitor"><b>${escapeHtml(candidate.store || "Store")}</b><small class="mpd-listing">${escapeHtml(candidate.name || "")}</small></td>
    <td class="mpd-price" data-label="Listed price">${priceCell(candidate, tier)}</td>
    <td class="mpd-gap" data-label="Difference">${differenceCell(row.current, candidate, tier)}</td>
    <td class="mpd-match" data-label="Match">
      <span class="mpd-badge ${t.tone}" title="${escapeHtml(t.long)}"><i aria-hidden="true"></i>${escapeHtml(t.label)}</span>
      <details class="mpd-more" data-keep="${escapeHtml(key)}"${isOpen(key, false) ? " open" : ""}>
        <summary>Details${missing ? ` <em>${escapeHtml(String(missing))} missing</em>` : ""}</summary>
        <div class="mpd-detail">${detailBody(candidate)}</div>
      </details>
    </td>
    <td class="mpd-link" data-label="Link">${linkCell(candidate, hosts)}</td>
  </tr>`;
}

function emptyRow(row) {
  return `<tr class="mpd-row t-none first" data-tier="none">
    <td class="mpd-prod" data-label="Product">${productCell(row)}</td>
    <td class="mpd-ours" data-label="Our price">${row.current == null ? `<span class="mpd-dim">—</span>` : `<b class="mpd-num">${escapeHtml(priceText(row.current, "USD"))}</b>`}</td>
    <td class="mpd-none" colspan="5" data-label="Result"><span class="mpd-dim">No relevant listing was verified at the stores checked.</span></td>
  </tr>`;
}

const HEAD = `<thead><tr><th scope="col">Product</th><th scope="col">Our price</th><th scope="col">Competitor</th><th scope="col">Listed price</th><th scope="col">Difference</th><th scope="col">Match</th><th scope="col"><span class="mpd-sr">Link</span></th></tr></thead>`;

/* The comparison table: exact and possible listings per product, grouped. Rejected listings go
   to a separate table that is collapsed by default. */
export function comparisonHtml(candidates, hosts, options) {
  const opts = options || {};
  const isOpen = typeof opts.isOpen === "function" ? opts.isOpen : (key, fallback) => fallback;
  const rows = Array.isArray(candidates) ? candidates : [];
  const groups = [];
  const rejectedGroups = [];
  let rejectedCount = 0;
  for (const row of rows) {
    const shown = [].concat(row.exact || [], row.possible || []);
    groups.push(`<tbody class="mpd-group" data-sku="${escapeHtml(row.sku)}" data-outcome="${escapeHtml(row.outcome)}">${shown.length
      ? shown.map((candidate, index) => candidateRow(row, candidate, hosts, index === 0, isOpen)).join("")
      : emptyRow(row)}</tbody>`);
    const rejected = row.rejected || [];
    rejectedCount += rejected.length + ((row.more && row.more.rejected) || 0);
    if (rejected.length) rejectedGroups.push(`<tbody class="mpd-group" data-sku="${escapeHtml(row.sku)}">${rejected.map((candidate, index) => candidateRow(row, candidate, hosts, index === 0, isOpen)).join("")}</tbody>`);
  }
  if (!rows.length) return `<div class="mpd-empty" id="marketCandidatesNone"><b>No products in this check</b><p>No relevant listing was verified.</p></div>`;
  const hidden = rows.reduce((sum, row) => sum + ((row.more && (row.more.exact || 0) + (row.more.possible || 0)) || 0), 0);
  return `<div class="mpd-tablewrap"><table class="mpd-table" id="marketCompare" aria-describedby="marketCompareNote">${HEAD}${groups.join("")}</table></div>
    ${hidden ? `<p class="mpd-foot">${escapeHtml(String(hidden))} more similar listing${hidden === 1 ? " was" : "s were"} not shown (only the closest three per product).</p>` : ""}
    <details class="mpd-rejected" id="marketRejected" data-keep="rejected"${isOpen("rejected", false) ? " open" : ""}>
      <summary><span class="mpd-badge bad"><i aria-hidden="true"></i>Rejected</span> ${escapeHtml(String(rejectedCount))} listing${rejectedCount === 1 ? "" : "s"} with conflicting specifications or unusable data</summary>
      ${rejectedGroups.length ? `<div class="mpd-tablewrap"><table class="mpd-table" aria-label="Rejected listings">${HEAD}${rejectedGroups.join("")}</table></div>` : `<p class="mpd-foot">Nothing was rejected.</p>`}
    </details>`;
}

/* Shown listings (exact + possible lists) by the tier they are displayed as. */
function count(rows, tier, hosts) {
  return rows.reduce((sum, row) => sum + [].concat(row.exact || [], row.possible || []).filter(item => shownTier(item, hosts) === tier).length, 0);
}

export function summaryHtml(report, hosts) {
  const rows = Array.isArray(report.candidates) ? report.candidates : [];
  const exact = count(rows, "exact", hosts);
  const review = count(rows, "possible", hosts);
  const rejected = rows.reduce((sum, row) => sum + (row.rejected || []).length + ((row.more && row.more.rejected) || 0), 0);
  const coverage = report.coverage || {};
  const tiles = [
    ["ok", exact, "Exact matches", "Verified, comparable"],
    ["warn", review, "Need review", "Unverified listings"],
    ["bad", rejected, "Rejected", "Conflicting or unusable"],
    ["", String(coverage.requestsUsed) + " / " + String(coverage.requestCap), "Store requests", "Read only"]
  ];
  return `<div class="mpd-tiles">${tiles.map(([tone, value, label, hint]) => `<div class="mpd-tile ${tone}"><b>${escapeHtml(String(value))}</b><span>${escapeHtml(label)}</span><small>${escapeHtml(hint)}</small></div>`).join("")}</div>`;
}

function recommendationsHtml(report, hosts) {
  const rows = report.recommendations && Array.isArray(report.recommendations.rows) ? report.recommendations.rows : [];
  const body = rows.slice(0, 40).map(row => {
    const link = reviewLink(row.url || "", hosts);
    return `<tr>
      <td><b>${escapeHtml(row.title || "")}</b><br><span class="mktnote">${escapeHtml(row.detail || "")}</span></td>
      <td>${row.current == null ? "—" : escapeHtml(priceText(row.current, "USD"))}</td>
      <td>${link ? `<a class="mkurl" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(row.store || "Listing")}</a>` : "No verified listing"}</td>
      <td>${row.observed == null ? "—" : escapeHtml(priceText(row.observed, "USD"))}</td>
      <td>${row.target == null ? "—" : escapeHtml(priceText(row.target, "USD"))}</td>
      <td>${escapeHtml(row.eligibility || "")}</td>
      <td>${escapeHtml(plainReason(row.reason || ""))}</td>
    </tr>`;
  }).join("");
  return `<div class="mkwrap"><table class="mktable" id="marketQuoteResults"><thead><tr><th>Product</th><th>Our price</th><th>Source</th><th>Observed</th><th>Recommended</th><th>Status</th><th>Why</th></tr></thead><tbody>${body || `<tr><td colspan="7">No recommendations.</td></tr>`}</tbody></table></div>`;
}

/* The finished-check view. `hosts` are the competitor hosts links may point to. */
export function resultsHtml(report, hosts, options) {
  const opts = options || {};
  const isOpen = typeof opts.isOpen === "function" ? opts.isOpen : (key, fallback) => fallback;
  const when = whenText(report.checkedAt);
  const unmatched = (Array.isArray(report.unmatched) ? report.unmatched : []).slice(0, 40).map(row => {
    const link = reviewLink(row.url || "", hosts);
    return `<li><b>${escapeHtml(row.title || row.sku || "Product")}</b> — ${escapeHtml(plainReason(row.reason || "No exact match."))}${link ? ` <a href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(row.store || "Source")}</a>` : ""}</li>`;
  }).join("");
  return `<div class="mpd-results">
    <p class="mpd-stamp" id="marketQuoteStamp">Checked <time datetime="${escapeHtml(report.checkedAt)}">${escapeHtml(when || report.checkedAt)}</time> for ${escapeHtml((report.models || []).join(" and "))}. Results were not saved. No price, stock, or order was changed. Automatic pricing and the scheduler stay off.</p>
    ${summaryHtml(report, hosts)}
    <section class="mpd-card" aria-labelledby="marketCandidatesTitle">
      <div class="mpd-cardhead">
        <h3 id="marketCandidatesTitle">Price comparison</h3>
        <div class="mpd-legend" aria-label="Match legend"><span class="mpd-badge ok"><i aria-hidden="true"></i>Exact match</span><span class="mpd-badge warn"><i aria-hidden="true"></i>Needs review</span><span class="mpd-badge bad"><i aria-hidden="true"></i>Rejected</span></div>
      </div>
      <p class="mpd-help" id="marketCompareNote">Only green rows are verified comparable prices. Amber prices are unverified market information — not a verified comparable price. They never produce a recommended price. Open <b>Details</b> to see what a listing doesn't state (warranty, SIM, region, activation, condition).</p>
      <div id="marketCandidates">${comparisonHtml(report.candidates, hosts, {isOpen})}</div>
    </section>
    <section class="mpd-card" aria-labelledby="marketStoresTitle">
      <div class="mpd-cardhead"><h3 id="marketStoresTitle">Stores checked</h3><p class="mpd-help">${escapeHtml(exactSourcesText((report.coverage || {}).stores))}</p></div>
      <ul class="mpd-stores" id="marketQuoteStores" aria-label="Competitor stores checked">${storeLinesHtml((report.coverage || {}).stores)}</ul>
    </section>
    <section class="mpd-card" aria-labelledby="marketRecTitle">
      <div class="mpd-cardhead"><h3 id="marketRecTitle">Recommended prices</h3><span class="mpd-tag">Simulation only — nothing is changed</span></div>
      <p class="mpd-help">A price is suggested only from an exact verified match that clears the recorded cost and minimum margin.</p>
      ${recommendationsHtml(report, hosts)}
      ${unmatched ? `<h4 class="mpd-subhead">Products without an exact match</h4><ul class="mktnote mpd-unmatched" id="marketUnmatched">${unmatched}</ul>` : ""}
    </section>
  </div>`;
}

export function idleHtml() {
  return `<div class="mpd-empty" id="marketQuoteIdle">
    <svg viewBox="0 0 24 24" width="28" height="28" aria-hidden="true"><path d="M4 19V5M4 19h16M8 15l3-4 3 2 4-6" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"/></svg>
    <b>No check yet</b>
    <p>Pick a phone, tablet, or laptop (or a rotation) and press <b>Check competitor prices</b>. Six Lebanese stores are read; nothing is saved or changed.</p>
  </div>`;
}

export function loadingHtml(models) {
  const names = (models || []).join(" and ");
  const skeleton = Array.from({length: 4}, () => `<div class="mpd-skel"><i></i><i></i><i></i><i></i></div>`).join("");
  return `<div class="mpd-card mpd-loading" aria-busy="true">
    <p class="mpd-stamp" id="marketQuoteStatus" role="status" aria-live="polite"><span class="mpd-spin" aria-hidden="true"></span>Checking ${escapeHtml(names)}. No earlier result is shown while this runs. This usually takes 10–40 seconds.</p>
    ${skeleton}
  </div>`;
}

export function errorHtml(message) {
  return `<div class="mpd-card mpd-error" id="marketQuoteError" role="alert">
    <b>The check didn't finish</b>
    <p>${escapeHtml(message)} No price, stock, or order was changed.${/try again/i.test(String(message || "")) ? "" : " You can try again."}</p>
  </div>`;
}

/* Header card: model picker, the main button, and the status note (state.note). */
export function heroHtml(input) {
  const opts = input || {};
  const option = model => `<option value="${escapeHtml(model)}"${opts.selection === model ? " selected" : ""}>${escapeHtml(model)}</option>`;
  const phones = (opts.models || []).map(option).join("");
  const accessories = (opts.accessories || []).map(option).join("");
  const rotateAcc = accessories ? `<option value="__accessories"${opts.selection === "__accessories" ? " selected" : ""}>Next ${escapeHtml(String(opts.maxModels || 2))} tablets &amp; laptops in rotation</option>` : "";
  const options = (phones ? `<optgroup label="Phones">${phones}</optgroup>` : "") + (accessories ? `<optgroup label="iPads, tablets &amp; laptops">${rotateAcc}${accessories}</optgroup>` : "");
  const off = opts.locked || opts.running ? " disabled" : "";
  return `<section class="mpd-hero" aria-labelledby="marketHeroTitle">
    <div class="mpd-herotext">
      <h3 id="marketHeroTitle">Competitor price check</h3>
      <p id="marketCheckHelp">Reads public catalogs at six Lebanese stores for one or two in-stock phones, tablets, or laptops. It does not save quotes or change a selling price, stock count, or order. At most ${escapeHtml(String(opts.cap || 12))} store requests per check.</p>
      <div class="mpd-pills"><span>Read only</span><span>Automatic pricing off</span><span>${opts.schedulerOn ? "Scan scheduler on — never changes prices" : "Scheduler off"}</span></div>
    </div>
    <div class="mpd-controls">
      <label class="mpd-field" for="marketQuoteModel"><span>Model</span>
        <select id="marketQuoteModel"${off}><option value="">Next ${escapeHtml(String(opts.maxModels || 2))} phones in rotation</option>${options}</select>
      </label>
      <button class="btn btn-main mpd-go" type="button" id="marketCheckPrices"${off}>${opts.running ? "Checking…" : "Check competitor prices — Read only"}</button>
    </div>
    <p class="mktnote mpd-note">${escapeHtml(opts.note || "")}</p>
  </section>`;
}

export function legacySummaryHtml(install, preview) {
  const status = preview ? "Read-only staging preview" : (install === true ? "Connected" : (install === false ? "Not installed on this database" : "Checking the database…"));
  const tone = install === true ? "ok" : "muted";
  return `<summary><span class="mpd-legacytitle">Database pricing tools</span><span class="mpd-chip ${tone}">${escapeHtml(status)}</span><small>Stored quotes, approvals, rules, product facts, and imports. ${install === true ? "" : "They need the market pricing tables, so every action here stays off."}</small></summary>`;
}

export const DASHBOARD_CSS = `
#marketRoot .mpd{--ok:#43D990;--ok-bg:rgba(67,217,144,.12);--ok-line:rgba(67,217,144,.38);--warn:#F7C76A;--warn-bg:rgba(242,169,59,.14);--warn-line:rgba(242,169,59,.42);--bad:#FF8F8F;--bad-bg:rgba(255,107,107,.12);--bad-line:rgba(255,107,107,.40);display:grid;gap:18px;min-width:0}
#marketRoot .mpd *{box-sizing:border-box}
#marketRoot .mpd h3{font-size:18px;margin:0}
#marketRoot .mpd-hero{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:18px 28px;align-items:end;padding:24px;border-radius:22px;border:1px solid var(--line);background:linear-gradient(160deg,rgba(255,255,255,.05),rgba(255,255,255,.01)),var(--deep)}
#marketRoot .mpd-herotext p{color:var(--mist);font-size:14px;margin:6px 0 0;max-width:62ch;line-height:1.5}
#marketRoot .mpd-pills{display:flex;flex-wrap:wrap;gap:6px;margin-top:12px}
#marketRoot .mpd-pills span{font-size:12px;font-weight:700;color:var(--mist);border:1px solid var(--line);border-radius:999px;padding:4px 10px}
#marketRoot .mpd-controls{display:flex;gap:12px;align-items:end;flex-wrap:wrap;justify-content:flex-end}
#marketRoot .mpd-field{display:grid;gap:6px;font-size:12px;font-weight:700;color:var(--mist);text-transform:uppercase;letter-spacing:.04em}
#marketRoot .mpd-field select{height:48px;min-width:220px;max-width:100%;border-radius:14px;border:1px solid var(--line);background:var(--panel);color:var(--ice);padding:0 14px;font-size:15px;font-weight:600;text-transform:none;letter-spacing:0}
#marketRoot .mpd-go{height:48px;padding:0 24px;font-size:15px;white-space:nowrap}
#marketRoot .mpd-go[disabled]{opacity:.6;cursor:progress;transform:none;box-shadow:none}
#marketRoot .mpd-note{grid-column:1/-1;margin:0}
#marketRoot .mpd-note:empty{display:none}
#marketRoot .mpd-stamp{color:var(--mist);font-size:13px;margin:0;line-height:1.5}
#marketRoot .mpd-loading .mpd-stamp{display:flex;align-items:center;gap:10px}
#marketRoot .mpd-tiles{display:grid;grid-template-columns:repeat(4,minmax(0,1fr));gap:12px}
#marketRoot .mpd-tile{padding:16px 18px;border-radius:18px;border:1px solid var(--line);background:var(--deep);display:grid;gap:2px}
#marketRoot .mpd-tile b{font-size:28px;line-height:1.1;font-variant-numeric:tabular-nums}
#marketRoot .mpd-tile span{font-weight:700;font-size:14px}
#marketRoot .mpd-tile small{color:var(--mist);font-size:12px}
#marketRoot .mpd-tile.ok{border-color:var(--ok-line);background:linear-gradient(160deg,var(--ok-bg),transparent 70%),var(--deep)}
#marketRoot .mpd-tile.ok b{color:var(--ok)}
#marketRoot .mpd-tile.warn{border-color:var(--warn-line);background:linear-gradient(160deg,var(--warn-bg),transparent 70%),var(--deep)}
#marketRoot .mpd-tile.warn b{color:var(--warn)}
#marketRoot .mpd-tile.bad{border-color:var(--bad-line);background:linear-gradient(160deg,var(--bad-bg),transparent 70%),var(--deep)}
#marketRoot .mpd-tile.bad b{color:var(--bad)}
#marketRoot .mpd-card{padding:20px;border-radius:22px;border:1px solid var(--line);background:var(--deep);display:grid;gap:12px;min-width:0}
#marketRoot .mpd-cardhead{display:flex;flex-wrap:wrap;align-items:center;justify-content:space-between;gap:8px 16px}
#marketRoot .mpd-cardhead .mpd-help{margin:0}
#marketRoot .mpd-help{color:var(--mist);font-size:13px;line-height:1.5;margin:0}
#marketRoot .mpd-legend{display:flex;flex-wrap:wrap;gap:6px}
#marketRoot .mpd-badge{display:inline-flex;align-items:center;gap:6px;padding:4px 10px;border-radius:999px;font-size:12px;font-weight:800;white-space:nowrap;border:1px solid transparent}
#marketRoot .mpd-badge i{width:7px;height:7px;border-radius:50%;background:currentColor}
#marketRoot .mpd-badge.ok{color:var(--ok);background:var(--ok-bg);border-color:var(--ok-line)}
#marketRoot .mpd-badge.warn{color:var(--warn);background:var(--warn-bg);border-color:var(--warn-line)}
#marketRoot .mpd-badge.bad{color:var(--bad);background:var(--bad-bg);border-color:var(--bad-line)}
#marketRoot .mpd-tag{display:inline-block;margin-left:6px;padding:1px 7px;border-radius:6px;font-size:11px;font-weight:700;color:var(--mist);background:rgba(162,162,162,.12);vertical-align:middle;white-space:nowrap}
#marketRoot .mpd-tag.ok{color:var(--ok);background:var(--ok-bg)}
#marketRoot .mpd-tag.warn{color:var(--warn);background:var(--warn-bg)}
#marketRoot .mpd-tag.bad{color:var(--bad);background:var(--bad-bg)}
#marketRoot .mpd-tablewrap{overflow-x:auto;-webkit-overflow-scrolling:touch;border-radius:16px;border:1px solid var(--line)}
#marketRoot .mpd-table{width:100%;border-collapse:collapse;font-size:13.5px;min-width:860px}
#marketRoot .mpd-table th{position:sticky;top:0;text-align:left;font-size:11.5px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--mist);padding:12px 14px;background:var(--panel);border-bottom:1px solid var(--line);white-space:nowrap}
#marketRoot .mpd-table td{padding:12px 14px;vertical-align:top;border-top:1px solid rgba(168,168,168,.08)}
#marketRoot .mpd-group+.mpd-group tr.first td{border-top:1px solid var(--line)}
#marketRoot .mpd-row{box-shadow:inset 3px 0 0 transparent}
#marketRoot .mpd-row.t-exact{box-shadow:inset 3px 0 0 var(--ok);background:linear-gradient(90deg,var(--ok-bg),transparent 35%)}
#marketRoot .mpd-row.t-possible{box-shadow:inset 3px 0 0 var(--warn)}
#marketRoot .mpd-row.t-rejected{box-shadow:inset 3px 0 0 var(--bad)}
#marketRoot .mpd-row:hover{background-color:rgba(162,162,162,.05)}
#marketRoot .mpd-prod{min-width:150px}
#marketRoot .mpd-prod b,#marketRoot .mpd-comp b{display:block;font-size:14px}
#marketRoot .mpd-prod small,#marketRoot .mpd-comp small{display:block;color:var(--mist);font-size:12.5px;margin-top:2px;line-height:1.4}
#marketRoot .mpd-listing{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;max-width:34ch}
#marketRoot .mpd-same{color:var(--mist);font-size:12.5px;opacity:0;user-select:none}
#marketRoot .mpd-num{font-variant-numeric:tabular-nums;font-size:14.5px;white-space:nowrap}
#marketRoot .mpd-dim{color:var(--mist)}
#marketRoot .mpd-diff{font-weight:700;white-space:nowrap}
#marketRoot .mpd-diff.up::before{content:"▲ ";font-size:10px}
#marketRoot .mpd-diff.down::before{content:"▼ ";font-size:10px}
#marketRoot .mpd-diff.unverified{color:var(--mist);font-weight:600}
#marketRoot .mpd-more{margin-top:8px}
#marketRoot .mpd-more summary,#marketRoot .mpd-rejected>summary,#marketRoot .mpd-legacy>summary{cursor:pointer;list-style:none}
#marketRoot .mpd-more summary::-webkit-details-marker,#marketRoot .mpd-rejected>summary::-webkit-details-marker,#marketRoot .mpd-legacy>summary::-webkit-details-marker{display:none}
#marketRoot .mpd-more summary{font-size:12.5px;font-weight:700;color:var(--teal);display:inline-flex;gap:6px;align-items:center;white-space:nowrap}
#marketRoot .mpd-ours.cont .mpd-num{color:var(--mist);font-weight:600}
#marketRoot .mpd-more summary::before,#marketRoot .mpd-rejected>summary::before,#marketRoot .mpd-legacy>summary::before{content:"";width:6px;height:6px;border-right:2px solid currentColor;border-bottom:2px solid currentColor;transform:rotate(-45deg);transition:transform .2s;flex:none}
#marketRoot .mpd-more[open] summary::before,#marketRoot .mpd-rejected[open]>summary::before,#marketRoot .mpd-legacy[open]>summary::before{transform:rotate(45deg)}
#marketRoot .mpd-more summary em{font-style:normal;color:var(--warn);font-weight:700}
#marketRoot .mpd-detail{margin-top:10px;display:grid;gap:8px;min-width:240px;max-width:360px}
#marketRoot .mpd-dl{display:grid;gap:4px}
#marketRoot .mpd-dl>span{font-size:11px;font-weight:800;letter-spacing:.05em;text-transform:uppercase;color:var(--mist)}
#marketRoot .mpd-dl p{margin:0;display:flex;flex-wrap:wrap;gap:4px;font-size:12.5px}
#marketRoot .mpd-chip{display:inline-block;padding:3px 9px;border-radius:999px;font-size:12px;font-weight:600;background:rgba(162,162,162,.12);color:var(--ice);border:1px solid transparent}
#marketRoot .mpd-chip.ok{background:var(--ok-bg);color:var(--ok)}
#marketRoot .mpd-chip.warn{background:var(--warn-bg);color:var(--warn)}
#marketRoot .mpd-chip.bad{background:var(--bad-bg);color:var(--bad)}
#marketRoot .mpd-chip.muted{color:var(--mist)}
#marketRoot .mpd-why{margin:2px 0 0;color:var(--mist);font-size:12px;line-height:1.45}
#marketRoot .mpd-open{display:inline-flex;align-items:center;gap:4px;height:32px;padding:0 12px;border-radius:999px;border:1px solid var(--line);font-weight:700;font-size:13px;color:var(--ice);white-space:nowrap}
#marketRoot .mpd-open:hover,#marketRoot .mpd-open:focus-visible{border-color:var(--teal);color:var(--teal)}
#marketRoot .mpd-foot{color:var(--mist);font-size:12.5px;margin:0}
#marketRoot .mpd-rejected{border:1px dashed var(--bad-line);border-radius:16px;padding:12px 14px}
#marketRoot .mpd-rejected>summary{display:flex;align-items:center;gap:10px;font-size:13.5px;color:var(--mist);font-weight:600;flex-wrap:wrap}
#marketRoot .mpd-rejected[open]>summary{margin-bottom:12px}
#marketRoot .mpd-stores{list-style:none;margin:0;padding:0;display:grid;grid-template-columns:repeat(auto-fill,minmax(260px,1fr));gap:8px}
#marketRoot .mpd-stores li{padding:10px 12px;border-radius:14px;border:1px solid var(--line);font-size:12.5px;color:var(--mist);line-height:1.45;border-left-width:3px}
#marketRoot .mpd-stores li b{color:var(--ice)}
#marketRoot .mpd-stores li[data-status=checked]{border-left-color:var(--ok)}
#marketRoot .mpd-stores li[data-status=blocked],#marketRoot .mpd-stores li[data-status=failed]{border-left-color:var(--bad)}
#marketRoot .mpd-stores li[data-status=not_reached]{border-left-color:var(--warn)}
#marketRoot .mpd-subhead{font-size:14px;margin:6px 0 0}
#marketRoot .mpd-unmatched{margin:0;padding-left:18px;display:grid;gap:4px}
#marketRoot .mpd-empty{display:grid;justify-items:center;text-align:center;gap:6px;padding:36px 20px;border-radius:22px;border:1px dashed var(--line);color:var(--mist)}
#marketRoot .mpd-empty svg{color:var(--ice);opacity:.8}
#marketRoot .mpd-empty b{color:var(--ice);font-size:16px}
#marketRoot .mpd-empty p{margin:0;max-width:52ch;font-size:13.5px;line-height:1.5}
#marketRoot .mpd-empty p b{font-size:inherit;color:var(--ice)}
#marketRoot .mpd-error{border-color:var(--bad-line);background:linear-gradient(160deg,var(--bad-bg),transparent 60%),var(--deep)}
#marketRoot .mpd-error b{color:var(--bad)}
#marketRoot .mpd-error p{margin:0;color:var(--ice);font-size:14px}
#marketRoot .mpd-spin{width:16px;height:16px;border-radius:50%;border:2px solid rgba(162,162,162,.3);border-top-color:var(--ice);animation:mpdspin .8s linear infinite;flex:none}
#marketRoot .mpd-skel{display:grid;grid-template-columns:2fr 1fr 2fr 1fr;gap:12px}
#marketRoot .mpd-skel i{height:14px;border-radius:7px;background:linear-gradient(90deg,rgba(162,162,162,.08),rgba(162,162,162,.18),rgba(162,162,162,.08)) 0 0/200% 100%;animation:mpdshim 1.4s ease-in-out infinite}
@keyframes mpdspin{to{transform:rotate(360deg)}}
@keyframes mpdshim{0%{background-position:100% 0}100%{background-position:-100% 0}}
@media (prefers-reduced-motion:reduce){#marketRoot .mpd-spin,#marketRoot .mpd-skel i{animation:none}}
#marketRoot .mpd-sr{position:absolute;width:1px;height:1px;overflow:hidden;clip:rect(0 0 0 0);white-space:nowrap}
#marketRoot .mpd-legacy{border:1px solid var(--line);border-radius:22px;padding:16px 20px;background:rgba(255,255,255,.015)}
#marketRoot .mpd-legacy>summary{display:flex;align-items:center;gap:10px;flex-wrap:wrap}
#marketRoot .mpd-legacy>summary small{flex-basis:100%;color:var(--mist);font-size:12.5px;padding-left:16px}
#marketRoot .mpd-legacytitle{font-weight:800;font-size:15px}
#marketRoot .mpd-legacy[open]>summary{margin-bottom:16px}
#marketRoot .mpd-legacy .mpd-legacybody{display:grid;gap:4px}
@media (max-width:1100px){#marketRoot .mpd-hero{grid-template-columns:1fr}#marketRoot .mpd-controls{justify-content:flex-start}}
@media (max-width:760px){
  #marketRoot .mpd-hero{padding:18px;border-radius:18px}
  #marketRoot .mpd-controls{display:grid;grid-template-columns:1fr}
  #marketRoot .mpd-field select,#marketRoot .mpd-go{width:100%;min-width:0}
  #marketRoot .mpd-tiles{grid-template-columns:repeat(2,minmax(0,1fr))}
  #marketRoot .mpd-card{padding:14px;border-radius:18px}
  #marketRoot .mpd-tablewrap{overflow:visible;border:0;border-radius:0}
  #marketRoot .mpd-table{min-width:0;display:block}
  #marketRoot .mpd-table thead{display:none}
  #marketRoot .mpd-table tbody{display:grid;gap:10px;margin-bottom:10px}
  #marketRoot .mpd-group+.mpd-group tr.first td{border-top:0}
  #marketRoot .mpd-table tr{display:grid;grid-template-columns:minmax(0,1fr) minmax(0,1fr);gap:8px 12px;padding:14px;border:1px solid var(--line);border-radius:16px;background:var(--panel)}
  #marketRoot .mpd-row.t-exact{background:linear-gradient(160deg,var(--ok-bg),transparent 60%),var(--panel)}
  #marketRoot .mpd-table td{display:block;padding:0;border:0;min-width:0}
  #marketRoot .mpd-table td::before{content:attr(data-label);display:block;font-size:10.5px;font-weight:800;letter-spacing:.06em;text-transform:uppercase;color:var(--mist);margin-bottom:2px}
  #marketRoot .mpd-table td.mpd-prod,#marketRoot .mpd-table td.mpd-comp,#marketRoot .mpd-table td.mpd-match,#marketRoot .mpd-table td.mpd-none{grid-column:1/-1}
  #marketRoot .mpd-table tr:not(.first) .mpd-same{opacity:1;user-select:auto}
  #marketRoot .mpd-table tr:not(.first) .mpd-same::after{content:" · same product"}
  #marketRoot .mpd-table td.mpd-prod::before,#marketRoot .mpd-table td.mpd-match::before,#marketRoot .mpd-table td.mpd-link::before{display:none}
  #marketRoot .mpd-listing{max-width:none}
  #marketRoot .mpd-detail{max-width:none;min-width:0}
  #marketRoot .mpd-stores{grid-template-columns:1fr}
  #marketRoot .mpd-legacy{padding:14px}
}
`;

/* Adds the dashboard styles once. Scoped to #marketRoot, so nothing else on the page changes. */
export function ensureDashboardStyles(doc) {
  if (!doc || doc.getElementById("marketDashboardStyles")) return;
  const style = doc.createElement("style");
  style.id = "marketDashboardStyles";
  style.textContent = DASHBOARD_CSS + SCAN_CSS;
  doc.head.appendChild(style);
}

/* ---- Automatic scans (scan only): status, scan list, latest saved results. ---- */

function runLine(run) {
  const when = whenText(run.started_at);
  const status = run.status === "ok" ? "Finished" : (run.status === "running" ? "Running" : "Failed");
  const who = run.source === "scheduler" ? "Automatic" : (run.source === "staff" ? "Staff" : "Run");
  const requests = Number.isFinite(Number(run.requests)) && run.requests != null ? " · " + Number(run.requests) + " requests" : "";
  const items = Array.isArray(run.queries) && run.queries.length ? " · " + run.queries.slice(0, 4).map(text => escapeHtml(String(text))).join(", ") + (run.queries.length > 4 ? "…" : "") : "";
  return `<li data-status="${escapeHtml(run.status || "")}"><b>${escapeHtml(who)}</b> ${escapeHtml(when || "")} — ${escapeHtml(status)}${escapeHtml(requests)}${items}</li>`;
}

/* Suggested prices from the latest saved scan: only rows that came from an exact verified match. */
export function suggestionsHtml(rows, hosts) {
  const ready = (Array.isArray(rows) ? rows : []).filter(row => row && row.eligible === true && row.target != null);
  if (!ready.length) return `<p class="mpd-help" id="marketScanSuggestions">No suggested price yet. A suggestion needs an exact verified match that clears the recorded cost and minimum margin.</p>`;
  const body = ready.slice(0, 40).map(row => {
    const link = reviewLink(row.url || "", hosts);
    return `<tr><td><b>${escapeHtml(row.title || "")}</b><br><span class="mktnote">${escapeHtml(row.detail || "")}</span></td>
      <td>${escapeHtml(priceText(row.current, "USD"))}</td>
      <td>${link ? `<a class="mkurl" href="${escapeHtml(link)}" target="_blank" rel="noopener noreferrer">${escapeHtml(row.store || "Listing")}</a>` : escapeHtml(row.store || "")}</td>
      <td>${escapeHtml(priceText(row.observed, "USD"))}</td><td><b>${escapeHtml(priceText(row.target, "USD"))}</b></td></tr>`;
  }).join("");
  return `<div class="mkwrap"><table class="mktable" id="marketScanSuggestions"><thead><tr><th>Product</th><th>Our price</th><th>Competitor</th><th>Their price</th><th>Suggested</th></tr></thead><tbody>${body}</tbody></table></div>
    <p class="mpd-help">Suggestions only. Nothing changes until staff edit the price.</p>`;
}

export function scanCardHtml(input) {
  const opts = input || {};
  if (opts.install !== true) {
    return `<section class="mpd-card mpd-scan" id="marketScan" aria-labelledby="marketScanTitle">
      <div class="mpd-cardhead"><h3 id="marketScanTitle">Automatic scans</h3><span class="mpd-chip muted">Not set up on this database</span></div>
      <p class="mpd-help">Twice-a-day scans save competitor prices so this page can show them every morning and afternoon. They need the market pricing tables, which this database does not have yet.</p>
    </section>`;
  }
  const config = opts.config || null;
  const list = config && Array.isArray(config.queries) ? config.queries : [];
  const phones = list.filter(item => item && item.kind !== "accessory").length;
  const accessories = list.length - phones;
  const on = !!config && config.enabled === true && config.mode === "scan_only";
  const status = !config ? "Not readable" : (on ? "On — scan only" : "Off");
  const runs = (Array.isArray(opts.runs) ? opts.runs : []).slice(0, 6);
  const off = opts.dbOk ? "" : " disabled";
  return `<section class="mpd-card mpd-scan" id="marketScan" aria-labelledby="marketScanTitle">
    <div class="mpd-cardhead"><h3 id="marketScanTitle">Automatic scans</h3><span class="mpd-chip ${on ? "ok" : "muted"}" id="marketScanStatus">${escapeHtml(status)}</span></div>
    <p class="mpd-help">Twice a day (about 3 AM and 3 PM Beirut time) the store database reads the six stores in small batches and saves what it finds. It never changes a price: suggestions appear below and in the database tools, and staff decide.</p>
    <div class="mpd-scanrow">
      <p class="mpd-help" id="marketScanList">Scan list: <b>${escapeHtml(String(list.length))}</b> item${list.length === 1 ? "" : "s"} (${escapeHtml(String(phones))} phone model${phones === 1 ? "" : "s"}, ${escapeHtml(String(accessories))} tablet/laptop search${accessories === 1 ? "" : "es"})${config && config.updated_at ? " · updated " + escapeHtml(whenText(config.updated_at)) : ""}.</p>
      <button class="abtn" type="button" id="marketScanUpdate"${off}>Update scan list from current stock</button>
    </div>
    ${runs.length ? `<ul class="mpd-runs" id="marketScanRuns" aria-label="Recent scans">${runs.map(runLine).join("")}</ul>` : `<p class="mpd-help" id="marketScanRuns">No scan has run yet.</p>`}
    ${opts.note ? `<p class="mpd-help" role="status">${escapeHtml(opts.note)}</p>` : ""}
    <h4 class="mpd-subhead">Latest saved results (last 36 hours)</h4>
    ${opts.resultsHtml || `<p class="mpd-help">No saved results from the last 36 hours yet.</p>`}
    <h4 class="mpd-subhead">Suggested prices</h4>
    ${opts.suggestionsHtml || suggestionsHtml([], opts.hosts)}
  </section>`;
}

export const SCAN_CSS = `
#marketRoot .mpd-legacy .stockbar label{display:inline-flex;align-items:center;gap:8px}
#marketRoot .mpd-legacy input:not([type=checkbox]):not([type=radio]),#marketRoot .mpd-legacy textarea{background:#111111;color:var(--ice);border:1px solid var(--line);border-radius:12px;font:600 15px Manrope,sans-serif;padding:0 14px;height:46px;box-sizing:border-box;transition:border-color .15s}
#marketRoot .mpd-legacy input[type=number]{width:140px}
#marketRoot .mpd-legacy select{padding-right:40px;min-width:130px}
#marketRoot .mpd-legacy #marketQ{width:100%;margin-top:6px}
#marketRoot .mpd-legacy textarea{width:100%;height:auto;min-height:96px;padding:12px 14px;font:500 13px/1.5 ui-monospace,SFMono-Regular,Menlo,Consolas,monospace;resize:vertical}
#marketRoot .mpd-legacy input::placeholder,#marketRoot .mpd-legacy textarea::placeholder{color:var(--mist);opacity:.8}
#marketRoot .mpd-legacy input:focus-visible,#marketRoot .mpd-legacy textarea:focus-visible{outline:none;border-color:rgba(255,255,255,.45)}
#marketRoot .mpd-legacy input:disabled,#marketRoot .mpd-legacy textarea:disabled{opacity:.55;cursor:not-allowed}
#marketRoot .mpd-legacy input[type=checkbox]{width:18px;height:18px;accent-color:#f5f5f7;margin:0;flex:none}
@media (max-width:720px){#marketRoot .mpd-legacy input[type=number]{width:100%}}
#marketRoot .mpd-scanrow{display:flex;flex-wrap:wrap;gap:10px 16px;align-items:center;justify-content:space-between}
#marketRoot .mpd-runs{list-style:none;margin:0;padding:0;display:grid;gap:6px}
#marketRoot .mpd-runs li{font-size:12.5px;color:var(--mist);padding:8px 12px;border-radius:12px;border:1px solid var(--line);border-left-width:3px}
#marketRoot .mpd-runs li b{color:var(--ice)}
#marketRoot .mpd-runs li[data-status=ok]{border-left-color:var(--ok)}
#marketRoot .mpd-runs li[data-status=failed]{border-left-color:var(--bad)}
#marketRoot .mpd-runs li[data-status=running]{border-left-color:var(--warn)}
`;
