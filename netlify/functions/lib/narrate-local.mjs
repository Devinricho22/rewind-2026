// Deterministic local narrative generator.
//
// Used as the fallback when the AI Gateway model call fails (or is not
// configured, e.g. local smoke tests). It is fully data-driven — no
// randomness — and writes a warm, specific narrative plus superlatives
// from the recap's own entries and stats, so a REWIND page never ships
// without its story.

import { MONTH_NAMES } from "./stats.mjs";

const CATEGORY_FLAVOR = {
  work: { noun: "the grind", line: "your career kept levelling up" },
  love: { noun: "the heart", line: "your heart was busy in the best way" },
  health: { noun: "the body", line: "you actually took care of yourself" },
  fun: { noun: "the joy", line: "you remembered life is supposed to be fun" },
  money: { noun: "the bag", line: "the numbers moved in the right direction" },
  learning: { noun: "the brain", line: "your curiosity refused to sit still" },
  life: { noun: "real life", line: "the everyday stuff quietly became the story" },
};

function quote(text, max = 90) {
  let t = String(text).trim();
  if (t.endsWith(".")) t = t.slice(0, -1); // avoid `".` when a sentence follows the quote
  return t.length > max ? `“${t.slice(0, max - 1)}…”` : `“${t}”`;
}

function firstName(displayName) {
  return String(displayName || "Friend").trim().split(/\s+/)[0] || "Friend";
}

export function generateLocalNarrative(recap, entries, stats) {
  const name = firstName(recap.display_name);
  const theme = (recap.theme_word || "").trim();
  const flavor = CATEGORY_FLAVOR[stats.dominantCategory] || CATEGORY_FLAVOR.life;

  const busiestEntries = stats.busiestMonth
    ? entries.filter((e) => e.month === stats.busiestMonth)
    : [];
  const busiestQuote = busiestEntries.length
    ? quote(busiestEntries[busiestEntries.length - 1].text)
    : null;

  const longestEntry = entries.reduce(
    (best, e) => (e.text.length > (best?.text.length || 0) ? e : best),
    null,
  );

  // ---- Narrative (3 short paragraphs) ----
  const p1 =
    `If 2026 had a title for ${name}, it might just be ${theme ? `“${theme}.”` : "“the year it all moved.”"} ` +
    `Across ${stats.monthsActive} active month${stats.monthsActive === 1 ? "" : "s"}, ${name} collected ` +
    `${stats.totalMoments} moment${stats.totalMoments === 1 ? "" : "s"} worth remembering — and the thread running ` +
    `through all of them was ${flavor.noun}: ${flavor.line}.`;

  const p2 = stats.busiestMonth
    ? `${stats.busiestMonthName} was the peak — ${stats.busiestMonthCount} highlight${stats.busiestMonthCount === 1 ? "" : "s"} in a single month` +
      (busiestQuote ? `, including ${busiestQuote}.` : ".") +
      (stats.longestStreak >= 2
        ? ` And it wasn't a one-off: from ${stats.longestStreakStartName}, ${name} strung together a ${stats.longestStreak}-month streak of months worth writing down.`
        : "")
    : `${name} kept the year light on paper but heavy on living.`;

  const categoriesUsed = Object.keys(stats.byCategory).length;
  const p3 =
    `By the numbers, ${stats.dominantCategory} led the year with ${stats.dominantCategoryCount} moment${stats.dominantCategoryCount === 1 ? "" : "s"}` +
    (categoriesUsed > 1 ? `, across ${categoriesUsed} different corners of life.` : ".") +
    (longestEntry ? ` The moment that says it all? ${quote(longestEntry.text, 110)} — filed under ${MONTH_NAMES[longestEntry.month - 1]}.` : "") +
    ` That's a wrap on 2026, ${name}. Roll on 2027.`;

  const narrative = [p1, p2, p3].join("\n\n");

  // ---- Superlatives (3–4) ----
  const superlatives = [];

  if (stats.busiestMonth) {
    superlatives.push({
      title: "The Plot-Twist Month",
      detail:
        `${stats.busiestMonthName} — ${stats.busiestMonthCount} highlight${stats.busiestMonthCount === 1 ? "" : "s"}, more than any other month.` +
        (busiestQuote ? ` Peak moment: ${busiestQuote}` : ""),
    });
  }

  if (stats.dominantCategory) {
    superlatives.push({
      title: "Main Character Energy",
      detail:
        `${stats.dominantCategory[0].toUpperCase() + stats.dominantCategory.slice(1)} owned ${name}'s 2026 — ` +
        `${stats.dominantCategoryCount} of ${stats.totalMoments} moments. ${flavor.line[0].toUpperCase() + flavor.line.slice(1)}.`,
    });
  }

  if (stats.longestStreak >= 2) {
    superlatives.push({
      title: "The Unbroken Streak",
      detail:
        `${stats.longestStreak} months in a row with something worth remembering, starting in ${stats.longestStreakStartName}. Consistency looks good on ${name}.`,
    });
  }

  if (longestEntry) {
    superlatives.push({
      title: "Most Quotable Moment",
      detail: `${quote(longestEntry.text, 120)} — ${MONTH_NAMES[longestEntry.month - 1]}, filed under ${longestEntry.category}.`,
    });
  }

  return { narrative, superlatives };
}
