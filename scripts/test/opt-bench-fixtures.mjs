// OPT-B01 benchmark corpus.
//
// Two families share one schema:
//   id               stable fixture id (also the report key)
//   engineIntent     "typst" (full WASM compiler today) | "tex" (Temml/KaTeX target)
//   expectedClass    "light" = plausibly expressible by the lightweight Typst
//                    fast path (Temml subset); "full" = needs the full compiler
//   source           math-mode Typst body, raw Typst document, or TeX string
//   display          "block" | "inline" (Typst fixtures only)
//   mode             "math" | "raw" (Typst fixtures only)
//   throughputEligible  false for gate/negative cases that must not pollute
//                    per-formula throughput statistics
//
// The template prefix is the production block-math prefix from
// src/renderer/math-source-template.ts (page auto / 13pt / font stack /
// math.text font rule), byte-identical in shape to compiler-benchmark.mjs.
// No Typst compiler features are added by the harness.

export const BLOCK_TEMPLATE_PREFIX = [
  "#set page(height: auto, width: auto, margin: 0pt)",
  "#set text(size: 13pt)",
  '#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))',
  '#show math.text: set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))',
  "",
].join("\n");

export const FIXTURE_SCHEMA_VERSION = 1;

export function renderMathSource(mathSource) {
  return `${BLOCK_TEMPLATE_PREFIX}$ ${mathSource} $\n`;
}

const rawBlockSource = [
  "#set page(height: auto, width: auto, margin: 0pt)",
  "#set text(size: 13pt)",
  '#set text(font: ("Libertinus Serif", "Noto Serif CJK SC"))',
  "#let sq(n) = $ n^2 $",
  "#for i in range(1, 4) [",
  "  #sq(i) #h(1em)",
  "]",
  "",
].join("\n");

export const TYPST_FIXTURES = Object.freeze([
  {
    id: "typst-frac-simple",
    engineIntent: "typst",
    expectedClass: "light",
    display: "block",
    mode: "math",
    throughputEligible: true,
    tags: ["frac", "baseline"],
    source: "frac(1, 2) + frac(a + b, c - d) = frac(m, n)",
  },
  {
    id: "typst-matrix-complex",
    engineIntent: "typst",
    expectedClass: "light",
    display: "block",
    mode: "math",
    throughputEligible: true,
    tags: ["matrix", "cases", "multiline"],
    source: 'mat(1, 2, 3; 4, 5, 6; 7, 8, 9) quad mat(delim: "[", a, b; c, d) quad cases(x &"if" x > 0, -x &"otherwise") quad vec(1, 2, 3)',
  },
  {
    id: "typst-cjk-label",
    engineIntent: "typst",
    expectedClass: "light",
    display: "block",
    mode: "math",
    throughputEligible: true,
    tags: ["cjk", "label"],
    source: '"速度" v = frac(dif x, dif t) quad "加速度" a = frac(dif v, dif t)',
  },
  {
    id: "typst-raw-block",
    engineIntent: "typst",
    expectedClass: "full",
    display: "block",
    mode: "raw",
    throughputEligible: true,
    tags: ["raw", "loop", "function"],
    source: rawBlockSource,
  },
  {
    id: "typst-scr-gate",
    engineIntent: "typst",
    expectedClass: "full",
    display: "block",
    mode: "math",
    throughputEligible: false,
    tags: ["gate", "compat"],
    note: "compatibility gate probe: scr(L)/cal(L) without a user-defined scr; recorded, never averaged",
    source: "scr(L) + cal(L) + frak(g)",
  },
  {
    id: "typst-advanced",
    engineIntent: "typst",
    expectedClass: "full",
    display: "block",
    mode: "math",
    throughputEligible: true,
    tags: ["advanced", "operators"],
    source: "sum_(k=1)^n k^2 + integral_0^1 x dif x + lim_(n -> oo) (1 + 1/n)^n + sqrt(a^2 + b^2) + product_(i=1)^n i",
  },
]);

export const TEX_FIXTURES = Object.freeze([
  {
    id: "tex-frac-simple",
    engineIntent: "tex",
    expectedClass: "light",
    display: "block",
    throughputEligible: true,
    tags: ["frac", "baseline"],
    source: "\\frac{1}{2} + \\frac{a+b}{c-d} = \\frac{m}{n}",
  },
  {
    id: "tex-matrix-complex",
    engineIntent: "tex",
    expectedClass: "light",
    display: "block",
    throughputEligible: true,
    tags: ["matrix", "cases", "aligned"],
    source:
      "\\begin{pmatrix}1&2&3\\\\4&5&6\\\\7&8&9\\end{pmatrix}\\quad\\begin{cases}x&x>0\\\\-x&\\text{otherwise}\\end{cases}\\quad\\begin{aligned}a&=b+c\\\\d&=e\\end{aligned}",
  },
  {
    id: "tex-mhchem",
    engineIntent: "tex",
    expectedClass: "light",
    display: "block",
    throughputEligible: true,
    tags: ["mhchem", "chemistry"],
    source: "\\ce{2H2 + O2 -> 2H2O}",
  },
  {
    id: "tex-macros",
    engineIntent: "tex",
    expectedClass: "light",
    display: "block",
    throughputEligible: true,
    tags: ["macro"],
    macros: { "\\R": "\\mathbb{R}" },
    source: "\\R^n \\to \\R^m,\\quad \\nabla f",
  },
  {
    id: "tex-cjk",
    engineIntent: "tex",
    expectedClass: "light",
    display: "block",
    throughputEligible: true,
    tags: ["cjk", "text"],
    source: "\\text{速度} = \\frac{dx}{dt}",
  },
]);

export const TEX_FIXTURES_BY_ID = new Map(TEX_FIXTURES.map((fixture) => [fixture.id, fixture]));

// ---------------------------------------------------------------------------
// Deterministic batch corpora. No Math.random(): reruns of the same harness on
// the same checkout must produce identical sources and shas.
// ---------------------------------------------------------------------------

const simpleVariations = [
  (k) => `frac(1, ${k + 1}) + frac(a + ${k}, b - ${k})`,
  (k) => `x^${k} + y^${k} = z^${k}`,
  (k) => `sqrt(${k} + a^2) - frac(${k}, b)`,
  (k) => `sin(${k} x) + cos(${k} x)`,
  (k) => `frac(${k}, ${k + 1}) dot frac(${k + 1}, ${k + 2})`,
  (k) => `a_${k} b_${k} + c_${k}^2`,
  (k) => `(x + ${k})^2 = x^2 + ${2 * k} x + ${k * k}`,
  (k) => `frac(${k} x + 1, ${k} x - 1)`,
  (k) => `integral_0^${k} x^2 dif x`,
  (k) => `sum_(i=1)^${k} i`,
];

const complexVariations = [
  (k) => `mat(${k}, ${k + 1}, ${k + 2}; ${k + 3}, ${k + 4}, ${k + 5}; ${k + 6}, ${k + 7}, ${k + 8})`,
  (k) => `mat(delim: "[", a_${k}, b_${k}; c_${k}, d_${k}) + vec(${k}, ${k + 1}, ${k + 2})`,
  (k) => `cases(x &"if" x > ${k}, -x &"if" x <= ${k}, ${k} &"otherwise")`,
  (k) => `sum_(k=1)^n frac(${k}, k^2 + ${k}) + integral_${-k}^${k} e^(-x^2) dif x`,
  (k) => `lim_(n -> oo) (1 + frac(${k}, n))^n`,
  (k) => `mat(1, 2; 3, 4) dot mat(${k}, 0; 0, ${k})`,
  (k) => `frac(partial^2 f, partial x partial y) = frac(${k}, x y)`,
  (k) => `binom(${k + 2}, ${k}) + sqrt(frac(${k + 1}, ${k + 2}))`,
  (k) => `cases(a_(11) x + a_(12) y = b_1, a_(21) x + a_(22) y = b_2)`,
  (k) => `floor(${k} x) + ceil(frac(${k}, y)) + abs(z - ${k})`,
];

export function createSimpleCorpus({ count = 100, uniqueCount = 10 } = {}) {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError("count must be a positive integer");
  if (!Number.isSafeInteger(uniqueCount) || uniqueCount < 1 || uniqueCount > count) {
    throw new RangeError("uniqueCount must be between 1 and count");
  }
  return createCorpus({ count, uniqueCount, variations: simpleVariations, family: "simple" });
}

export function createComplexCorpus({ count = 100, uniqueCount = 10 } = {}) {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError("count must be a positive integer");
  if (!Number.isSafeInteger(uniqueCount) || uniqueCount < 1 || uniqueCount > count) {
    throw new RangeError("uniqueCount must be between 1 and count");
  }
  return createCorpus({ count, uniqueCount, variations: complexVariations, family: "complex" });
}

function createCorpus({ count, uniqueCount, variations, family }) {
  const entries = [];
  const uniqueSources = [];
  for (let index = 0; index < uniqueCount; index += 1) {
    const variation = variations[index % variations.length];
    const round = Math.floor(index / variations.length);
    uniqueSources.push({ sourceKey: `${family}-${index}`, source: variation(round + 1) });
  }
  for (let index = 0; index < count; index += 1) {
    const unique = uniqueSources[index % uniqueCount];
    entries.push({
      caseId: `${family}-${String(index + 1).padStart(4, "0")}`,
      sourceKey: unique.sourceKey,
      mathSource: unique.source,
      templateSource: renderMathSource(unique.source),
    });
  }
  return {
    family,
    count,
    uniqueCount,
    uniqueSources,
    entries,
    totalSourceBytes: entries.reduce((total, entry) => total + Buffer.byteLength(entry.templateSource), 0),
  };
}

/**
 * 1000-entry mixed corpus: five families (frac / matrix / CJK / operators /
 * cases), 250 unique sources repeated 4x, deterministic order. The repeat
 * structure is what exercises the dedupe layer; unique work stays 250 compiles.
 */
export function createMixedCorpus({ count = 1000, uniqueCount = 250 } = {}) {
  if (!Number.isSafeInteger(count) || count < 1) throw new RangeError("count must be a positive integer");
  if (!Number.isSafeInteger(uniqueCount) || uniqueCount < 1 || uniqueCount > count) {
    throw new RangeError("uniqueCount must be between 1 and count");
  }
  const families = [
    (k) => `frac(${k}, ${k + 1}) + sqrt(x^${k} + 1)`,
    (k) => `mat(1, ${k}; ${k}, 2) + vec(${k}, -${k})`,
    (k) => `"质量" m_${k} = rho V quad "能量" E = m c^2`,
    (k) => `sum_(i=1)^${k} i^2 + integral_0^${k} x dif x`,
    (k) => `cases(x &"if" x > ${k}, -x &"otherwise")`,
  ];
  const uniqueSources = [];
  for (let index = 0; index < uniqueCount; index += 1) {
    const familyIndex = index % families.length;
    const round = Math.floor(index / families.length) + 1;
    uniqueSources.push({
      sourceKey: `mixed-${index}`,
      family: familyIndex,
      source: families[familyIndex](round),
    });
  }
  const entries = [];
  for (let index = 0; index < count; index += 1) {
    const unique = uniqueSources[index % uniqueCount];
    entries.push({
      caseId: `mixed-${String(index + 1).padStart(4, "0")}`,
      sourceKey: unique.sourceKey,
      mathSource: unique.source,
      templateSource: renderMathSource(unique.source),
    });
  }
  return {
    family: "mixed",
    count,
    uniqueCount,
    uniqueSources,
    entries,
    totalSourceBytes: entries.reduce((total, entry) => total + Buffer.byteLength(entry.templateSource), 0),
  };
}

export const EDIT_SEQUENCE_LENGTH = 20;

/** One slot edited 20 times: same formula/key slot, different source each step. */
export function createEditSequence() {
  const entries = [];
  for (let step = 1; step <= EDIT_SEQUENCE_LENGTH; step += 1) {
    const mathSource = `f(x) = x^${step} + ${step} x + frac(${step}, x + 1)`;
    entries.push({
      caseId: `edit-${String(step).padStart(2, "0")}`,
      step,
      mathSource,
      templateSource: renderMathSource(mathSource),
    });
  }
  return entries;
}
