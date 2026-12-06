import { createResourceProjectDataset } from "./resource-project.mjs";

export const FIXTURE_SCHEMA_VERSION = 1;

export const HEIGHT_SOURCE = 'f " Riemann 可积" arrow.r.double f " Lebesgue 可积",';

const HEIGHT_MEASUREMENT_SEEDS = [
  {
    viewBox: { x: 0, y: 0, width: 138, height: 13 },
    inkBounds: { x: null, y: -0.7290410995, width: null, height: 13.7290410995 },
    units: { viewBox: "svg-user-unit", inkBounds: "svg-user-unit", cssPixels: null },
  },
  {
    viewBox: { x: 0, y: 0, width: 329, height: 13 },
    inkBounds: { x: null, y: -0.7550401688, width: null, height: 13.7030410767 },
    units: { viewBox: "svg-user-unit", inkBounds: "svg-user-unit", cssPixels: null },
  },
];

export const HEIGHT_MEASUREMENTS = Object.freeze(
  HEIGHT_MEASUREMENT_SEEDS.map((measurementEntry) =>
    Object.freeze({
      viewBox: Object.freeze({ ...measurementEntry.viewBox }),
      inkBounds: Object.freeze({ ...measurementEntry.inkBounds }),
      units: Object.freeze({ ...measurementEntry.units }),
    }),
  ),
);

export const FIXTURE_DATASET_NAMES = Object.freeze([
  "small",
  "cache-order",
  "race",
  "large-unique",
  "large-repeat",
  "resource-project",
]);

const DEFAULT_UNIQUE_CASE_COUNT = 3200;
const MAXIMUM_UNIQUE_CASE_COUNT = 10000;
const DEFAULT_REPEAT_POSITION_COUNT = 3000;
const DEFAULT_REPEAT_CONTEXT_COUNT = 100;
const MAXIMUM_REPEAT_POSITION_COUNT = 10000;
const MAXIMUM_REPEAT_CONTEXT_COUNT = 1000;

const SOURCE_MODES = Object.freeze(["raw", "math"]);
const DISPLAY_MODES = Object.freeze(["inline", "block"]);

const CACHE_VARIANTS = Object.freeze([
  Object.freeze({ variantId: "base", appliedOverrides: Object.freeze({}) }),
  Object.freeze({ variantId: "template", appliedOverrides: Object.freeze({ templateVersion: 2 }) }),
  Object.freeze({ variantId: "font", appliedOverrides: Object.freeze({ fontDigest: "fixture-fonts-alt" }) }),
  Object.freeze({ variantId: "preset", appliedOverrides: Object.freeze({ presetDigest: "fixture-preset-alt" }) }),
  Object.freeze({ variantId: "theme", appliedOverrides: Object.freeze({ themeVersion: 2 }) }),
]);

function padIdentifier(value, width) {
  return String(value).padStart(width, "0");
}

function assertOptionObject(options, allowedOptionKeys, datasetId) {
  if (typeof options !== "object" || options === null || Array.isArray(options)) {
    throw new TypeError(`${datasetId} options must be a plain object`);
  }
  for (const optionKey of Object.keys(options)) {
    if (!allowedOptionKeys.includes(optionKey)) {
      throw new TypeError(`${datasetId} does not accept option ${optionKey}`);
    }
  }
}

function readBoundedSafeInteger(options, optionKey, fallbackValue, minimumValue, maximumValue, datasetId) {
  const suppliedValue = options[optionKey];
  const resolvedValue = suppliedValue === undefined ? fallbackValue : suppliedValue;
  if (typeof resolvedValue !== "number" || !Number.isSafeInteger(resolvedValue)) {
    throw new TypeError(`${datasetId} option ${optionKey} must be a safe integer`);
  }
  if (resolvedValue < minimumValue || resolvedValue > maximumValue) {
    throw new RangeError(
      `${datasetId} option ${optionKey} must be between ${minimumValue} and ${maximumValue}`,
    );
  }
  return resolvedValue;
}

function cloneHeightMeasurements() {
  return HEIGHT_MEASUREMENTS.map((measurementEntry) => ({
    viewBox: { ...measurementEntry.viewBox },
    inkBounds: { ...measurementEntry.inkBounds },
    units: { ...measurementEntry.units },
  }));
}

function createCompileContext(configuration) {
  return {
    source: configuration.source,
    inputs: { ...(configuration.inputs ?? {}) },
    mode: configuration.mode ?? "math",
    display: configuration.display ?? "inline",
    templateId: "fixture-template-typst",
    templateVersion: configuration.templateVersion ?? 1,
    preambleDigest: "fixture-preamble-v1",
    presetDigest: configuration.presetDigest ?? "fixture-preset-default",
    fontDigest: configuration.fontDigest ?? "fixture-fonts-default",
    dependencyDigest: "fixture-dependencies-none",
    resources: [],
    format: "svg",
    textSize: 13,
    displayScale: 1,
    colorMode: "light",
    baselinePolicy: "typst-default",
    maxWidth: null,
    hostPostProcessVersion: 1,
    themeId: "fixture-theme-default",
    themeVersion: configuration.themeVersion ?? 1,
  };
}

function finalizeFixtureDataset(datasetId, datasetBody, datasetMetadata) {
  const dataset = {
    schemaVersion: FIXTURE_SCHEMA_VERSION,
    datasetId,
    validationState: "uncompiled",
    compilerValidation: "not-run",
    expectedKind: "design",
    ...datasetBody,
  };
  dataset.metadata = {
    schemaVersion: FIXTURE_SCHEMA_VERSION,
    datasetId,
    validationState: "uncompiled",
    compilerValidation: "not-run",
    expectedKind: "design",
    fixtureOnly: true,
    compilerExecuted: false,
    deterministic: true,
    environmentDependent: false,
    randomnessUsed: false,
    generatedAt: null,
    generatedBy: "scripts/test/fixtures.mjs",
    ...datasetMetadata,
  };
  return dataset;
}

function createSmallCases() {
  return [
    {
      caseId: "small-inline-normal",
      category: "normal",
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: { artifactFormat: "svg", pageCountAtLeast: 1, diagnosticSeverity: null },
      context: createCompileContext({ source: "a + b", mode: "math", display: "inline" }),
    },
    {
      caseId: "small-block-normal",
      category: "normal",
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: { artifactFormat: "svg", pageCountAtLeast: 1, diagnosticSeverity: null },
      context: createCompileContext({
        source: "sum_(i=1)^n i = (n(n+1))/2",
        mode: "math",
        display: "block",
      }),
    },
    {
      caseId: "small-compile-error",
      category: "compile-error",
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: {
        artifactFormat: null,
        pageCountAtLeast: 0,
        outcome: "compile-error",
        diagnosticSeverity: "error",
      },
      context: createCompileContext({ source: "a +", mode: "math", display: "inline" }),
    },
    {
      caseId: "small-cjk",
      category: "cjk",
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: { artifactFormat: "svg", pageCountAtLeast: 1, diagnosticSeverity: null },
      context: createCompileContext({
        source: 'a + "中文可积"',
        mode: "math",
        display: "inline",
      }),
    },
    {
      caseId: "small-raw",
      category: "raw",
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: { artifactFormat: "svg", pageCountAtLeast: 1, diagnosticSeverity: null },
      context: createCompileContext({
        source: "#set page(width: auto, height: auto)\n$ a + b $",
        mode: "raw",
        display: "block",
      }),
    },
    {
      caseId: "small-height-reported",
      category: "height",
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: {
        artifactFormat: "svg",
        pageCountAtLeast: 1,
        fixState: "reported-not-fixed",
        reproduced: false,
      },
      context: createCompileContext({ source: HEIGHT_SOURCE, mode: "math", display: "block" }),
      heightReport: {
        reported: true,
        fixed: false,
        reproduced: false,
        evidence: "user-declared-screenshot-unverified",
        measurementUnit: "svg-user-unit",
        convertedToCssPixels: false,
        cssPixelComparison: null,
        naturalSizePt: null,
        measurements: cloneHeightMeasurements(),
      },
    },
  ];
}

export function createSmallDataset(options = {}) {
  assertOptionObject(options, [], "small");
  const cases = createSmallCases();
  return finalizeFixtureDataset(
    "small",
    { cases, heightCaseId: "small-height-reported" },
    {
      caseCount: cases.length,
      categories: ["normal", "compile-error", "cjk", "raw", "height"],
      heightCaseId: "small-height-reported",
      heightReported: true,
      heightFixed: false,
    },
  );
}

function createCacheOrderContexts() {
  const contexts = [];
  for (const sourceMode of SOURCE_MODES) {
    for (const displayMode of DISPLAY_MODES) {
      for (const cacheVariant of CACHE_VARIANTS) {
        contexts.push({
          contextId: `cache-order-${sourceMode}-${displayMode}-${cacheVariant.variantId}`,
          variantId: cacheVariant.variantId,
          variantDimensions: Object.keys(cacheVariant.appliedOverrides),
          compilerValidation: "not-run",
          context: createCompileContext({
            source: "a + b",
            mode: sourceMode,
            display: displayMode,
            ...cacheVariant.appliedOverrides,
          }),
        });
      }
    }
  }
  return contexts;
}

function createInterleavedRequests(contexts) {
  const orderedContexts = [];
  let headIndex = 0;
  let tailIndex = contexts.length - 1;
  while (headIndex <= tailIndex) {
    orderedContexts.push(contexts[headIndex]);
    if (headIndex !== tailIndex) {
      orderedContexts.push(contexts[tailIndex]);
    }
    headIndex += 1;
    tailIndex -= 1;
  }
  return orderedContexts.map((contextEntry, requestIndex) => ({
    requestId: `cache-order-request-${padIdentifier(requestIndex, 2)}`,
    consumerId: "fixture-consumer-cache-order",
    revision: requestIndex + 1,
    contextId: contextEntry.contextId,
    variantId: contextEntry.variantId,
  }));
}

export function createCacheOrderDataset(options = {}) {
  assertOptionObject(options, [], "cache-order");
  const contexts = createCacheOrderContexts();
  const requests = createInterleavedRequests(contexts);
  const completionOrder = [...requests].reverse().map((requestEntry) => requestEntry.requestId);
  return finalizeFixtureDataset(
    "cache-order",
    { contexts, requests, completionOrder },
    {
      source: "a + b",
      contextCount: contexts.length,
      requestCount: requests.length,
      sourceModes: [...SOURCE_MODES],
      displayModes: [...DISPLAY_MODES],
      variantIds: CACHE_VARIANTS.map((cacheVariant) => cacheVariant.variantId),
      requestPattern: "interleaved-forward-reverse",
      completionPattern: "reverse-request-order",
      sameSourceOnly: true,
    },
  );
}

function createRaceConsumers() {
  return [
    {
      consumerId: "fixture-consumer-order",
      nodeKey: "fixture-node-order",
      revisions: [1, 2, 3, 4, 5],
    },
    {
      consumerId: "fixture-consumer-shared-a",
      nodeKey: "fixture-node-shared-a",
      revisions: [1],
    },
    {
      consumerId: "fixture-consumer-shared-b",
      nodeKey: "fixture-node-shared-b",
      revisions: [1],
    },
    {
      consumerId: "fixture-consumer-destroy",
      nodeKey: "fixture-node-destroy",
      revisions: [1, 2],
    },
    {
      consumerId: "fixture-consumer-cancel",
      nodeKey: "fixture-node-cancel",
      revisions: [1],
    },
  ];
}

function createRaceJobs() {
  const jobs = [];
  for (let revision = 1; revision <= 5; revision += 1) {
    jobs.push({
      jobId: `fixture-job-order-${revision}`,
      contextId: `race-context-order-${revision}`,
      generation: 1,
      subscriberConsumerIds: ["fixture-consumer-order"],
      deduplicated: false,
    });
  }
  jobs.push({
    jobId: "fixture-job-shared",
    contextId: "race-context-shared",
    generation: 1,
    subscriberConsumerIds: ["fixture-consumer-shared-a", "fixture-consumer-shared-b"],
    deduplicated: true,
  });
  jobs.push({
    jobId: "fixture-job-destroy-1",
    contextId: "race-context-destroy-1",
    generation: 1,
    subscriberConsumerIds: ["fixture-consumer-destroy"],
    deduplicated: false,
  });
  jobs.push({
    jobId: "fixture-job-destroy-2",
    contextId: "race-context-destroy-2",
    generation: 2,
    subscriberConsumerIds: ["fixture-consumer-destroy"],
    deduplicated: false,
  });
  jobs.push({
    jobId: "fixture-job-cancel",
    contextId: "race-context-cancel",
    generation: 1,
    subscriberConsumerIds: ["fixture-consumer-cancel"],
    deduplicated: false,
  });
  return jobs;
}

function createRaceEvent(sequence, scenarioId, tick, kind, details) {
  return {
    eventId: `race-event-${padIdentifier(sequence, 3)}`,
    scenarioId,
    tick,
    kind,
    ...details,
  };
}

function createRaceEvents() {
  const events = [];
  const orderScenarioId = "out-of-order-completion";
  for (let revision = 1; revision <= 5; revision += 1) {
    events.push(
      createRaceEvent(events.length, orderScenarioId, revision - 1, "submit", {
        consumerId: "fixture-consumer-order",
        revision,
        jobId: `fixture-job-order-${revision}`,
        generation: 1,
        contextId: `race-context-order-${revision}`,
      }),
    );
  }
  const orderCompletions = [
    { revision: 3, tick: 10, designDisposition: "discard-stale", delivered: false },
    { revision: 1, tick: 11, designDisposition: "discard-stale", delivered: false },
    { revision: 5, tick: 12, designDisposition: "accept", delivered: true },
    { revision: 2, tick: 13, designDisposition: "discard-stale", delivered: false },
    { revision: 4, tick: 14, designDisposition: "discard-stale", delivered: false },
  ];
  for (const completionEntry of orderCompletions) {
    events.push(
      createRaceEvent(events.length, orderScenarioId, completionEntry.tick, "complete", {
        consumerId: "fixture-consumer-order",
        revision: completionEntry.revision,
        jobId: `fixture-job-order-${completionEntry.revision}`,
        generation: 1,
        outcome: "success",
        designDisposition: completionEntry.designDisposition,
        deliveredConsumerIds: completionEntry.delivered ? ["fixture-consumer-order"] : [],
      }),
    );
  }

  const sharedScenarioId = "shared-job-cancel";
  events.push(
    createRaceEvent(events.length, sharedScenarioId, 20, "submit", {
      consumerId: "fixture-consumer-shared-a",
      revision: 1,
      jobId: "fixture-job-shared",
      generation: 1,
      contextId: "race-context-shared",
    }),
  );
  events.push(
    createRaceEvent(events.length, sharedScenarioId, 21, "submit", {
      consumerId: "fixture-consumer-shared-b",
      revision: 1,
      jobId: "fixture-job-shared",
      generation: 1,
      contextId: "race-context-shared",
    }),
  );
  events.push(
    createRaceEvent(events.length, sharedScenarioId, 22, "cancel", {
      consumerId: "fixture-consumer-shared-a",
      revision: 1,
      jobId: "fixture-job-shared",
      generation: 1,
      cancellation: "consumer",
    }),
  );
  events.push(
    createRaceEvent(events.length, sharedScenarioId, 23, "complete", {
      jobId: "fixture-job-shared",
      generation: 1,
      outcome: "success",
      designDisposition: "accept",
      deliveredConsumerIds: ["fixture-consumer-shared-b"],
      suppressedConsumerIds: ["fixture-consumer-shared-a"],
      jobCancelSent: false,
    }),
  );
  events.push(
    createRaceEvent(events.length, sharedScenarioId, 23, "settle", {
      consumerId: "fixture-consumer-shared-a",
      revision: 1,
      jobId: "fixture-job-shared",
      generation: 1,
      outcome: "cancelled",
      reason: "consumer",
    }),
  );

  const destroyScenarioId = "destroy-generation";
  events.push(
    createRaceEvent(events.length, destroyScenarioId, 30, "submit", {
      consumerId: "fixture-consumer-destroy",
      revision: 1,
      jobId: "fixture-job-destroy-1",
      generation: 1,
      contextId: "race-context-destroy-1",
    }),
  );
  events.push(
    createRaceEvent(events.length, destroyScenarioId, 31, "destroy", {
      jobId: "fixture-job-destroy-1",
      generation: 1,
      nextGeneration: 2,
      terminatedWorkerInstanceId: "fixture-worker-1",
    }),
  );
  events.push(
    createRaceEvent(events.length, destroyScenarioId, 31, "settle", {
      consumerId: "fixture-consumer-destroy",
      revision: 1,
      jobId: "fixture-job-destroy-1",
      generation: 1,
      outcome: "cancelled",
      reason: "worker-restart",
    }),
  );
  events.push(
    createRaceEvent(events.length, destroyScenarioId, 32, "submit", {
      consumerId: "fixture-consumer-destroy",
      revision: 2,
      jobId: "fixture-job-destroy-2",
      generation: 2,
      contextId: "race-context-destroy-2",
    }),
  );
  events.push(
    createRaceEvent(events.length, destroyScenarioId, 33, "complete", {
      jobId: "fixture-job-destroy-1",
      generation: 1,
      revision: 1,
      outcome: "success",
      designDisposition: "rejected-old-generation",
      deliveredConsumerIds: [],
    }),
  );
  events.push(
    createRaceEvent(events.length, destroyScenarioId, 34, "complete", {
      consumerId: "fixture-consumer-destroy",
      jobId: "fixture-job-destroy-2",
      generation: 2,
      revision: 2,
      outcome: "success",
      designDisposition: "accept",
      deliveredConsumerIds: ["fixture-consumer-destroy"],
    }),
  );

  const cancelScenarioId = "cancel-in-flight";
  events.push(
    createRaceEvent(events.length, cancelScenarioId, 40, "submit", {
      consumerId: "fixture-consumer-cancel",
      revision: 1,
      jobId: "fixture-job-cancel",
      generation: 1,
      contextId: "race-context-cancel",
    }),
  );
  events.push(
    createRaceEvent(events.length, cancelScenarioId, 41, "cancel", {
      consumerId: "fixture-consumer-cancel",
      revision: 1,
      jobId: "fixture-job-cancel",
      generation: 1,
      cancellation: "consumer",
      preempted: false,
    }),
  );
  events.push(
    createRaceEvent(events.length, cancelScenarioId, 42, "complete", {
      jobId: "fixture-job-cancel",
      generation: 1,
      revision: 1,
      outcome: "success",
      designDisposition: "discarded-after-consumer-cancel",
      deliveredConsumerIds: [],
      suppressedConsumerIds: ["fixture-consumer-cancel"],
      jobCancelSent: true,
      preempted: false,
    }),
  );
  events.push(
    createRaceEvent(events.length, cancelScenarioId, 42, "settle", {
      consumerId: "fixture-consumer-cancel",
      revision: 1,
      jobId: "fixture-job-cancel",
      generation: 1,
      outcome: "cancelled",
      reason: "consumer",
    }),
  );
  return events;
}

function createRaceScenarios(events) {
  const scenarioBoundaries = [
    {
      scenarioId: "out-of-order-completion",
      startSequence: 0,
      endSequence: 9,
      completionOrder: [
        "race-event-005",
        "race-event-006",
        "race-event-007",
        "race-event-008",
        "race-event-009",
      ],
      designExpectation: {
        acceptedRevision: 5,
        discardedRevisions: [1, 2, 3, 4],
        staleCompletionAccepted: false,
      },
    },
    {
      scenarioId: "shared-job-cancel",
      startSequence: 10,
      endSequence: 14,
      completionOrder: ["race-event-013"],
      designExpectation: {
        sharedJobId: "fixture-job-shared",
        cancelledConsumerId: "fixture-consumer-shared-a",
        survivingConsumerId: "fixture-consumer-shared-b",
        survivingOutcome: "success",
        jobCancelSent: false,
      },
    },
    {
      scenarioId: "destroy-generation",
      startSequence: 15,
      endSequence: 20,
      completionOrder: ["race-event-019", "race-event-020"],
      designExpectation: {
        destroyedGeneration: 1,
        restartedGeneration: 2,
        lateResultAccepted: false,
        settledReason: "worker-restart",
      },
    },
    {
      scenarioId: "cancel-in-flight",
      startSequence: 21,
      endSequence: 24,
      completionOrder: ["race-event-023"],
      designExpectation: {
        preempted: false,
        jobCancelSent: true,
        deliveredAfterCancel: false,
      },
    },
  ];
  return scenarioBoundaries.map((boundaryEntry) => ({
    scenarioId: boundaryEntry.scenarioId,
    eventIds: events
      .slice(boundaryEntry.startSequence, boundaryEntry.endSequence + 1)
      .map((eventEntry) => eventEntry.eventId),
    completionOrder: [...boundaryEntry.completionOrder],
    designExpectation: { ...boundaryEntry.designExpectation },
  }));
}

export function createRaceDataset(options = {}) {
  assertOptionObject(options, [], "race");
  const consumers = createRaceConsumers();
  const jobs = createRaceJobs();
  const events = createRaceEvents();
  const scenarios = createRaceScenarios(events);
  return finalizeFixtureDataset(
    "race",
    {
      consumers,
      jobs,
      events,
      scenarios,
      schedulerImplemented: false,
      realRaceVerified: false,
      timersUsed: false,
      completionControl: "declared-event-order",
      eventModelOnly: true,
    },
    {
      consumerCount: consumers.length,
      jobCount: jobs.length,
      eventCount: events.length,
      scenarioCount: scenarios.length,
      schedulerImplemented: false,
      simulationImplemented: false,
      realConcurrency: false,
      realRaceVerified: false,
      timersUsed: false,
      eventModelOnly: true,
      completionControl: "declared-event-order",
    },
  );
}

function createLargeUniqueCases(caseCount) {
  const cases = [];
  for (let caseIndex = 0; caseIndex < caseCount; caseIndex += 1) {
    const display = caseIndex % 2 === 0 ? "inline" : "block";
    const source = display === "inline" ? `x + ${caseIndex + 1}` : `x_(${caseIndex + 1})`;
    cases.push({
      caseId: `large-unique-${padIdentifier(caseIndex, 4)}`,
      index: caseIndex,
      compilerValidation: "not-run",
      expectedKind: "design",
      expected: { artifactFormat: "svg", pageCountAtLeast: 1 },
      context: createCompileContext({ source, mode: "math", display }),
    });
  }
  return cases;
}

export function createLargeUniqueDataset(options = {}) {
  assertOptionObject(options, ["count"], "large-unique");
  const caseCount = readBoundedSafeInteger(
    options,
    "count",
    DEFAULT_UNIQUE_CASE_COUNT,
    1,
    MAXIMUM_UNIQUE_CASE_COUNT,
    "large-unique",
  );
  const cases = createLargeUniqueCases(caseCount);
  return finalizeFixtureDataset(
    "large-unique",
    { cases },
    {
      caseCount: cases.length,
      defaultCaseCount: DEFAULT_UNIQUE_CASE_COUNT,
      maximumCaseCount: MAXIMUM_UNIQUE_CASE_COUNT,
      uniqueCaseIds: true,
      uniqueSources: true,
      sourcePatterns: ["x + number", "x_(number)"],
      displays: ["inline", "block"],
    },
  );
}

function createLargeRepeatContexts(contextCount) {
  const contexts = [];
  for (let contextIndex = 0; contextIndex < contextCount; contextIndex += 1) {
    const rawContext = contextIndex % 3 === 0;
    const display = rawContext ? "block" : contextIndex % 2 === 0 ? "inline" : "block";
    const mode = rawContext ? "raw" : "math";
    const source = rawContext
      ? `#set page(width: auto, height: auto)\n$ x + ${contextIndex + 1} $`
      : display === "inline"
        ? `x + ${contextIndex + 1}`
        : `x_(${contextIndex + 1})`;
    contexts.push({
      contextId: `large-repeat-context-${padIdentifier(contextIndex, 3)}`,
      compilerValidation: "not-run",
      expectedKind: "design",
      context: createCompileContext({
        source,
        mode,
        display,
        templateVersion: 1 + (contextIndex % 4),
        fontDigest: `fixture-fonts-${contextIndex % 3}`,
        presetDigest: `fixture-preset-${contextIndex % 5}`,
        themeVersion: 1 + (contextIndex % 2),
      }),
    });
  }
  return contexts;
}

function createLargeRepeatPositions(positionCount, contextCount) {
  const positions = [];
  for (let positionIndex = 0; positionIndex < positionCount; positionIndex += 1) {
    const contextIndex = positionIndex % contextCount;
    positions.push({
      positionId: `large-repeat-position-${padIdentifier(positionIndex, 4)}`,
      index: positionIndex,
      nodeKey: `fixture-node-${padIdentifier(positionIndex, 4)}`,
      contextId: `large-repeat-context-${padIdentifier(contextIndex, 3)}`,
    });
  }
  return positions;
}

export function createLargeRepeatDataset(options = {}) {
  assertOptionObject(options, ["positions", "contexts"], "large-repeat");
  const positionCount = readBoundedSafeInteger(
    options,
    "positions",
    DEFAULT_REPEAT_POSITION_COUNT,
    1,
    MAXIMUM_REPEAT_POSITION_COUNT,
    "large-repeat",
  );
  const contextCount = readBoundedSafeInteger(
    options,
    "contexts",
    DEFAULT_REPEAT_CONTEXT_COUNT,
    1,
    MAXIMUM_REPEAT_CONTEXT_COUNT,
    "large-repeat",
  );
  if (positionCount < contextCount) {
    throw new RangeError("large-repeat positions must be at least contexts");
  }
  const contexts = createLargeRepeatContexts(contextCount);
  const positions = createLargeRepeatPositions(positionCount, contextCount);
  const coverageCounts = new Map(contexts.map((contextEntry) => [contextEntry.contextId, 0]));
  for (const positionEntry of positions) {
    coverageCounts.set(positionEntry.contextId, coverageCounts.get(positionEntry.contextId) + 1);
  }
  const coverageValues = [...coverageCounts.values()];
  return finalizeFixtureDataset(
    "large-repeat",
    { contexts, positions },
    {
      positionCount: positions.length,
      contextCount: contexts.length,
      defaultPositionCount: DEFAULT_REPEAT_POSITION_COUNT,
      defaultContextCount: DEFAULT_REPEAT_CONTEXT_COUNT,
      maximumPositionCount: MAXIMUM_REPEAT_POSITION_COUNT,
      maximumContextCount: MAXIMUM_REPEAT_CONTEXT_COUNT,
      repeatRule: "positionIndexModuloContextCount",
      positionsPerContextMinimum: Math.min(...coverageValues),
      positionsPerContextMaximum: Math.max(...coverageValues),
      fullContextFields: Object.keys(contexts[0].context),
      positionIdentityFields: ["positionId", "index", "nodeKey"],
      positionIdentityIncludedInContext: false,
    },
  );
}

const DATASET_FACTORIES = {
  small: createSmallDataset,
  "cache-order": createCacheOrderDataset,
  race: createRaceDataset,
  "large-unique": createLargeUniqueDataset,
  "large-repeat": createLargeRepeatDataset,
  "resource-project": createResourceProjectDataset,
};

export function listFixtureDatasets() {
  return [...FIXTURE_DATASET_NAMES];
}

export function createFixtureDataset(datasetName, options = {}) {
  if (typeof datasetName !== "string" || !Object.hasOwn(DATASET_FACTORIES, datasetName)) {
    throw new TypeError(
      `unknown fixture dataset ${String(datasetName)}; expected one of ${FIXTURE_DATASET_NAMES.join(", ")}`,
    );
  }
  return DATASET_FACTORIES[datasetName](options);
}

export function getFixtureDataset(datasetName, options = {}) {
  return createFixtureDataset(datasetName, options);
}
