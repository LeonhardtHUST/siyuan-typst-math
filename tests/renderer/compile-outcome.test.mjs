import assert from "node:assert/strict";
import test from "node:test";
import { classifyCompileOutcome } from "../../src/renderer/compile-outcome.ts";

function bytes(values = [1, 2, 3]) {
  return Uint8Array.from(values);
}

function diagnostic(overrides = {}) {
  return {
    severity: "warning",
    message: "sample",
    package: "pkg",
    path: "main.typ",
    range: "1:1-1:2",
    ...overrides,
  };
}

test("errors override bytes, while warnings and info preserve a detached result", () => {
  const warning = diagnostic();
  const error = diagnostic({severity:"error", message:"bad math"});
  for (const [diagnostics, errors, warnings, info] of [
    [undefined, 0, 0, 0], [[], 0, 0, 0], [new Map(), 0, 0, 0],
    [[warning], 0, 1, 0], [[{severity:"info", message:"note"}], 0, 0, 1],
    [[error], 1, 0, 0], [[warning, error], 1, 1, 0],
  ]) {
    for (const input of [{}, {result:null}, {result:undefined}, {result:bytes([])}, {result:bytes()}]) {
      if (diagnostics !== undefined) input.diagnostics = diagnostics;
      const outcome = classifyCompileOutcome(input);
      const status = errors ? "compile-error" : input.result?.length ? "success" : "missing-result";
      const context = JSON.stringify(input);
      assert.equal(outcome.status, status, context);
      assert.equal(outcome.reason, status === "success" ? null : status, context);
      assert.deepEqual([outcome.errorCount, outcome.warningCount, outcome.infoCount, outcome.diagnosticCount],
        [errors, warnings, info, errors + warnings + info], context);
      if (warnings) assert.deepEqual(outcome.diagnostics[0], {...warning, messageLength:6, messageTruncated:false});
      if (errors) assert.match(outcome.message, /1 error diagnostic/);
      if (status === "success") {
        assert.deepEqual(outcome.result, bytes());
        assert.notEqual(outcome.result, input.result);
        assert.match(outcome.message, /3 result bytes/);
      } else assert.equal(outcome.result, null, context);
    }
  }
});

test("classifies Map diagnostics in insertion order and counts errors", () => {
  const diagnostics = new Map([
    ["first", diagnostic({ severity: "info", message: "info entry" })],
    ["second", diagnostic({ severity: "error", message: "error entry" })],
  ]);
  const outcome = classifyCompileOutcome({ result: bytes(), diagnostics });
  assert.equal(outcome.status, "compile-error");
  assert.equal(outcome.diagnosticCount, 2);
  assert.equal(outcome.errorCount, 1);
  assert.equal(outcome.infoCount, 1);
  assert.equal(outcome.diagnostics[0].message, "info entry");
  assert.equal(outcome.diagnostics[1].message, "error entry");
});

test("rejects diagnostics that are neither arrays nor Maps", () => {
  const invalidDiagnostics = ["oops", 42, {}, new Set(), new Uint8Array(1), () => []];
  for (const value of invalidDiagnostics) {
    const outcome = classifyCompileOutcome({ result: bytes(), diagnostics: value });
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.reason, "invalid-diagnostics");
    assert.equal(outcome.diagnosticCount, 0);
  }
});

test("rejects diagnostics with invalid severity, message or metadata", () => {
  const invalidEntries = [
    null,
    "diagnostic",
    ["warning", "message"],
    { severity: "debug", message: "x" },
    { severity: "warning" },
    { severity: "warning", message: 42 },
    { severity: "warning", message: { toString() { throw new Error("toString must not run"); } } },
    Object.create(null),
    diagnostic({ package: 5 }),
    diagnostic({ path: {} }),
    diagnostic({ range: [] }),
    diagnostic({ package: new String("boxed") }),
  ];
  for (const entry of invalidEntries) {
    const outcome = classifyCompileOutcome({ result: bytes(), diagnostics: [entry] });
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.reason, "invalid-diagnostic");
  }
});

test('keeps Typst import trace hints as informational diagnostics without losing the root error', () => {
  const outcome=classifyCompileOutcome({diagnostics:[
    {severity:'error',message:'failed to load file (is a directory)',path:'/project/nested/two.typ',range:'0:17-0:30'},
    {severity:'hint',message:'import',path:'/project/nested/one.typ',range:'0:8-0:17'},
    {severity:'hint',message:'import',path:'/project/root.typ',range:'0:8-0:24'},
  ]});
  assert.equal(outcome.status,'compile-error');
  assert.equal(outcome.errorCount,1);
  assert.equal(outcome.infoCount,2);
  assert.deepEqual(outcome.diagnostics.map(({severity})=>severity),['error','info','info']);
  assert.equal(outcome.diagnostics[0].path,'/project/nested/two.typ');
});

test("does not invoke iterators, toString or overridden Map methods", () => {
  let consumed = false;
  const iterableDiagnostics = {
    [Symbol.iterator]() {
      consumed = true;
      throw new Error("iterator must not run");
    },
    values() {
      consumed = true;
      throw new Error("values must not run");
    },
  };
  const iterableOutcome = classifyCompileOutcome({
    result: bytes(),
    diagnostics: iterableDiagnostics,
  });
  assert.equal(iterableOutcome.reason, "invalid-diagnostics");
  assert.equal(consumed, false);

  const mapDiagnostics = new Map([["entry", diagnostic({ message: "mapped" })]]);
  mapDiagnostics.forEach = () => {
    throw new Error("own forEach must not run");
  };
  mapDiagnostics.entries = () => {
    throw new Error("own entries must not run");
  };
  mapDiagnostics.values = () => {
    throw new Error("own values must not run");
  };
  mapDiagnostics[Symbol.iterator] = () => {
    throw new Error("own iterator must not run");
  };
  const mapOutcome = classifyCompileOutcome({ result: bytes(), diagnostics: mapDiagnostics });
  assert.equal(mapOutcome.status, "success");
  assert.equal(mapOutcome.diagnostics[0].message, "mapped");

  const hostileEntry = {
    severity: "info",
    message: "plain",
    toString() {
      throw new Error("entry toString must not run");
    },
  };
  const entryOutcome = classifyCompileOutcome({ result: bytes(), diagnostics: [hostileEntry] });
  assert.equal(entryOutcome.status, "success");
  assert.equal(entryOutcome.diagnostics[0].message, "plain");
});

test("rejects diagnostics above the default limit instead of hiding a later error", () => {
  const warnings = Array.from({ length: 1000 }, (unused, index) => ({
    severity: "warning",
    message: `warning ${index}`,
  }));
  const atLimit = classifyCompileOutcome({ result: bytes(), diagnostics: warnings });
  assert.equal(atLimit.status, "success");
  assert.equal(atLimit.diagnosticCount, 1000);

  const overflow = classifyCompileOutcome({
    result: bytes(),
    diagnostics: [...warnings, { severity: "error", message: "late error" }],
  });
  assert.equal(overflow.status, "infrastructure-error");
  assert.equal(overflow.reason, "diagnostics-overflow");
  assert.equal(overflow.diagnosticCount, 1001);
  assert.match(overflow.message, /1001 diagnostics/);
  assert.match(overflow.message, /limit of 1000/);
});

test("enforces a custom diagnostics limit for arrays and Maps", () => {
  const arrayOutcome = classifyCompileOutcome(
    {
      result: bytes(),
      diagnostics: [
        { severity: "warning", message: "one" },
        { severity: "warning", message: "two" },
        { severity: "warning", message: "three" },
        { severity: "error", message: "late error" },
      ],
    },
    { maxDiagnostics: 3 },
  );
  assert.equal(arrayOutcome.status, "infrastructure-error");
  assert.equal(arrayOutcome.reason, "diagnostics-overflow");
  assert.equal(arrayOutcome.diagnosticCount, 4);
  assert.match(arrayOutcome.message, /4 diagnostics/);
  assert.match(arrayOutcome.message, /limit of 3/);

  const mapOutcome = classifyCompileOutcome(
    {
      result: bytes(),
      diagnostics: new Map([
        ["one", { severity: "warning", message: "one" }],
        ["two", { severity: "warning", message: "two" }],
        ["three", { severity: "error", message: "late error" }],
      ]),
    },
    { maxDiagnostics: 2 },
  );
  assert.equal(mapOutcome.status, "infrastructure-error");
  assert.equal(mapOutcome.reason, "diagnostics-overflow");
  assert.equal(mapOutcome.diagnosticCount, 3);
});

test("truncates long diagnostic messages while keeping accurate lengths and counts", () => {
  const message = "x".repeat(5000);
  const outcome = classifyCompileOutcome({
    result: bytes(),
    diagnostics: [diagnostic({ message })],
  });
  assert.equal(outcome.status, "success");
  assert.equal(outcome.diagnostics[0].message.length, 4096);
  assert.equal(outcome.diagnostics[0].messageLength, 5000);
  assert.equal(outcome.diagnostics[0].messageTruncated, true);
  assert.equal(outcome.diagnosticCount, 1);
  assert.equal(outcome.warningCount, 1);
});

test("does not split a surrogate pair when truncating messages", () => {
  const message = "a😀b";
  const splitOutcome = classifyCompileOutcome(
    { result: bytes(), diagnostics: [{ severity: "info", message }] },
    { maxTextLength: 2 },
  );
  const boundaryOutcome = classifyCompileOutcome(
    { result: bytes(), diagnostics: [{ severity: "info", message }] },
    { maxTextLength: 3 },
  );
  assert.equal(splitOutcome.diagnostics[0].message, "a");
  assert.equal(splitOutcome.diagnostics[0].messageLength, 4);
  assert.equal(splitOutcome.diagnostics[0].messageTruncated, true);
  assert.equal(boundaryOutcome.diagnostics[0].message, "a😀");
  assert.equal(boundaryOutcome.diagnostics[0].messageTruncated, true);
});

test("keeps raw package, path and range strings without unicode remapping", () => {
  const packageName = "包/件";
  const path = "图/😀.typ";
  const range = "bytes:😀:1-😀:2";
  const outcome = classifyCompileOutcome({
    result: bytes(),
    diagnostics: [
      diagnostic({ package: packageName, path, range }),
      { severity: "info", message: "minimal" },
      { severity: "info", message: "explicit nulls", package: null, path: null, range: null },
    ],
  });
  assert.equal(outcome.diagnostics[0].package, packageName);
  assert.equal(outcome.diagnostics[0].path, path);
  assert.equal(outcome.diagnostics[0].range, range);
  assert.equal(outcome.diagnostics[1].package, null);
  assert.equal(outcome.diagnostics[1].path, null);
  assert.equal(outcome.diagnostics[1].range, null);
  assert.equal(outcome.diagnostics[2].package, null);
});

test("rejects wrong result types without treating them as bytes", () => {
  const wrongResults = ["svg", 42, [1, 2], new ArrayBuffer(2), new Uint16Array(2), {}];
  for (const result of wrongResults) {
    const outcome = classifyCompileOutcome({ result });
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.reason, "invalid-result");
    assert.equal(outcome.result, null);
  }
});

test("enforces maxResultBytes at the exact boundary and by default", () => {
  const atBoundary = classifyCompileOutcome({ result: bytes([1, 2, 3, 4]) }, { maxResultBytes: 4 });
  const aboveBoundary = classifyCompileOutcome(
    { result: bytes([1, 2, 3, 4, 5]) },
    { maxResultBytes: 4 },
  );
  assert.equal(atBoundary.status, "success");
  assert.equal(aboveBoundary.status, "infrastructure-error");
  assert.equal(aboveBoundary.reason, "result-too-large");

  const defaultLimit = 8 * 1024 * 1024;
  const exactDefault = classifyCompileOutcome({ result: new Uint8Array(defaultLimit) });
  const aboveDefault = classifyCompileOutcome({ result: new Uint8Array(defaultLimit + 1) });
  assert.equal(exactDefault.status, "success");
  assert.equal(exactDefault.result.byteLength, defaultLimit);
  assert.equal(aboveDefault.status, "infrastructure-error");
  assert.equal(aboveDefault.reason, "result-too-large");
});

test("rejects invalid options and accepts undefined or frozen valid options", () => {
  const invalidValues = [0, -1, 1.5, Number.NaN, Number.POSITIVE_INFINITY, Number.MAX_SAFE_INTEGER + 1];
  for (const value of invalidValues) {
    assert.throws(() => classifyCompileOutcome({}, { maxDiagnostics: value }), RangeError);
    assert.throws(() => classifyCompileOutcome({}, { maxTextLength: value }), RangeError);
    assert.throws(() => classifyCompileOutcome({}, { maxResultBytes: value }), RangeError);
  }
  for (const value of ["1000", null, {}, []]) {
    assert.throws(() => classifyCompileOutcome({}, { maxDiagnostics: value }), TypeError);
  }
  assert.throws(() => classifyCompileOutcome({}, null), TypeError);
  assert.equal(classifyCompileOutcome({ result: bytes() }, undefined).status, "success");

  const frozenOptions = Object.freeze({ maxDiagnostics: 2, maxTextLength: 8, maxResultBytes: 8 });
  const frozenOutcome = classifyCompileOutcome({ result: bytes() }, frozenOptions);
  assert.equal(frozenOutcome.status, "success");
});

test("does not mutate inputs and returns independent outputs", () => {
  const inputBytes = bytes();
  const inputDiagnostic = diagnostic();
  const inputDiagnostics = [inputDiagnostic];
  const input = { result: inputBytes, diagnostics: inputDiagnostics };

  const first = classifyCompileOutcome(input);
  const second = classifyCompileOutcome(input);

  assert.notEqual(first.result, second.result);
  assert.notEqual(first.result, inputBytes);
  assert.notEqual(first.diagnostics, second.diagnostics);
  assert.notEqual(first.diagnostics[0], second.diagnostics[0]);
  assert.notEqual(first.diagnostics[0], inputDiagnostic);
  assert.equal(inputDiagnostics.length, 1);
  assert.equal(inputDiagnostic.message, "sample");
  assert.equal(inputDiagnostic.severity, "warning");
  assert.equal(inputDiagnostic.package, "pkg");
  assert.deepEqual(Array.from(inputBytes), [1, 2, 3]);

  first.result[0] = 9;
  first.diagnostics[0].message = "changed";
  assert.equal(inputBytes[0], 1);
  assert.equal(inputDiagnostic.message, "sample");
  assert.equal(second.diagnostics[0].message, "sample");
});

test("keeps malicious HTML diagnostic text as inert data", () => {
  assert.equal(typeof document, "undefined");
  const malicious = '<img src=x onerror="alert(1)">';
  const outcome = classifyCompileOutcome({
    result: bytes(),
    diagnostics: [{ severity: "warning", message: malicious }],
  });
  assert.equal(outcome.status, "success");
  assert.equal(outcome.diagnostics[0].message, malicious);
  assert.equal(outcome.message.includes("<img"), false);
  assert.equal(outcome.message.includes("onerror"), false);
});

test("rejects unreadable result objects without throwing", () => {
  const input = new Proxy({ result: bytes() }, {
    get() {
      throw new Error("get trap must be contained");
    },
  });
  const outcome = classifyCompileOutcome(input);
  assert.equal(outcome.status, "infrastructure-error");
  assert.equal(outcome.reason, "unreadable-input");
});

test("classifies non-object inputs as invalid-input", () => {
  const inputs = [null, undefined, "text", 42, [1], new Uint8Array(1), new Map()];
  for (const input of inputs) {
    const outcome = classifyCompileOutcome(input);
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.reason, "invalid-input");
  }
});

test("gives error diagnostics precedence over wrong result types", () => {
  const outcome = classifyCompileOutcome({
    result: "not-bytes",
    diagnostics: [{ severity: "error", message: "compile failed" }],
  });
  assert.equal(outcome.status, "compile-error");
  assert.equal(outcome.errorCount, 1);
  assert.equal(outcome.result, null);
});

test("uses real typed-array byteLength when an own byteLength claims empty", () => {
  const realBytes = bytes([1, 2, 3]);
  Object.defineProperty(realBytes, "byteLength", { value: 0 });
  const outcome = classifyCompileOutcome({ result: realBytes });
  assert.equal(outcome.status, "success");
  assert.deepEqual(outcome.result, bytes([1, 2, 3]));
  assert.equal(outcome.result.byteLength, 3);
});

test("rejects a real result above maxResultBytes despite an own smaller byteLength claim", () => {
  const realBytes = new Uint8Array([7, 7, 7, 7, 7]);
  Object.defineProperty(realBytes, "byteLength", { value: 1 });
  const outcome = classifyCompileOutcome({ result: realBytes }, { maxResultBytes: 4 });
  assert.equal(outcome.status, "infrastructure-error");
  assert.equal(outcome.reason, "result-too-large");
  assert.equal(outcome.result, null);
});

test("accepts a small result despite an own byteLength claiming an oversized value", () => {
  const realBytes = bytes([9]);
  Object.defineProperty(realBytes, "byteLength", { value: 1024 * 1024 });
  const outcome = classifyCompileOutcome({ result: realBytes }, { maxResultBytes: 4 });
  assert.equal(outcome.status, "success");
  assert.deepEqual(outcome.result, bytes([9]));
  assert.equal(outcome.result.byteLength, 1);
});

test("fails closed for typed-array proxies and slotless lookalikes", () => {
  const proxy = new Proxy(bytes(), {});
  const proxyOutcome = classifyCompileOutcome({ result: proxy });
  assert.equal(proxyOutcome.status, "infrastructure-error");
  assert.equal(proxyOutcome.reason, "unreadable-input");

  const lookalike = Object.create(Uint8Array.prototype);
  const lookalikeOutcome = classifyCompileOutcome({ result: lookalike });
  assert.equal(lookalikeOutcome.status, "infrastructure-error");
  assert.equal(lookalikeOutcome.reason, "unreadable-input");
});

test("rejects package, path and range values above maxTextLength without truncating", () => {
  const longLocation = "p".repeat(5);
  for (const field of ["package", "path", "range"]) {
    const entry = diagnostic({ [field]: longLocation });
    const outcome = classifyCompileOutcome({ result: bytes(), diagnostics: [entry] }, { maxTextLength: 4 });
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.reason, "diagnostic-location-too-long");
    assert.match(outcome.message, /text limit/);
  }
});

test("accepts locations exactly at maxTextLength and counts unicode code units", () => {
  const exact = diagnostic({ package: "p".repeat(4), path: "😀😀", range: "r".repeat(4) });
  const accepted = classifyCompileOutcome({ result: bytes(), diagnostics: [exact] }, { maxTextLength: 4 });
  assert.equal(accepted.status, "success");
  assert.equal(accepted.diagnostics[0].path, "😀😀");

  const emojiOver = diagnostic({ path: "😀😀a" });
  const rejected = classifyCompileOutcome({ result: bytes(), diagnostics: [emojiOver] }, { maxTextLength: 4 });
  assert.equal(rejected.status, "infrastructure-error");
  assert.equal(rejected.reason, "diagnostic-location-too-long");
});

test("rejects arrays whose visible length contradicts their own length descriptor", () => {
  const diagnostics = [diagnostic(), diagnostic()];
  const proxy = new Proxy(diagnostics, {
    get(target, property, receiver) {
      if (property === "length") return 1;
      return Reflect.get(target, property, receiver);
    },
  });
  const outcome = classifyCompileOutcome({ result: bytes(), diagnostics: proxy });
  assert.equal(outcome.status, "infrastructure-error");
  assert.equal(outcome.reason, "invalid-diagnostics");
});

test("rejects arrays whose visible length is not a non-negative safe integer", () => {
  const invalidLengths = [Number.NaN, -1, 1.5, Number.MAX_SAFE_INTEGER + 1];
  for (const length of invalidLengths) {
    const proxy = new Proxy([], {
      get(target, property, receiver) {
        if (property === "length") return length;
        return Reflect.get(target, property, receiver);
      },
    });
    const outcome = classifyCompileOutcome({ result: bytes(), diagnostics: proxy });
    assert.equal(outcome.status, "infrastructure-error");
    assert.equal(outcome.reason, "invalid-diagnostics");
  }
});

