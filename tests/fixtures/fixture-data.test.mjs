import assert from "node:assert/strict";
import test from "node:test";
import {
  FIXTURE_DATASET_NAMES,
  FIXTURE_SCHEMA_VERSION,
  HEIGHT_MEASUREMENTS,
  HEIGHT_SOURCE,
  createCacheOrderDataset,
  createFixtureDataset,
  createLargeRepeatDataset,
  createLargeUniqueDataset,
  createRaceDataset,
  createSmallDataset,
  getFixtureDataset,
  listFixtureDatasets,
} from "../../scripts/test/fixtures.mjs";

test("lists every fixture dataset name without duplicates", () => {
  const datasetNames = listFixtureDatasets();
  assert.deepEqual(datasetNames, ["small", "cache-order", "race", "large-unique", "large-repeat", "resource-project"]);
  assert.equal(new Set(datasetNames).size, datasetNames.length);
  assert.deepEqual([...FIXTURE_DATASET_NAMES], datasetNames);
});

test("rejects unknown dataset names and non-object options", () => {
  assert.throws(() => createFixtureDataset("missing"), TypeError);
  assert.throws(() => getFixtureDataset("Small"), TypeError);
  assert.throws(() => createSmallDataset(null), TypeError);
  assert.throws(() => createLargeUniqueDataset([]), TypeError);
  assert.throws(() => createRaceDataset("options"), TypeError);
});

test("marks every dataset as uncompiled design data", () => {
  for (const datasetName of FIXTURE_DATASET_NAMES) {
    const dataset = createFixtureDataset(datasetName);
    assert.equal(dataset.schemaVersion, FIXTURE_SCHEMA_VERSION);
    assert.equal(dataset.metadata.schemaVersion, FIXTURE_SCHEMA_VERSION);
    assert.equal(dataset.datasetId, datasetName);
    assert.equal(dataset.metadata.datasetId, datasetName);
    assert.equal(dataset.validationState, "uncompiled");
    assert.equal(dataset.metadata.validationState, "uncompiled");
    assert.equal(dataset.compilerValidation, "not-run");
    assert.equal(dataset.metadata.compilerValidation, "not-run");
    assert.equal(dataset.expectedKind, "design");
    assert.equal(dataset.metadata.fixtureOnly, true);
    assert.equal(dataset.metadata.compilerExecuted, false);
    assert.equal(dataset.metadata.deterministic, true);
    assert.equal(dataset.metadata.environmentDependent, false);
    assert.equal(dataset.metadata.randomnessUsed, false);
    assert.equal(dataset.metadata.generatedAt, null);
  }
});

test("builds the small fixture with normal, error, CJK, raw and height cases", () => {
  const dataset = createSmallDataset();
  const caseIds = new Set(dataset.cases.map((caseEntry) => caseEntry.caseId));
  const categoryNames = new Set(dataset.cases.map((caseEntry) => caseEntry.category));
  for (const expectedCaseId of [
    "small-inline-normal",
    "small-block-normal",
    "small-compile-error",
    "small-cjk",
    "small-raw",
    "small-height-reported",
  ]) {
    assert.ok(caseIds.has(expectedCaseId), `missing case ${expectedCaseId}`);
  }
  for (const expectedCategory of ["normal", "compile-error", "cjk", "raw", "height"]) {
    assert.ok(categoryNames.has(expectedCategory), `missing category ${expectedCategory}`);
  }
  const errorCase = dataset.cases.find((caseEntry) => caseEntry.caseId === "small-compile-error");
  assert.equal(errorCase.expected.outcome, "compile-error");
  assert.equal(dataset.metadata.caseCount, dataset.cases.length);
  assert.equal(dataset.heightCaseId, "small-height-reported");
});

test("keeps every small expectation design-only and not run", () => {
  const dataset = createSmallDataset();
  for (const caseEntry of dataset.cases) {
    assert.equal(caseEntry.compilerValidation, "not-run");
    assert.equal(caseEntry.expectedKind, "design");
    assert.ok(Object.hasOwn(caseEntry, "expected"));
  }
  assert.equal(dataset.metadata.compilerExecuted, false);
});

test("records the height report as reported but not fixed with exact measured boxes", () => {
  const dataset = createSmallDataset();
  const heightCase = dataset.cases.find((caseEntry) => caseEntry.caseId === "small-height-reported");
  assert.equal(HEIGHT_SOURCE, 'f " Riemann 可积" arrow.r.double f " Lebesgue 可积",');
  assert.equal(heightCase.context.source, HEIGHT_SOURCE);
  assert.equal(heightCase.context.display, "block");
  assert.equal(heightCase.heightReport.reported, true);
  assert.equal(heightCase.heightReport.fixed, false);
  assert.equal(heightCase.heightReport.reproduced, false);
  assert.equal(heightCase.expected.fixState, "reported-not-fixed");
  assert.equal(heightCase.heightReport.measurements.length, 2);
  const [firstMeasurement, secondMeasurement] = heightCase.heightReport.measurements;
  assert.deepEqual(firstMeasurement.viewBox, { x: 0, y: 0, width: 138, height: 13 });
  assert.equal(firstMeasurement.inkBounds.y, -0.7290410995);
  assert.equal(firstMeasurement.inkBounds.height, 13.7290410995);
  assert.deepEqual(secondMeasurement.viewBox, { x: 0, y: 0, width: 329, height: 13 });
  assert.equal(secondMeasurement.inkBounds.y, -0.7550401688);
  assert.equal(secondMeasurement.inkBounds.height, 13.7030410767);
  assert.equal(HEIGHT_MEASUREMENTS.length, 2);
  assert.ok(Object.isFrozen(HEIGHT_MEASUREMENTS));
});

test("keeps height measurements in SVG user units without pixel or point mixing", () => {
  const dataset = createSmallDataset();
  const heightCase = dataset.cases.find((caseEntry) => caseEntry.caseId === "small-height-reported");
  assert.equal(heightCase.heightReport.measurementUnit, "svg-user-unit");
  assert.equal(heightCase.heightReport.convertedToCssPixels, false);
  assert.equal(heightCase.heightReport.cssPixelComparison, null);
  assert.equal(heightCase.heightReport.naturalSizePt, null);
  for (const measurementEntry of heightCase.heightReport.measurements) {
    assert.equal(measurementEntry.units.viewBox, "svg-user-unit");
    assert.equal(measurementEntry.units.inkBounds, "svg-user-unit");
    assert.equal(measurementEntry.units.cssPixels, null);
    assert.equal(measurementEntry.inkBounds.x, null);
    assert.equal(measurementEntry.inkBounds.width, null);
  }
});

test("keeps cache-order contexts on one source across raw/math and inline/block", () => {
  const dataset = createCacheOrderDataset();
  assert.equal(dataset.contexts.length, 20);
  assert.equal(dataset.metadata.contextCount, 20);
  const sourceValues = new Set(dataset.contexts.map((contextEntry) => contextEntry.context.source));
  assert.deepEqual([...sourceValues], ["a + b"]);
  const modeValues = new Set(dataset.contexts.map((contextEntry) => contextEntry.context.mode));
  const displayValues = new Set(dataset.contexts.map((contextEntry) => contextEntry.context.display));
  assert.deepEqual([...modeValues].sort(), ["math", "raw"]);
  assert.deepEqual([...displayValues].sort(), ["block", "inline"]);
});

test("varies template, font, preset and theme versions in cache-order", () => {
  const dataset = createCacheOrderDataset();
  const variantIds = new Set(dataset.contexts.map((contextEntry) => contextEntry.variantId));
  for (const expectedVariantId of ["base", "template", "font", "preset", "theme"]) {
    assert.ok(variantIds.has(expectedVariantId), `missing variant ${expectedVariantId}`);
  }
  const rawInlineBase = dataset.contexts.find(
    (contextEntry) => contextEntry.contextId === "cache-order-raw-inline-base",
  );
  const rawInlineTemplate = dataset.contexts.find(
    (contextEntry) => contextEntry.contextId === "cache-order-raw-inline-template",
  );
  const rawInlineFont = dataset.contexts.find(
    (contextEntry) => contextEntry.contextId === "cache-order-raw-inline-font",
  );
  const rawInlinePreset = dataset.contexts.find(
    (contextEntry) => contextEntry.contextId === "cache-order-raw-inline-preset",
  );
  const rawInlineTheme = dataset.contexts.find(
    (contextEntry) => contextEntry.contextId === "cache-order-raw-inline-theme",
  );
  assert.equal(rawInlineBase.variantDimensions.length, 0);
  assert.deepEqual(rawInlineTemplate.variantDimensions, ["templateVersion"]);
  assert.deepEqual(rawInlineFont.variantDimensions, ["fontDigest"]);
  assert.deepEqual(rawInlinePreset.variantDimensions, ["presetDigest"]);
  assert.deepEqual(rawInlineTheme.variantDimensions, ["themeVersion"]);
  assert.notEqual(rawInlineTemplate.context.templateVersion, rawInlineBase.context.templateVersion);
  assert.notEqual(rawInlineFont.context.fontDigest, rawInlineBase.context.fontDigest);
  assert.notEqual(rawInlinePreset.context.presetDigest, rawInlineBase.context.presetDigest);
  assert.notEqual(rawInlineTheme.context.themeVersion, rawInlineBase.context.themeVersion);
  const contextKeys = new Set(dataset.contexts.map((contextEntry) => JSON.stringify(contextEntry.context)));
  assert.equal(contextKeys.size, dataset.contexts.length);
});

test("interleaves forward and reverse cache-order requests", () => {
  const dataset = createCacheOrderDataset();
  assert.equal(dataset.requests.length, dataset.contexts.length);
  assert.equal(dataset.metadata.requestCount, dataset.requests.length);
  const requestContextIds = dataset.requests.map((requestEntry) => requestEntry.contextId);
  assert.equal(new Set(requestContextIds).size, dataset.contexts.length);
  assert.notDeepEqual(requestContextIds, dataset.contexts.map((contextEntry) => contextEntry.contextId));
  assert.equal(requestContextIds[0], dataset.contexts[0].contextId);
  assert.equal(requestContextIds[1], dataset.contexts.at(-1).contextId);
  assert.equal(dataset.requests[0].revision, 1);
  assert.equal(dataset.requests.at(-1).revision, dataset.requests.length);
  assert.deepEqual(
    dataset.completionOrder,
    [...dataset.requests].reverse().map((requestEntry) => requestEntry.requestId),
  );
});

test("keeps distinct fixture identities for every cache-order context", () => {
  const dataset = createCacheOrderDataset();
  const contextIds = new Set(dataset.contexts.map((contextEntry) => contextEntry.contextId));
  assert.equal(contextIds.size, dataset.contexts.length);
  for (const requestEntry of dataset.requests) {
    assert.ok(contextIds.has(requestEntry.contextId));
  }
});

test("models controlled race revision completion order without a scheduler", () => {
  const dataset = createRaceDataset();
  assert.equal(dataset.schedulerImplemented, false);
  assert.equal(dataset.realRaceVerified, false);
  assert.equal(dataset.timersUsed, false);
  assert.equal(dataset.eventModelOnly, true);
  assert.equal(dataset.metadata.schedulerImplemented, false);
  assert.equal(dataset.metadata.simulationImplemented, false);
  assert.equal(dataset.metadata.realConcurrency, false);
  assert.equal(dataset.metadata.realRaceVerified, false);
  const scenario = dataset.scenarios.find(
    (scenarioEntry) => scenarioEntry.scenarioId === "out-of-order-completion",
  );
  assert.deepEqual(scenario.completionOrder, [
    "race-event-005",
    "race-event-006",
    "race-event-007",
    "race-event-008",
    "race-event-009",
  ]);
  const completionRevisions = scenario.completionOrder.map(
    (eventId) => dataset.events.find((eventEntry) => eventEntry.eventId === eventId).revision,
  );
  assert.deepEqual(completionRevisions, [3, 1, 5, 2, 4]);
  assert.deepEqual([...completionRevisions].sort((leftValue, rightValue) => leftValue - rightValue), [
    1, 2, 3, 4, 5,
  ]);
  assert.equal(scenario.designExpectation.acceptedRevision, 5);
  assert.equal(scenario.designExpectation.staleCompletionAccepted, false);
});

test("keeps race event references and logical ticks valid", () => {
  const dataset = createRaceDataset();
  assert.equal(dataset.metadata.eventCount, dataset.events.length);
  assert.equal(dataset.metadata.scenarioCount, dataset.scenarios.length);
  const consumerIds = new Set(dataset.consumers.map((consumerEntry) => consumerEntry.consumerId));
  const jobById = new Map(dataset.jobs.map((jobEntry) => [jobEntry.jobId, jobEntry]));
  const eventIds = new Set();
  let previousTick = -1;
  for (const eventEntry of dataset.events) {
    assert.equal(typeof eventEntry.eventId, "string");
    assert.ok(!eventIds.has(eventEntry.eventId), `duplicate event ${eventEntry.eventId}`);
    eventIds.add(eventEntry.eventId);
    assert.ok(Number.isSafeInteger(eventEntry.tick));
    assert.ok(eventEntry.tick >= previousTick);
    previousTick = eventEntry.tick;
    assert.ok(
      ["submit", "complete", "cancel", "destroy", "settle"].includes(eventEntry.kind),
      `unexpected event kind ${eventEntry.kind}`,
    );
    if (eventEntry.consumerId !== undefined) {
      assert.ok(consumerIds.has(eventEntry.consumerId));
    }
    if (eventEntry.jobId !== undefined) {
      const jobEntry = jobById.get(eventEntry.jobId);
      assert.ok(jobEntry, `unknown job ${eventEntry.jobId}`);
      if (eventEntry.generation !== undefined) {
        assert.equal(eventEntry.generation, jobEntry.generation);
      }
      if (eventEntry.kind === "submit") {
        assert.ok(jobEntry.subscriberConsumerIds.includes(eventEntry.consumerId));
      }
    }
  }
  for (const scenarioEntry of dataset.scenarios) {
    for (const eventId of scenarioEntry.eventIds) {
      assert.ok(eventIds.has(eventId), `scenario references unknown event ${eventId}`);
    }
    for (const eventId of scenarioEntry.completionOrder) {
      assert.ok(eventIds.has(eventId), `completion order references unknown event ${eventId}`);
    }
  }
});

test("keeps the survivor of a shared race job after one consumer cancels", () => {
  const dataset = createRaceDataset();
  const scenario = dataset.scenarios.find(
    (scenarioEntry) => scenarioEntry.scenarioId === "shared-job-cancel",
  );
  const sharedJob = dataset.jobs.find(
    (jobEntry) => jobEntry.jobId === scenario.designExpectation.sharedJobId,
  );
  assert.equal(sharedJob.deduplicated, true);
  assert.deepEqual(sharedJob.subscriberConsumerIds, [
    "fixture-consumer-shared-a",
    "fixture-consumer-shared-b",
  ]);
  const cancelEvent = dataset.events.find(
    (eventEntry) => eventEntry.scenarioId === scenario.scenarioId && eventEntry.kind === "cancel",
  );
  assert.equal(cancelEvent.cancellation, "consumer");
  const completionEvent = dataset.events.find(
    (eventEntry) => eventEntry.scenarioId === scenario.scenarioId && eventEntry.kind === "complete",
  );
  assert.deepEqual(completionEvent.deliveredConsumerIds, ["fixture-consumer-shared-b"]);
  assert.equal(completionEvent.jobCancelSent, false);
  assert.equal(scenario.designExpectation.survivingOutcome, "success");
});

test("rejects late old-generation race results after a worker destroy", () => {
  const dataset = createRaceDataset();
  const scenario = dataset.scenarios.find(
    (scenarioEntry) => scenarioEntry.scenarioId === "destroy-generation",
  );
  const destroyEvent = dataset.events.find(
    (eventEntry) => eventEntry.scenarioId === scenario.scenarioId && eventEntry.kind === "destroy",
  );
  assert.equal(destroyEvent.generation, 1);
  assert.equal(destroyEvent.nextGeneration, 2);
  const lateCompletion = dataset.events.find(
    (eventEntry) =>
      eventEntry.scenarioId === scenario.scenarioId &&
      eventEntry.kind === "complete" &&
      eventEntry.jobId === "fixture-job-destroy-1",
  );
  assert.equal(lateCompletion.generation, 1);
  assert.equal(lateCompletion.designDisposition, "rejected-old-generation");
  assert.deepEqual(lateCompletion.deliveredConsumerIds, []);
  const restartSettle = dataset.events.find(
    (eventEntry) =>
      eventEntry.scenarioId === scenario.scenarioId &&
      eventEntry.kind === "settle" &&
      eventEntry.reason === "worker-restart",
  );
  assert.ok(restartSettle);
  assert.equal(scenario.designExpectation.lateResultAccepted, false);
});

test("builds 3200 unique large-unique cases with unique ids and sources", () => {
  const dataset = createLargeUniqueDataset();
  assert.equal(dataset.cases.length, 3200);
  assert.ok(dataset.cases.length >= 3200);
  const caseIds = new Set();
  const sourceValues = new Set();
  for (const caseEntry of dataset.cases) {
    assert.ok(!caseIds.has(caseEntry.caseId), `duplicate case id ${caseEntry.caseId}`);
    caseIds.add(caseEntry.caseId);
    assert.ok(!sourceValues.has(caseEntry.context.source), `duplicate source ${caseEntry.context.source}`);
    sourceValues.add(caseEntry.context.source);
    assert.equal(caseEntry.compilerValidation, "not-run");
  }
  assert.equal(caseIds.size, 3200);
  assert.equal(sourceValues.size, 3200);
  assert.equal(dataset.metadata.caseCount, 3200);
});

test("includes inline and block displays in large-unique cases", () => {
  const dataset = createLargeUniqueDataset();
  const displayValues = new Set(dataset.cases.map((caseEntry) => caseEntry.context.display));
  assert.deepEqual([...displayValues].sort(), ["block", "inline"]);
  assert.ok(dataset.cases.some((caseEntry) => caseEntry.context.source.startsWith("x + ")));
  assert.ok(dataset.cases.some((caseEntry) => caseEntry.context.source.startsWith("x_(")));
});

test("builds 3000 large-repeat positions over exactly 100 full contexts", () => {
  const dataset = createLargeRepeatDataset();
  assert.equal(dataset.positions.length, 3000);
  assert.equal(dataset.contexts.length, 100);
  assert.equal(dataset.metadata.positionCount, 3000);
  assert.equal(dataset.metadata.contextCount, 100);
  assert.ok(dataset.positions.length >= 3000);
  assert.ok(dataset.contexts.length > 1);
  for (const contextEntry of dataset.contexts) {
    assert.equal(contextEntry.compilerValidation, "not-run");
    assert.equal(contextEntry.expectedKind, "design");
    for (const requiredField of [
      "source",
      "inputs",
      "mode",
      "display",
      "templateVersion",
      "presetDigest",
      "fontDigest",
      "themeVersion",
      "format",
      "textSize",
      "displayScale",
    ]) {
      assert.ok(
        Object.hasOwn(contextEntry.context, requiredField),
        `repeat context missing ${requiredField}`,
      );
    }
    assert.ok(Object.keys(contextEntry.context).length > 10);
  }
});

test("covers every large-repeat context and keeps position identity out of context", () => {
  const dataset = createLargeRepeatDataset();
  const coverageCounts = new Map(
    dataset.contexts.map((contextEntry) => [contextEntry.contextId, 0]),
  );
  for (const positionEntry of dataset.positions) {
    assert.ok(coverageCounts.has(positionEntry.contextId));
    coverageCounts.set(positionEntry.contextId, coverageCounts.get(positionEntry.contextId) + 1);
  }
  assert.equal(coverageCounts.size, 100);
  for (const coverageCount of coverageCounts.values()) {
    assert.equal(coverageCount, 30);
  }
  for (const contextEntry of dataset.contexts) {
    assert.equal(Object.hasOwn(contextEntry.context, "positionId"), false);
    assert.equal(Object.hasOwn(contextEntry.context, "index"), false);
    assert.equal(Object.hasOwn(contextEntry.context, "nodeKey"), false);
    assert.equal(JSON.stringify(contextEntry.context).includes("large-repeat-position"), false);
  }
  assert.equal(
    new Set(dataset.contexts.map((contextEntry) => JSON.stringify(contextEntry.context))).size,
    100,
  );
  assert.equal(new Set(dataset.positions.map((positionEntry) => positionEntry.positionId)).size, 3000);
  assert.equal(dataset.metadata.positionIdentityIncludedInContext, false);
});

test("applies the declared repeat rule deterministically", () => {
  const dataset = createLargeRepeatDataset();
  assert.equal(dataset.metadata.repeatRule, "positionIndexModuloContextCount");
  assert.equal(dataset.metadata.positionsPerContextMinimum, 30);
  assert.equal(dataset.metadata.positionsPerContextMaximum, 30);
  for (const positionEntry of dataset.positions) {
    const expectedContextId = dataset.contexts[positionEntry.index % dataset.contexts.length].contextId;
    assert.equal(positionEntry.contextId, expectedContextId);
  }
});

test("creates byte-identical datasets on repeated calls", () => {
  for (const datasetName of FIXTURE_DATASET_NAMES) {
    const firstDataset = createFixtureDataset(datasetName);
    const secondDataset = createFixtureDataset(datasetName);
    assert.equal(JSON.stringify(firstDataset), JSON.stringify(secondDataset));
    assert.deepEqual(firstDataset, secondDataset);
  }
});

test("does not share mutable fixture objects across calls", () => {
  const firstUnique = createLargeUniqueDataset();
  const originalUniqueSource = firstUnique.cases[0].context.source;
  firstUnique.cases[0].context.source = "mutated";
  firstUnique.cases[0].caseId = "mutated";
  const secondUnique = createLargeUniqueDataset();
  assert.equal(secondUnique.cases[0].context.source, originalUniqueSource);
  assert.notEqual(secondUnique.cases[0].caseId, "mutated");

  const firstSmall = createSmallDataset();
  firstSmall.cases.find(
    (caseEntry) => caseEntry.caseId === "small-height-reported",
  ).heightReport.measurements[0].viewBox.width = 999;
  const secondSmall = createSmallDataset();
  assert.equal(
    secondSmall.cases.find(
      (caseEntry) => caseEntry.caseId === "small-height-reported",
    ).heightReport.measurements[0].viewBox.width,
    138,
  );

  const firstCache = createCacheOrderDataset();
  firstCache.requests[0].revision = 999;
  const secondCache = createCacheOrderDataset();
  assert.equal(secondCache.requests[0].revision, 1);

  const firstRace = createRaceDataset();
  firstRace.events[0].tick = 999;
  const secondRace = createRaceDataset();
  assert.equal(secondRace.events[0].tick, 0);

  const firstRepeat = createLargeRepeatDataset();
  firstRepeat.contexts[0].context.source = "mutated";
  const secondRepeat = createLargeRepeatDataset();
  assert.notEqual(secondRepeat.contexts[0].context.source, "mutated");
});

test("rejects invalid and oversized fixture options", () => {
  assert.throws(() => createLargeUniqueDataset({ count: 0 }), RangeError);
  assert.throws(() => createLargeUniqueDataset({ count: 10001 }), RangeError);
  assert.throws(() => createLargeUniqueDataset({ count: 3.5 }), TypeError);
  assert.throws(() => createLargeUniqueDataset({ count: "3200" }), TypeError);
  assert.throws(() => createLargeUniqueDataset({ count: Number.MAX_SAFE_INTEGER }), RangeError);
  assert.throws(() => createLargeUniqueDataset({ count: Number.POSITIVE_INFINITY }), TypeError);
  assert.throws(() => createLargeUniqueDataset({ count: 3200, extra: true }), TypeError);
  assert.throws(() => createLargeRepeatDataset({ positions: 10001 }), RangeError);
  assert.throws(() => createLargeRepeatDataset({ positions: 5, contexts: 6 }), RangeError);
  assert.throws(() => createLargeRepeatDataset({ contexts: 1001 }), RangeError);
  assert.throws(() => createLargeRepeatDataset({ positions: 3000, contexts: 0 }), RangeError);
  assert.throws(() => createLargeRepeatDataset({ positions: 3000.5 }), TypeError);
  assert.throws(() => createLargeRepeatDataset({ positions: 3000, contexts: 100, extra: true }), TypeError);
  assert.throws(() => createCacheOrderDataset({ count: 1 }), TypeError);
  assert.throws(() => createRaceDataset(null), TypeError);
});

test("keeps every fixture dataset pure JSON data", () => {
  for (const datasetName of FIXTURE_DATASET_NAMES) {
    const dataset = createFixtureDataset(datasetName);
    assert.deepEqual(JSON.parse(JSON.stringify(dataset)), dataset);
  }
});

test("resolves datasets by name through both creation entry points", () => {
  for (const datasetName of FIXTURE_DATASET_NAMES) {
    assert.equal(
      JSON.stringify(getFixtureDataset(datasetName)),
      JSON.stringify(createFixtureDataset(datasetName)),
    );
  }
  assert.equal(getFixtureDataset("large-unique", { count: 3201 }).cases.length, 3201);
});

test("does not claim compilation or real race verification anywhere", () => {
  const smallDataset = createSmallDataset();
  assert.equal(smallDataset.cases.every((caseEntry) => caseEntry.compilerValidation === "not-run"), true);
  const raceDataset = createRaceDataset();
  assert.equal(raceDataset.schedulerImplemented, false);
  assert.equal(raceDataset.realRaceVerified, false);
  assert.equal(raceDataset.metadata.realRaceVerified, false);
  assert.equal(raceDataset.metadata.simulationImplemented, false);
  assert.equal(raceDataset.metadata.timersUsed, false);
});
