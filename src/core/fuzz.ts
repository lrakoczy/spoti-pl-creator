/**
 * Fuzzy string scores with the semantics of Python's rapidfuzz 3 (ratio, partial_ratio, token_sort_ratio,
 * token_set_ratio), which the matching thresholds were tuned with: no default processor, Indel-based ratio.
 * Strings are compared as arrays of code points, like Python's str.
 */

const cp = (s: string): string[] => Array.from(s);

/** Length of the longest common subsequence (classic DP, two rows). */
function lcsLength(a: string[], b: string[]): number {
  if (!a.length || !b.length) return 0;
  if (a.length < b.length) [a, b] = [b, a];
  let prev = new Int32Array(b.length + 1);
  let cur = new Int32Array(b.length + 1);
  for (let i = 1; i <= a.length; i++) {
    const ai = a[i - 1];
    for (let j = 1; j <= b.length; j++) {
      cur[j] = ai === b[j - 1] ? prev[j - 1] + 1 : Math.max(prev[j], cur[j - 1]);
    }
    [prev, cur] = [cur, prev];
  }
  return prev[b.length];
}

function normDistance(dist: number, lensum: number, cutoff = 0): number {
  const score = lensum ? 100 - (100 * dist) / lensum : 100;
  return score >= cutoff ? score : 0;
}

function ratioCp(a: string[], b: string[], cutoff = 0): number {
  const lensum = a.length + b.length;
  return normDistance(lensum - 2 * lcsLength(a, b), lensum, cutoff);
}

/** fuzz.ratio: normalized Indel similarity, 0-100. */
export function ratio(a: string, b: string, cutoff = 0): number {
  return ratioCp(cp(a), cp(b), cutoff);
}

/** Python's str.split(): split on runs of whitespace, no empty tokens. */
const splitTokens = (s: string): string[] => s.split(/\s+/u).filter(Boolean);
const byCodePoint = (x: string, y: string) => (x < y ? -1 : x > y ? 1 : 0);
const sortedJoin = (tokens: Iterable<string>) => [...tokens].sort(byCodePoint).join(" ");

/** fuzz.token_sort_ratio */
export function tokenSortRatio(a: string, b: string, cutoff = 0): number {
  return ratio(sortedJoin(splitTokens(a)), sortedJoin(splitTokens(b)), cutoff);
}

/** fuzz.token_set_ratio */
export function tokenSetRatio(a: string, b: string, cutoff = 0): number {
  const ta = new Set(splitTokens(a));
  const tb = new Set(splitTokens(b));
  if (!ta.size || !tb.size) return 0;
  const intersect = [...ta].filter((t) => tb.has(t));
  const diffAb = [...ta].filter((t) => !tb.has(t));
  const diffBa = [...tb].filter((t) => !ta.has(t));
  if (intersect.length && (!diffAb.length || !diffBa.length)) return 100;

  const diffAbJoined = cp(sortedJoin(diffAb));
  const diffBaJoined = cp(sortedJoin(diffBa));
  const abLen = diffAbJoined.length;
  const baLen = diffBaJoined.length;
  const sectLen = cp(intersect.join(" ")).length;
  const sep = sectLen !== 0 ? 1 : 0;
  const sectAbLen = sectLen + sep + abLen;
  const sectBaLen = sectLen + sep + baLen;

  const dist = abLen + baLen - 2 * lcsLength(diffAbJoined, diffBaJoined);
  const result = normDistance(dist, sectAbLen + sectBaLen, cutoff);
  if (!sectLen) return result;
  const sectAbRatio = normDistance(sep + abLen, sectLen + sectAbLen, cutoff);
  const sectBaRatio = normDistance(sep + baLen, sectLen + sectBaLen, cutoff);
  return Math.max(result, sectAbRatio, sectBaRatio);
}

/**
 * fuzz.partial_ratio: best ratio of the shorter string against any window of the longer one.
 * Checks every alignment (rapidfuzz does this for needles up to 64 characters; for longer ones it
 * checks only some alignments, so this version can score a long needle slightly higher).
 * Full-length windows are pre-filtered by a character-histogram lower bound of the Indel distance,
 * so a 120-character quote against a 40 000-character article stays fast.
 */
export function partialRatio(a: string, b: string, cutoff = 0): number {
  let s1 = cp(a);
  let s2 = cp(b);
  if (s1.length > s2.length) [s1, s2] = [s2, s1];
  const len1 = s1.length;
  const len2 = s2.length;
  if (!len1) return len2 ? 0 : 100; // rapidfuzz: empty needle → 0 (100 only if both are empty)

  const chars = new Set(s1);
  let best = 0;
  const consider = (window: string[]) => {
    const r = ratioCp(s1, window, Math.max(cutoff, best));
    if (r > best) best = r;
  };

  // windows cut off by the start of s2
  for (let i = 1; i < len1 && best < 100; i++) if (chars.has(s2[i - 1])) consider(s2.slice(0, i));

  // full-length windows, with an O(1)-per-step histogram filter
  const maxDist = Math.floor((1 - Math.max(cutoff, 1e-9) / 100) * 2 * len1 + 1e-9);
  const diff = new Map<string, number>(); // count in s1 minus count in the window
  for (const c of s1) diff.set(c, (diff.get(c) ?? 0) + 1);
  let l1 = len1;
  const bump = (c: string, d: number) => {
    const old = diff.get(c) ?? 0;
    const nv = old + d;
    l1 += Math.abs(nv) - Math.abs(old);
    diff.set(c, nv);
  };
  for (let k = 0; k < len1; k++) bump(s2[k], -1);
  for (let i = 0; i + len1 <= len2 && best < 100; i++) {
    if (i > 0) {
      bump(s2[i - 1], +1);
      bump(s2[i + len1 - 1], -1);
    }
    const bestDist = Math.floor((1 - best / 100) * 2 * len1 + 1e-9);
    if (l1 <= Math.min(maxDist, bestDist) && chars.has(s2[i + len1 - 1])) consider(s2.slice(i, i + len1));
  }

  // windows cut off by the end of s2
  for (let i = len2 - len1 + 1; i < len2 && best < 100; i++) if (chars.has(s2[i])) consider(s2.slice(i));

  return best >= cutoff ? best : 0;
}
