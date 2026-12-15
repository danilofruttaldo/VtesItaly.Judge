import { test } from "node:test";
import assert from "node:assert/strict";

import {
  SANCTION_ORDER,
  JUDGES_GUIDE_URL,
  JUDGES_GUIDE_RULES,
  JUDGES_GUIDE_RULE_TEXTS,
  norm,
  escapeHtml,
  extractMentionedRules,
  highlightHtml,
  highlightProse,
  itemSlug,
  matchSearch,
  computeFiltered,
  groupByCategory,
  judgesGuideUrl,
  parseReference,
  parseSanction,
  renderRuleHtml,
  validateEntry,
  validateData,
  validateFaqGroup,
  validateFaqData,
  faqSlug,
  matchFaqGroup,
  computeFilteredFaq,
  countFaqs,
} from "../assets/core.mjs";

test("norm lowercases and strips diacritics", () => {
  assert.equal(norm("Gädeke"), "gadeke");
  assert.equal(norm("Éloïse"), "eloise");
  assert.equal(norm("Brujah"), "brujah");
});

test("norm handles null/undefined/empty without throwing", () => {
  assert.equal(norm(null), "");
  assert.equal(norm(undefined), "");
  assert.equal(norm(""), "");
});

test("escapeHtml escapes HTML-dangerous characters", () => {
  assert.equal(escapeHtml("<script>"), "&lt;script&gt;");
  assert.equal(escapeHtml(`"quoted"`), "&quot;quoted&quot;");
  assert.equal(escapeHtml("a & b"), "a &amp; b");
});

const sample = [
  {
    category: "DECK",
    infraction: "BUSTE SEGNATE",
    reference: "3.7",
    sanction: "WARNING",
    description: "",
    example: "",
    philosophy: "",
    correzione: "sostituire",
  },
  {
    category: "DECK",
    infraction: "BUSTE SEGNATE CON SCHEMA",
    reference: "3.7",
    sanction: "STANDINGS ADJUSTMENT",
    description: "",
    example: "",
    philosophy: "",
    correzione: "",
  },
  {
    category: "CONDOTTA IMPROPRIA",
    infraction: "BARARE",
    reference: "4.7",
    sanction: "DISQUALIFICATION",
    description: "alterazione",
    example: "aggiungere pool",
    philosophy: "",
    correzione: "",
  },
  {
    category: "CONDOTTA IMPROPRIA",
    infraction: "AIUTO ESTERNO",
    reference: "",
    sanction: "???",
    description: "",
    example: "",
    philosophy: "",
    correzione: "",
  },
];

test("matchSearch is empty-query permissive", () => {
  assert.equal(matchSearch(sample[0], ""), true);
  assert.equal(matchSearch(sample[0], "   "), true);
});

test("matchSearch matches across infraction, correzione, reference, category", () => {
  assert.equal(matchSearch(sample[0], "buste"), true);
  assert.equal(matchSearch(sample[0], "3.7"), true);
  assert.equal(matchSearch(sample[0], "deck"), true);
  assert.equal(matchSearch(sample[0], "sostituire"), true);
  assert.equal(matchSearch(sample[0], "nonesistente"), false);
});

test("matchSearch matches description, example and correzione fields", () => {
  assert.equal(matchSearch(sample[2], "alterazione"), true); // description
  assert.equal(matchSearch(sample[2], "aggiungere"), true); // example
  assert.equal(matchSearch(sample[0], "sostituire"), true); // correzione
});

test("computeFiltered narrows by search query, full set when query empty", () => {
  // Empty query returns all items.
  assert.equal(computeFiltered(sample, "").length, sample.length);
  // Substring narrows the result.
  const out = computeFiltered(sample, "buste");
  assert.equal(out.length, 2);
  assert.ok(out.every((e) => /buste/i.test(e.infraction ?? "")));
  // No match returns empty.
  assert.equal(computeFiltered(sample, "nonesistente").length, 0);
});

test("groupByCategory preserves insertion order and groups items", () => {
  const groups = groupByCategory(sample);
  const keys = [...groups.keys()];
  assert.deepEqual(keys, ["DECK", "CONDOTTA IMPROPRIA"]);
  const deck = groups.get("DECK");
  const condotta = groups.get("CONDOTTA IMPROPRIA");
  assert.ok(deck && condotta);
  assert.equal(deck.length, 2);
  assert.equal(condotta.length, 2);
});

test("SANCTION_ORDER has the four canonical sanctions of the 2026 guide", () => {
  assert.deepEqual(SANCTION_ORDER, ["CAUTION", "WARNING", "STANDINGS ADJUSTMENT", "DISQUALIFICATION"]);
});

test("judgesGuideUrl builds a Text Fragment URL for known rules", () => {
  const url = judgesGuideUrl("3.7");
  assert.ok(url, "expected non-null URL for known rule");
  assert.ok(url.startsWith(JUDGES_GUIDE_URL + "#:~:text="), `unexpected url: ${url}`);
  // The encoded fragment must contain the section number with its dot separator
  assert.ok(url.includes("3.7."));
  assert.ok(url.includes("Marked%20Cards"));
});

test("judgesGuideUrl returns null for unknown rule numbers", () => {
  assert.equal(judgesGuideUrl("9.9"), null);
  assert.equal(judgesGuideUrl("131"), null, "old three-digit numbers are gone");
  assert.equal(judgesGuideUrl("toString"), null, "prototype keys are not rules");
});

test("JUDGES_GUIDE_RULES has unique section keys and well-formed titles", () => {
  // Catches accidental copy-paste duplicates that would silently break
  // deep-links to the VEKN Judges' Guide. The map is hand-maintained,
  // so a CI-level uniqueness check is cheaper than a post-mortem.
  const entries = Object.entries(JUDGES_GUIDE_RULES);
  assert.ok(entries.length > 0, "rules map must not be empty");
  const numbers = entries.map(([k]) => k);
  for (const n of numbers) {
    assert.match(n, /^[2-4]\.\d{1,2}(\.\d)?$/, `rule key ${n} must be a section number of chapters 2-4`);
  }
  // Sets de-duplicate by definition; comparing sizes flags a duplicate key
  // even though Object.entries would have already collapsed plain duplicates.
  assert.equal(new Set(numbers).size, numbers.length, "duplicate rule numbers detected");
  // Each title must start with the same number followed by ". " so the
  // Text Fragment URL anchors against a unique heading.
  for (const [k, title] of entries) {
    assert.ok(typeof title === "string" && title.length > 0, `title for ${k} must be non-empty`);
    assert.ok(title.startsWith(`${k}.`), `title for ${k} must start with "${k}."; got ${JSON.stringify(title)}`);
  }
});

test("parseReference handles empty / placeholder cells", () => {
  assert.deepEqual(parseReference(""), []);
  assert.deepEqual(parseReference("///"), []);
  assert.deepEqual(parseReference(null), []);
  assert.deepEqual(parseReference(undefined), []);
  assert.deepEqual(parseReference("   "), []);
});

test("parseReference parses a single rule number", () => {
  const out = parseReference("3.1.2");
  assert.equal(out.length, 1);
  const r = out[0];
  assert.ok(r && r.url && r.title);
  assert.equal(r.number, "3.1.2");
  assert.ok(r.url.includes("3.1.2."));
  assert.ok(r.title.startsWith("3.1.2."));
});

test("parseReference parses a pair like '3.3 - 4.6' as two anchor numbers", () => {
  const out = parseReference("3.3 - 4.6");
  assert.equal(out.length, 2);
  const [a, b] = out;
  assert.ok(a && b && a.url && b.url);
  assert.equal(a.number, "3.3");
  assert.equal(b.number, "4.6");
  assert.ok(a.url.includes("Slow%20Play"));
  assert.ok(b.url.includes("Stalling"));
});

test("parseReference returns null url for unknown numbers", () => {
  const out = parseReference("9.9");
  assert.equal(out.length, 1);
  assert.equal(out[0].number, "9.9");
  assert.equal(out[0].url, null);
  assert.equal(out[0].title, null);
});

test("parseSanction recognises canonical single sanctions", () => {
  const out = parseSanction("CAUTION");
  assert.equal(out.kind, "single");
  assert.deepEqual(out.sanctions, ["CAUTION"]);
  assert.equal(out.description, "");
});

test("parseSanction expands multi-sanction range to all intermediate steps", () => {
  // Two-endpoint form is shorthand for a severity range: the parser
  // expands it so the judge sees every intermediate sanction (not just
  // the bookends) as a possible outcome.
  const out = parseSanction("CAUTION - STANDINGS ADJUSTMENT");
  assert.equal(out.kind, "multi");
  assert.deepEqual(out.sanctions, ["CAUTION", "WARNING", "STANDINGS ADJUSTMENT"]);

  const range = parseSanction("WARNING - DISQUALIFICATION");
  assert.deepEqual(range.sanctions, ["WARNING", "STANDINGS ADJUSTMENT", "DISQUALIFICATION"]);

  const adjacent = parseSanction("CAUTION - WARNING");
  assert.deepEqual(adjacent.sanctions, ["CAUTION", "WARNING"]);
});

test("parseSanction maps placeholders to localised descriptions", () => {
  assert.equal(parseSanction("///").description, "Nessuna");
  assert.equal(parseSanction("???").description, "Da definire");
  assert.equal(parseSanction("").description, "Da definire");
  for (const v of ["///", "???", ""]) {
    assert.equal(parseSanction(v).kind, "placeholder");
    assert.deepEqual(parseSanction(v).sanctions, []);
  }
});

test("parseSanction surfaces unknown values as placeholder description", () => {
  const out = parseSanction("MAGIC");
  assert.equal(out.kind, "placeholder");
  assert.equal(out.description, "MAGIC");
  assert.deepEqual(out.sanctions, []);
});

test("parseSanction tolerates whitespace around the separator", () => {
  const out = parseSanction("CAUTION  -  STANDINGS ADJUSTMENT");
  assert.equal(out.kind, "multi");
  // Whitespace-tolerant parsing still expands the range.
  assert.deepEqual(out.sanctions, ["CAUTION", "WARNING", "STANDINGS ADJUSTMENT"]);
});

test("highlightHtml escapes plain text when query is empty", () => {
  assert.equal(highlightHtml("<b>x</b>", ""), "&lt;b&gt;x&lt;/b&gt;");
  assert.equal(highlightHtml("a & b", null), "a &amp; b");
});

test("highlightHtml wraps matches in <mark> and escapes the rest", () => {
  assert.equal(highlightHtml("Slow play", "play"), "Slow <mark>play</mark>");
  assert.equal(highlightHtml("a & b", "&"), "a <mark>&amp;</mark> b");
});

test("highlightHtml matches accent- and case-insensitively", () => {
  // search "perche" should highlight "perché" preserving original glyph
  assert.equal(highlightHtml("perché ora", "perche"), "<mark>perché</mark> ora");
  assert.equal(highlightHtml("PIÙ tempo", "piu"), "<mark>PIÙ</mark> tempo");
});

test("highlightHtml handles multiple, non-overlapping matches", () => {
  assert.equal(highlightHtml("più o meno più", "più"), "<mark>più</mark> o meno <mark>più</mark>");
});

test("highlightHtml returns escaped text when no match", () => {
  assert.equal(highlightHtml("ciao <mondo>", "xyz"), "ciao &lt;mondo&gt;");
});

test("highlightHtml: long query that is a substring of a longer phrase", () => {
  // Real-world case: searching "STANDINGS" against a sanction like
  // "STANDINGS ADJUSTMENT" must mark the full query once, not overlap or
  // skip the trailing token.
  assert.equal(highlightHtml("STANDINGS ADJUSTMENT", "STANDINGS"), "<mark>STANDINGS</mark> ADJUSTMENT");
});

test("highlightHtml: overlapping candidate matches collapse to non-overlapping spans", () => {
  // "aaa" inside "aaaaa" could theoretically produce 3 overlapping hits;
  // findNormalisedRanges advances past each match so we get 1 non-overlapping
  // hit covering positions 0-2 and the trailing "aa" stays plain.
  assert.equal(highlightHtml("aaaaa", "aaa"), "<mark>aaa</mark>aa");
});

test("highlightHtml: accent-folded long query spanning multiple words", () => {
  // Diacritic-folded query must match across a phrase boundary without
  // duplicating <mark> or splitting on the space.
  assert.equal(highlightHtml("perché ora più tardi", "perche ora piu"), "<mark>perché ora più</mark> tardi");
});

test("highlightHtml: query longer than source returns escaped source", () => {
  assert.equal(highlightHtml("brief", "much longer query"), "brief");
});

test("extractMentionedRules collects in-prose rule numbers, dedup vs reference", () => {
  const item = {
    category: "Deck",
    infraction: "Buste segnate (con schema)",
    reference: "3.7",
    sanction: "STANDINGS ADJUSTMENT",
    description: "Schema riconoscibile dal retro. Vedi 4.7. Cheating; vedi anche VEKN 3.1.2.",
    example: "Tutte le master segnate; cripta distinguibile.",
    philosophy: "VEKN 3.7 base; se intenzionale → 4.7.",
    correzione: "Sostituire le buste; in caso di intent applicare 4.7, oppure 4.12.",
  };
  const out = extractMentionedRules(item);
  // 3.7 is the canonical reference → not duplicated; 4.7 is mentioned in
  // multiple fields → returned once. Sorted numerically (4.7 < 4.12).
  assert.deepEqual(
    out.map((r) => r.number),
    ["3.1.2", "4.7", "4.12"],
  );
  const r = out[1];
  assert.ok(r && r.url);
  assert.ok(r.url.includes("4.7."));
});

test("extractMentionedRules ignores numbers not in the rules map", () => {
  const item = {
    category: "X",
    infraction: "Y",
    reference: "",
    sanction: "",
    description: "Una mano da 7 carte; cripta da 12; libreria 90; torneo del 15.05.2026; versione 1.1.3; sezione 3.1.",
    example: "",
    philosophy: "",
    correzione: "",
  };
  // Plain numbers, dates and dotted numbers outside the rules map are ignored.
  assert.deepEqual(extractMentionedRules(item), []);
});

test("extractMentionedRules handles null/missing fields without throwing", () => {
  assert.deepEqual(extractMentionedRules(null), []);
  assert.deepEqual(extractMentionedRules(undefined), []);
  assert.deepEqual(extractMentionedRules({}), []);
});

test("highlightProse linkifies known rule numbers in prose", () => {
  const out = highlightProse("Vedi 4.7. Cheating per dettagli.", "");
  // Inline citations are <button data-rule="N"> so they trigger the
  // local modal instead of attempting an external Text Fragment scroll.
  assert.match(out, /<button[^>]*class="rule-mention"[^>]*data-rule="4.7"[^>]*>4.7<\/button>/);
  assert.ok(out.includes("Vedi "));
  assert.ok(out.includes(". Cheating per dettagli."));
});

test("highlightProse leaves non-rule numbers as plain text", () => {
  const out = highlightProse("Mano 7, libreria 90, anno 2026, data 4.7.2026, punti 3,5.", "");
  assert.equal(out, "Mano 7, libreria 90, anno 2026, data 4.7.2026, punti 3,5.");
});

test("highlightProse marks query AND linkifies rule on overlap", () => {
  // Query "4.7" overlaps the rule citation: both decorations apply.
  const out = highlightProse("Regola 4.7 nel testo.", "4.7");
  assert.match(out, /<button[^>]*class="rule-mention"[^>]*data-rule="4.7"[^>]*>(<mark>4.7<\/mark>|4.7)<\/button>/);
  assert.ok(out.includes("<mark>"), "mark should appear somewhere");
});

test("highlightProse escapes HTML and still linkifies", () => {
  const out = highlightProse("<script> 4.12 </script>", "");
  assert.ok(out.startsWith("&lt;script&gt;"));
  assert.match(out, /<button[^>]*class="rule-mention"[^>]*data-rule="4.12"[^>]*>4.12<\/button>/);
});

test("highlightProse handles empty / null inputs", () => {
  assert.equal(highlightProse("", "anything"), "");
  assert.equal(highlightProse(null, "x"), "");
  assert.equal(highlightProse(undefined, "x"), "");
});

test("JUDGES_GUIDE_RULE_TEXTS covers every rule in JUDGES_GUIDE_RULES", () => {
  // The chip/inline UI relies on the local modal for every actionable
  // rule; if a rule is in the index map but missing a verbatim text,
  // the chip would render as a dead button. Catch that gap at CI time.
  for (const k of Object.keys(JUDGES_GUIDE_RULES)) {
    const rule = JUDGES_GUIDE_RULE_TEXTS[k];
    assert.ok(rule, `missing rule text for ${k}`);
    assert.ok(rule.heading.startsWith(`${k}.`), `heading for ${k} must start with "${k}."`);
    assert.ok(rule.intro, `rule ${k} must have an intro`);
    assert.ok(rule.penalty, `rule ${k} must have a penalty`);
  }
});

test("renderRuleHtml emits structured sections for a known rule", () => {
  const out = renderRuleHtml("2.2");
  assert.ok(out, "should return non-null for a known rule");
  assert.match(out, /<section class="rule-section rule-section-intro">/);
  assert.match(out, /<section class="rule-section rule-section-penalty"><h3>Penalty<\/h3>/);
  assert.match(out, /<strong>Caution<\/strong>/, "**Caution** must be promoted to <strong>");
});

test("renderRuleHtml emits an examples list when provided", () => {
  const out = renderRuleHtml("3.7");
  assert.ok(out);
  assert.match(out, /<section class="rule-section rule-section-examples"><h3>Examples<\/h3><ul><li>/);
});

test("renderRuleHtml renders bullet lines as <ul>", () => {
  const out = renderRuleHtml("3.1.1");
  assert.ok(out);
  assert.match(out, /<ul><li>The list contains fewer cards than the format minimum/);
});

test("renderRuleHtml escapes HTML in source text", () => {
  // The rule data is plain text but we still defend against future edits
  // that might accidentally include raw HTML (or malicious paste).
  const out = renderRuleHtml("2.2");
  assert.ok(out && !out.includes("<script>"), "must not pass through raw <script>");
});

test("renderRuleHtml returns null for an unknown rule number", () => {
  assert.equal(renderRuleHtml("9.9"), null);
  assert.equal(renderRuleHtml("131"), null);
});

test("validateEntry accepts a canonical entry", () => {
  const r = validateEntry({
    category: "Deck",
    infraction: "Buste segnate",
    reference: "3.7",
    sanction: "CAUTION",
    description: "ok",
    example: "una sleeve graffiata",
    philosophy: "",
    correzione: "",
  });
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test("validateEntry rejects non-objects", () => {
  for (const v of [null, undefined, "x", 1, [], true]) {
    const r = validateEntry(v);
    assert.equal(r.ok, false);
    assert.ok(r.errors.length > 0);
  }
});

test("validateEntry flags missing, extra and non-string fields", () => {
  const r = validateEntry({ category: "X", infraction: "Y", reference: "3.7", sanction: "CAUTION" });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("description")));
  assert.ok(r.errors.some((e) => e.includes("example")));
  assert.ok(r.errors.some((e) => e.includes("correzione")));

  const r2 = validateEntry({
    category: "X",
    infraction: "Y",
    reference: "3.7",
    sanction: "CAUTION",
    description: "",
    example: "",
    philosophy: "",
    correzione: "",
    notes: "extra",
  });
  assert.equal(r2.ok, false);
  assert.ok(r2.errors.some((e) => e.includes("unknown field: notes")));

  const r3 = validateEntry({
    category: "X",
    infraction: "Y",
    reference: "3.7",
    sanction: "CAUTION",
    description: 42,
    example: "",
    philosophy: "",
    correzione: "",
  });
  assert.equal(r3.ok, false);
  assert.ok(r3.errors.some((e) => e.includes('"description"') && e.includes("not a string")));
});

test("validateEntry rejects empty category or infraction", () => {
  const r = validateEntry({
    category: "",
    infraction: "",
    reference: "",
    sanction: "",
    description: "",
    example: "",
    philosophy: "",
    correzione: "",
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("category is empty")));
  assert.ok(r.errors.some((e) => e.includes("infraction is empty")));
});

test("validateEntry rejects malformed reference and unknown sanction", () => {
  const r = validateEntry({
    category: "X",
    infraction: "Y",
    reference: "foo",
    sanction: "MEGA LOSS",
    description: "",
    example: "",
    philosophy: "",
    correzione: "",
  });
  assert.equal(r.ok, false);
  assert.ok(r.errors.some((e) => e.includes("reference")));
  assert.ok(r.errors.some((e) => e.includes("sanction")));
});

test("validateEntry accepts canonical placeholder and range forms", () => {
  for (const ref of ["", "///", "3.7", "3.1.2", "4.12", "3.3 - 4.6", "3.3  -  4.6"]) {
    const r = validateEntry({
      category: "X",
      infraction: "Y",
      reference: ref,
      sanction: "",
      description: "",
      example: "",
      philosophy: "",
      correzione: "",
    });
    assert.equal(r.ok, true, `ref ${JSON.stringify(ref)} should pass: ${r.errors.join(", ")}`);
  }
  for (const s of ["", "???", "///", "CAUTION", "STANDINGS ADJUSTMENT", "WARNING - DISQUALIFICATION"]) {
    const r = validateEntry({
      category: "X",
      infraction: "Y",
      reference: "",
      sanction: s,
      description: "",
      example: "",
      philosophy: "",
      correzione: "",
    });
    assert.equal(r.ok, true, `sanction ${JSON.stringify(s)} should pass: ${r.errors.join(", ")}`);
  }
});

test("validateData splits valid entries from issues without throwing", () => {
  const { entries, issues } = validateData([
    {
      category: "A",
      infraction: "B",
      reference: "",
      sanction: "",
      description: "",
      example: "",
      philosophy: "",
      correzione: "",
    },
    {
      category: "",
      infraction: "",
      reference: "x",
      sanction: "",
      description: "",
      example: "",
      philosophy: "",
      correzione: "",
    },
    "not an object",
  ]);
  assert.equal(entries.length, 1);
  assert.equal(issues.length, 2);
  assert.deepEqual(
    issues.map((i) => i.index),
    [1, 2],
  );
});

test("validateData rejects a non-array payload", () => {
  const r = validateData({ items: [] });
  assert.equal(r.entries.length, 0);
  assert.equal(r.issues.length, 1);
  assert.equal(r.issues[0].index, -1);
});

test("itemSlug derives a stable url-safe identifier", () => {
  const a = itemSlug({ category: "Condotta impropria", infraction: "Slow play" });
  assert.equal(a, "condotta-impropria-slow-play");
  // Apostrophes, accents and punctuation collapse to single dashes
  const b = itemSlug({ category: "Errori utilizzo carte", infraction: "Errore nell'utilizzo dell'effetto" });
  assert.equal(b, "errori-utilizzo-carte-errore-nell-utilizzo-dell-effetto");
  // Empty-ish input falls back to a non-empty slug
  assert.equal(itemSlug({}), "item");
});

/* ---------- FAQ helpers (card-centric model) ---------- */

const FAQ_GROUP = {
  title: "Magic of the Smith",
  faqs: [{ question: "Conta come equip?", answer: "No." }],
};

test("validateFaqGroup accepts a minimal well-formed group", () => {
  const r = validateFaqGroup(FAQ_GROUP);
  assert.equal(r.ok, true);
  assert.deepEqual(r.errors, []);
});

test("validateFaqGroup requires a non-empty title and at least one faq", () => {
  assert.equal(validateFaqGroup({ title: "", faqs: [{ question: "Q", answer: "A" }] }).ok, false);
  assert.equal(validateFaqGroup({ title: "X" }).ok, false, "missing faqs");
  assert.equal(validateFaqGroup({ title: "X", faqs: [] }).ok, false, "empty faqs");
  // Each faq needs a non-empty question and answer
  const badQa = validateFaqGroup({ title: "X", faqs: [{ question: "Q", answer: "" }] });
  assert.equal(badQa.ok, false);
  assert.ok(badQa.errors.some((e) => /faqs\[0\] field "answer" is empty/.test(e)));
  // Unknown faq field flagged
  const extraQa = validateFaqGroup({ title: "X", faqs: [{ question: "Q", answer: "A", note: "n" }] });
  assert.ok(extraQa.errors.some((e) => /faqs\[0\] unknown field: note/.test(e)));
  // Non-object
  assert.equal(validateFaqGroup("nope").ok, false);
  assert.equal(validateFaqGroup(null).ok, false);
  assert.equal(validateFaqGroup(["a"]).ok, false);
  // Unknown group field flagged
  assert.ok(validateFaqGroup({ ...FAQ_GROUP, category: "x" }).errors.some((e) => /unknown field: category/.test(e)));
});

test("validateFaqGroup validates optional image/text/url and the URL schemes", () => {
  // Local image path + https url + card text all accepted
  assert.equal(
    validateFaqGroup({
      ...FAQ_GROUP,
      image: "./assets/cards/magic-of-the-smith.jpg",
      text: "+1 stealth action.",
      url: "https://vdb.im/cards/101143",
    }).ok,
    true,
  );
  // https image also accepted
  assert.equal(validateFaqGroup({ ...FAQ_GROUP, image: "https://static.krcg.org/card/x.jpg" }).ok, true);
  // image with a foreign scheme rejected (lands in src)
  const badImg = validateFaqGroup({ ...FAQ_GROUP, image: "javascript:alert(1)" });
  assert.equal(badImg.ok, false);
  assert.ok(badImg.errors.some((e) => /image .* must be a relative path or https/.test(e)));
  // non-https vdb url rejected
  const badUrl = validateFaqGroup({ ...FAQ_GROUP, url: "http://vdb.im/x" });
  assert.equal(badUrl.ok, false);
  assert.ok(badUrl.errors.some((e) => /url .* is not an https URL/.test(e)));
  // optional rulingsUrl (KRCG) accepted when https, rejected otherwise
  assert.equal(validateFaqGroup({ ...FAQ_GROUP, rulingsUrl: "https://rulings.krcg.org/index.html?uid=1" }).ok, true);
  const badRulingsUrl = validateFaqGroup({ ...FAQ_GROUP, rulingsUrl: "http://x" });
  assert.equal(badRulingsUrl.ok, false);
  assert.ok(badRulingsUrl.errors.some((e) => /rulingsUrl .* is not an https URL/.test(e)));
});

test("validateFaqGroup validates the optional rulings array", () => {
  assert.equal(
    validateFaqGroup({
      ...FAQ_GROUP,
      rulings: [{ text: "Chosen upon resolution.", source: "VEKN forum", url: "https://vekn.net/x" }],
    }).ok,
    true,
  );
  assert.equal(validateFaqGroup({ ...FAQ_GROUP, rulings: "nope" }).ok, false);
  const missing = validateFaqGroup({ ...FAQ_GROUP, rulings: [{ text: "t", source: "s" }] });
  assert.ok(missing.errors.some((e) => /rulings\[0\] missing field: url/.test(e)));
  const badUrl = validateFaqGroup({ ...FAQ_GROUP, rulings: [{ text: "t", source: "s", url: "http://x" }] });
  assert.ok(badUrl.errors.some((e) => /rulings\[0\] url .* is not an https URL/.test(e)));
  const extra = validateFaqGroup({ ...FAQ_GROUP, rulings: [{ text: "t", source: "s", url: "https://x", note: "n" }] });
  assert.ok(extra.errors.some((e) => /rulings\[0\] unknown field: note/.test(e)));
});

test("validateFaqData drops invalid groups and reports their indices", () => {
  const { groups, issues } = validateFaqData([
    { title: "A", faqs: [{ question: "Q1", answer: "A1" }] },
    { title: "", faqs: [{ question: "Q2", answer: "A2" }] },
    "not an object",
  ]);
  assert.equal(groups.length, 1);
  assert.equal(issues.length, 2);
  assert.deepEqual(
    issues.map((i) => i.index),
    [1, 2],
  );
});

test("validateFaqData rejects a non-array payload", () => {
  const r = validateFaqData({ faq: [] });
  assert.equal(r.groups.length, 0);
  assert.equal(r.issues.length, 1);
  assert.equal(r.issues[0].index, -1);
});

test("faqSlug derives a stable url-safe identifier from title + question", () => {
  const s = faqSlug("Magic of the Smith", "Conta come una normale azione di equip?");
  assert.equal(s, "magic-of-the-smith-conta-come-una-normale-azione-di-equip");
  assert.equal(faqSlug("", ""), "faq");
});

test("matchFaqGroup matches title, card text, rulings and faqs accent-insensitively", () => {
  const g = {
    title: "Magic of the Smith",
    text: "Search your library for an equipment card.",
    rulings: [{ text: "Chosen upon resolution.", source: "VEKN forum", url: "https://vekn.net/x" }],
    faqs: [{ question: "È un equip normale?", answer: "No, è un'azione distinta." }],
  };
  assert.equal(matchFaqGroup(g, ""), true, "empty query matches everything");
  assert.equal(matchFaqGroup(g, "smith"), true, "matches title");
  assert.equal(matchFaqGroup(g, "equipment"), true, "matches card text");
  assert.equal(matchFaqGroup(g, "resolution"), true, "matches ruling");
  assert.equal(matchFaqGroup(g, "distinta"), true, "matches answer");
  assert.equal(matchFaqGroup(g, "diablerie"), false, "no false positive");
});

test("computeFilteredFaq filters groups and countFaqs sums questions", () => {
  const groups = [
    {
      title: "Magic of the Smith",
      faqs: [
        { question: "q1", answer: "a1" },
        { question: "q2", answer: "a2" },
      ],
    },
    { title: "Torpor", faqs: [{ question: "Può bloccare?", answer: "No." }] },
  ];
  assert.equal(computeFilteredFaq(groups, "").length, 2);
  assert.equal(computeFilteredFaq(groups, "torpor").length, 1);
  assert.equal(countFaqs(groups), 3);
  assert.equal(countFaqs(computeFilteredFaq(groups, "smith")), 2);
});
