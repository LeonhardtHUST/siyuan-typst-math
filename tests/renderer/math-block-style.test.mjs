import assert from "node:assert/strict";
import { readFileSync } from "node:fs";
import test from "node:test";
import { typstMathBlockLayoutStyles } from "../../src/renderer/math-block-style.ts";

function normalize(text) {
  return text.replace(/\s+/g, " ").trim();
}

function parseDeclarations(block) {
  const declarations = [];
  for (const rawDeclaration of block.split(";")) {
    const declaration = rawDeclaration.trim();
    if (declaration.length === 0) {
      continue;
    }
    const separator = declaration.indexOf(":");
    assert.ok(separator > 0, `declaration must contain a colon: ${declaration}`);
    declarations.push({
      property: declaration.slice(0, separator).trim().toLowerCase(),
      value: normalize(declaration.slice(separator + 1)),
    });
  }
  return declarations;
}

function parseRules(styles) {
  const rules = [];
  const rulePattern = /([^{}]+)\{([^{}]*)\}/g;
  let match = rulePattern.exec(styles);
  while (match !== null) {
    rules.push({ selector: normalize(match[1]), declarations: parseDeclarations(match[2]) });
    match = rulePattern.exec(styles);
  }
  return rules;
}

function declarationsByProperty(declarations) {
  return Object.fromEntries(declarations.map(({ property, value }) => [property, value]));
}

function readAttributeRequirements(selector) {
  const requirements = [];
  const attributePattern = /\[([\w-]+)(?:="([^"]*)")?\]/g;
  let match = attributePattern.exec(selector);
  while (match !== null) {
    requirements.push({ name: match[1], value: match[2] ?? null });
    match = attributePattern.exec(selector);
  }
  return requirements;
}

function readContainerClasses(selector) {
  const container = /:is\(([^)]*)\)/.exec(selector);
  if (container === null) {
    return [];
  }
  return container[1]
    .split(",")
    .map((token) => token.trim().replace(/^\./, ""))
    .filter((token) => token.length > 0);
}

function readElementClasses(selector) {
  const withoutContainer = selector.replace(/:is\([^)]*\)/g, "");
  const classes = [];
  const classPattern = /\.([A-Za-z_][\w-]*)/g;
  let match = classPattern.exec(withoutContainer);
  while (match !== null) {
    classes.push(match[1]);
    match = classPattern.exec(withoutContainer);
  }
  return classes;
}

function readTagName(selector) {
  const withoutContainer = selector.replace(/:is\([^)]*\)/g, "");
  const tagMatch = /(?:^|[\s>])([a-z][a-z0-9-]*)(?:[.#[:]|$)/.exec(withoutContainer);
  return tagMatch === null ? null : tagMatch[1];
}

function readScope(selector) {
  return {
    tagName: readTagName(selector),
    containerClasses: readContainerClasses(selector),
    elementClasses: readElementClasses(selector),
    attributes: readAttributeRequirements(selector),
  };
}

function createCandidate(overrides = {}) {
  return {
    tagName: "div",
    classes: ["render-node"],
    attributes: {
      "data-type": "NodeMathBlock",
      "data-render-typst": "block-render-key",
      "data-typst-layout": "measured",
    },
    ancestorClasses: ["protyle-wysiwyg"],
    ...overrides,
  };
}

function selectorAdmits(scope, candidate) {
  if (scope.tagName !== null && candidate.tagName !== scope.tagName) {
    return false;
  }
  if (
    !scope.containerClasses.some((containerClass) =>
      candidate.ancestorClasses.includes(containerClass),
    )
  ) {
    return false;
  }
  if (!scope.elementClasses.every((elementClass) => candidate.classes.includes(elementClass))) {
    return false;
  }
  return scope.attributes.every((requirement) => {
    if (!Object.prototype.hasOwnProperty.call(candidate.attributes, requirement.name)) {
      return false;
    }
    if (requirement.value === null) {
      return true;
    }
    return candidate.attributes[requirement.name] === requirement.value;
  });
}

const rules = parseRules(typstMathBlockLayoutStyles);
const frameRule = rules.find((rule) => rule.selector.includes(".katex-display"));
const rootRule = rules.find((rule) => rule !== frameRule);

test("declares exactly one root rule and one direct-child frame rule", () => {
  assert.equal(rules.length, 2);
  assert.ok(rootRule !== undefined);
  assert.ok(frameRule !== undefined);
  assert.equal(rootRule.selector.endsWith('[data-typst-layout="measured"]'), true);
  assert.match(frameRule.selector, / > \.katex-display$/);
});

test("scopes both rules to protyle or table containers, render nodes and measured typst blocks", () => {
  for (const rule of rules) {
    const scope = readScope(rule.selector);
    assert.equal(scope.tagName, "div");
    assert.deepEqual(scope.containerClasses, ["protyle-wysiwyg", "table__cell-rich"]);
    assert.equal(scope.elementClasses.includes("render-node"), true);
    assert.deepEqual(
      Object.fromEntries(scope.attributes.map((requirement) => [requirement.name, requirement.value])),
      {
        "data-type": "NodeMathBlock",
        "data-render-typst": null,
        "data-typst-layout": "measured",
      },
    );
  }
  assert.equal(readScope(frameRule.selector).elementClasses.includes("katex-display"), true);
});

test("keeps the root layout minimal and free of author height overrides", () => {
  assert.deepEqual(declarationsByProperty(rootRule.declarations), {
    "min-height": "0 !important",
    display: "flex",
    "align-items": "center",
  });
});

test("sizes the direct katex-display frame for the flex row without its own margin", () => {
  assert.deepEqual(declarationsByProperty(frameRule.declarations), {
    width: "100%",
    "min-width": "0",
    "box-sizing": "border-box",
    margin: "0",
  });
  assert.equal(readElementClasses(frameRule.selector).includes("katex-display"), true);
});

test("matches the stock priority only for the scoped minimum height", () => {
  const declarations = rules.flatMap((rule) => rule.declarations);
  assert.equal(declarations.some(({ property }) => property === "height"), false);
  assert.equal(declarations.some(({ property }) => property.startsWith("padding")), false);
  assert.equal(declarations.some(({ property }) => property.startsWith("overflow")), false);
  assert.deepEqual(declarations.filter(({ value }) => value.includes("!important")), [{ property: "min-height", value: "0 !important" }]);
  assert.equal(frameRule.declarations.some(({ value }) => value.includes("!important")), false);
  assert.equal(typstMathBlockLayoutStyles.includes("62px"), false);
});

test("excludes inline math, raw, unmeasured and absent presentations from every selector", () => {
  assert.equal(typstMathBlockLayoutStyles.includes("inline-math"), false);
  assert.equal(typstMathBlockLayoutStyles.includes("skipped"), false);
  assert.equal(typstMathBlockLayoutStyles.includes("unmeasured"), false);
  assert.equal(typstMathBlockLayoutStyles.includes("invalid"), false);
  assert.equal(rules.some((rule) => !rule.selector.includes("[data-render-typst]")), false);
  assert.equal(
    rules.some((rule) => !rule.selector.includes('[data-typst-layout="measured"]')),
    false,
  );
});

test("admits only measured typst blocks inside protyle or rich-table cells", () => {
  const rootScope = readScope(rootRule.selector);
  const admitted = [
    createCandidate(),
    createCandidate({ ancestorClasses: ["protyle-wysiwyg", "table__cell-rich"] }),
  ];
  for (const candidate of admitted) {
    assert.equal(selectorAdmits(rootScope, candidate), true, JSON.stringify(candidate));
  }
  const rejected = [
    createCandidate({
      attributes: {
        "data-type": "NodeMathBlock",
        "data-render-typst": "block-render-key",
        "data-typst-layout": "skipped",
      },
    }),
    createCandidate({
      attributes: {
        "data-type": "NodeMathBlock",
        "data-render-typst": "block-render-key",
        "data-typst-layout": "unmeasured",
      },
    }),
    createCandidate({
      attributes: {
        "data-type": "NodeMathBlock",
        "data-render-typst": "block-render-key",
        "data-typst-layout": "invalid",
      },
    }),
    createCandidate({ attributes: { "data-type": "NodeMathBlock" } }),
    createCandidate({
      attributes: { "data-type": "NodeMathBlock", "data-render-typst": "block-render-key" },
    }),
    createCandidate({
      tagName: "span",
      classes: [],
      attributes: { "data-type": "inline-math", "data-render-typst": "inline-render-key" },
    }),
    createCandidate({ ancestorClasses: [] }),
    createCandidate({ ancestorClasses: ["table__cell"] }),
    createCandidate({
      attributes: {
        "data-type": "NodeParagraph",
        "data-render-typst": "block-render-key",
        "data-typst-layout": "measured",
      },
    }),
    createCandidate({ tagName: "span" }),
  ];
  for (const candidate of rejected) {
    assert.equal(selectorAdmits(rootScope, candidate), false, JSON.stringify(candidate));
  }
});

test("keeps the css module static and within the line budget", () => {
  const source = readFileSync(
    new URL("../../src/renderer/math-block-style.ts", import.meta.url),
    "utf8",
  );
  assert.ok(source.split("\n").length <= 70, "css module must stay within 70 lines");
  assert.equal(/\bimport\b/.test(source), false);
  assert.equal([...source.matchAll(/\bexport\b/g)].length, 1);
  assert.doesNotMatch(source, /\$\{/);
  assert.equal(typeof typstMathBlockLayoutStyles, "string");
});
