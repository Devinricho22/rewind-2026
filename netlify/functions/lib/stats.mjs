// Server-side statistics for a recap, computed from its entries.

export const MONTH_NAMES = [
  "January", "February", "March", "April", "May", "June",
  "July", "August", "September", "October", "November", "December",
];

export const CATEGORIES = [
  "work", "love", "health", "fun", "money", "learning", "life",
];

export function computeStats(entries) {
  const totalMoments = entries.length;

  const byMonth = new Map(); // month -> count
  const byCategory = new Map(); // category -> count
  for (const e of entries) {
    byMonth.set(e.month, (byMonth.get(e.month) || 0) + 1);
    byCategory.set(e.category, (byCategory.get(e.category) || 0) + 1);
  }

  // Busiest month: most entries; ties break to the earliest month.
  let busiestMonth = null;
  let busiestCount = 0;
  for (let m = 1; m <= 12; m++) {
    const c = byMonth.get(m) || 0;
    if (c > busiestCount) {
      busiestCount = c;
      busiestMonth = m;
    }
  }

  // Dominant category: most entries; ties break alphabetically for stability.
  let dominantCategory = null;
  let dominantCount = 0;
  for (const cat of [...byCategory.keys()].sort()) {
    const c = byCategory.get(cat);
    if (c > dominantCount) {
      dominantCount = c;
      dominantCategory = cat;
    }
  }

  // Longest active streak: longest run of consecutive months with >= 1 entry.
  let longestStreak = 0;
  let streakStart = null;
  let run = 0;
  let runStart = null;
  for (let m = 1; m <= 12; m++) {
    if (byMonth.has(m)) {
      if (run === 0) runStart = m;
      run++;
      if (run > longestStreak) {
        longestStreak = run;
        streakStart = runStart;
      }
    } else {
      run = 0;
      runStart = null;
    }
  }

  return {
    totalMoments,
    monthsActive: byMonth.size,
    busiestMonth,
    busiestMonthName: busiestMonth ? MONTH_NAMES[busiestMonth - 1] : null,
    busiestMonthCount: busiestCount,
    dominantCategory,
    dominantCategoryCount: dominantCount,
    longestStreak,
    longestStreakStart: streakStart,
    longestStreakStartName: streakStart ? MONTH_NAMES[streakStart - 1] : null,
    byMonth: Object.fromEntries([...byMonth.entries()].sort((a, b) => a[0] - b[0])),
    byCategory: Object.fromEntries(byCategory),
  };
}
