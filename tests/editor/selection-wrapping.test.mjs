import assert from "node:assert/strict";
import test from "node:test";
import {
  defaultSelectionWrapPairs,
  installSelectionWrapping,
  planSelectionWrap,
} from "../../src/editor/selection-wrapping.ts";

const defaultPairEntries = Object.entries(defaultSelectionWrapPairs);

class FakeTextarea {
  #value = "";

  constructor(ownerDocument = undefined) {
    this.ownerDocument = ownerDocument;
    this.listeners = new Map();
    this.dispatches = [];
    this.focusCalls = 0;
    this.selectionWrites = [];
    this.rangeTextCalls = [];
    this.valueWrites = [];
    this.readOnly = false;
    this.disabled = false;
    this.isConnected = true;
    this.selectionStart = 0;
    this.selectionEnd = 0;
    this.selectionDirection = "none";
  }

  get value() {
    return this.#value;
  }

  set value(next) {
    this.valueWrites.push(next);
    this.#value = next;
  }

  addEventListener(type, listener) {
    if (!this.listeners.has(type)) this.listeners.set(type, new Set());
    this.listeners.get(type).add(listener);
  }

  removeEventListener(type, listener) {
    this.listeners.get(type)?.delete(listener);
  }

  dispatchEvent(event) {
    this.dispatches.push(event);
    const listeners = this.listeners.get(event.type);
    if (!listeners) return true;
    for (const listener of [...listeners]) listener.call(this, event);
    return true;
  }

  focus() {
    this.focusCalls += 1;
  }

  setSelectionRange(start, end, direction = "none") {
    this.selectionWrites.push({ start, end, direction });
    this.selectionStart = start;
    this.selectionEnd = end;
    this.selectionDirection = direction;
  }

  setRangeText(...args) {
    this.rangeTextCalls.push(args);
    const [text, start, end] = args;
    this.value = `${this.value.slice(0, start)}${text}${this.value.slice(end)}`;
    this.selectionStart = start + text.length;
    this.selectionEnd = start + text.length;
  }

  listenerCount(type) {
    return this.listeners.get(type)?.size ?? 0;
  }

  get inputEvents() {
    return this.dispatches.filter((event) => event.type === "input");
  }
}

function createTextarea(value) {
  const textarea = new FakeTextarea();
  textarea.value = value;
  textarea.valueWrites.length = 0;
  return textarea;
}

function select(textarea, start, end, direction = "none") {
  textarea.selectionStart = start;
  textarea.selectionEnd = end;
  textarea.selectionDirection = direction;
  textarea.selectionWrites.length = 0;
}

function replaceSelection(target, text) {
  const from = target.selectionStart;
  const to = target.selectionEnd;
  target.value = `${target.value.slice(0, from)}${text}${target.value.slice(to)}`;
  target.selectionStart = from + text.length;
  target.selectionEnd = from + text.length;
}

function createNativeDocument(textarea) {
  const document = {
    commandCalls: [],
    execCommand(command, showUI, value) {
      document.commandCalls.push({
        command,
        showUI,
        value,
        focusCallsAtCall: textarea.focusCalls,
      });
      if (command !== "insertText" && command !== "delete") return false;
      replaceSelection(textarea, value);
      textarea.dispatchEvent({ type: "input" });
      return true;
    },
  };
  return document;
}

function pressKey(textarea, key, init = {}) {
  const event = {
    type: "keydown",
    stopPropagation() {},
    key,
    keyCode: init.keyCode ?? 0,
    isComposing: init.isComposing ?? false,
    ctrlKey: init.ctrlKey ?? false,
    metaKey: init.metaKey ?? false,
    altKey: init.altKey ?? false,
    shiftKey: init.shiftKey ?? false,
    repeat: init.repeat ?? false,
    defaultPrevented: init.defaultPrevented ?? false,
    preventDefault() {
      event.defaultPrevented = true;
    },
  };
  textarea.dispatchEvent(event);
  return event;
}

test("default pairs wrap a non-empty selection for all six keys", () => {
  assert.deepEqual(
    new Set(Object.keys(defaultSelectionWrapPairs)),
    new Set(["(", "[", "{", "<", '"', "|"]),
  );
  for (const [open, close] of defaultPairEntries) {
    const plan = planSelectionWrap({
      value: "x$y",
      selectionStart: 1,
      selectionEnd: 2,
      selectionDirection: "forward",
      key: open,
    });
    assert.ok(plan, open);
    assert.equal(plan.from, 1);
    assert.equal(plan.to, 2);
    assert.equal(plan.text, `${open}$${close}`);
    assert.equal(plan.expectedValue, `x${open}$${close}y`);
    assert.equal(plan.selectionStart, 2);
    assert.equal(plan.selectionEnd, 3);
    assert.equal(plan.selectionDirection, "forward");
  }
});

test("empty selections never wrap", () => {
  for (const [open] of defaultPairEntries) {
    for (const position of [0, 1, 3]) {
      assert.equal(
        planSelectionWrap({
          value: "abd",
          selectionStart: position,
          selectionEnd: position,
          key: open,
        }),
        null,
        `${open} at ${position}`,
      );
    }
  }
  assert.equal(
    planSelectionWrap({ value: "", selectionStart: 0, selectionEnd: 0, key: "(" }),
    null,
  );
});

test("CJK and CRLF source text is copied byte for byte", () => {
  const value = "行一\r\n行二\rline3";
  const plan = planSelectionWrap({
    value,
    selectionStart: 0,
    selectionEnd: 6,
    selectionDirection: "backward",
    key: "(",
  });
  assert.ok(plan);
  assert.equal(plan.text, "(行一\r\n行二)");
  assert.equal(plan.expectedValue, "(行一\r\n行二)\rline3");
  assert.equal(plan.selectionStart, 1);
  assert.equal(plan.selectionEnd, 7);
  assert.equal(plan.selectionDirection, "backward");
  assert.equal(
    plan.expectedValue.slice(plan.selectionStart, plan.selectionEnd),
    "行一\r\n行二",
  );
  const whole = planSelectionWrap({
    value,
    selectionStart: 0,
    selectionEnd: value.length,
    key: "<",
  });
  assert.equal(whole.text, `<${value}>`);
  assert.equal(whole.expectedValue, `<${value}>`);
});

test("surrogate pairs stay intact and split boundaries are rejected", () => {
  const value = "a😀b";
  assert.equal(value.length, 4);
  const whole = planSelectionWrap({
    value,
    selectionStart: 1,
    selectionEnd: 3,
    key: "[",
  });
  assert.ok(whole);
  assert.equal(whole.text, "[😀]");
  assert.equal(whole.expectedValue, "a[😀]b");
  assert.equal(whole.selectionStart, 2);
  assert.equal(whole.selectionEnd, 4);
  assert.equal(
    planSelectionWrap({ value, selectionStart: 2, selectionEnd: 3, key: "[" }),
    null,
  );
  assert.equal(
    planSelectionWrap({ value, selectionStart: 1, selectionEnd: 2, key: "[" }),
    null,
  );
  assert.equal(
    planSelectionWrap({ value, selectionStart: 2, selectionEnd: 4, key: "[" }),
    null,
  );
  const trailing = planSelectionWrap({
    value,
    selectionStart: 3,
    selectionEnd: 4,
    key: "{",
  });
  assert.equal(trailing.expectedValue, "a😀{b}");
});

test("non-safe or out-of-range offsets are rejected", () => {
  const value = "abcd";
  const rejected = [
    [-1, 2],
    [0, 5],
    [0, 1.5],
    [1.5, 3],
    [Number.NaN, 2],
    [0, Number.POSITIVE_INFINITY],
    [2, 1],
    [0, Number.MAX_SAFE_INTEGER],
    [0, -0.5],
  ];
  for (const [start, end] of rejected) {
    assert.equal(
      planSelectionWrap({
        value,
        selectionStart: start,
        selectionEnd: end,
        key: "(",
      }),
      null,
      `${start}..${end}`,
    );
  }
  assert.equal(
    planSelectionWrap({ value: 42, selectionStart: 0, selectionEnd: 1, key: "(" }),
    null,
  );
  assert.equal(
    planSelectionWrap({ value, selectionStart: 0, selectionEnd: 4, key: "(" })
      .expectedValue,
    "(abcd)",
  );
});

test("selection direction survives for forward, backward, and none", () => {
  const base = { value: "abcd", selectionStart: 1, selectionEnd: 3, key: "(" };
  const plan = planSelectionWrap({ ...base, selectionDirection: "backward" });
  assert.deepEqual([plan.selectionStart, plan.selectionEnd], [2, 4]);
  assert.equal(plan.selectionDirection, "backward");
  assert.equal(
    planSelectionWrap({ ...base, selectionDirection: "forward" })
      .selectionDirection,
    "forward",
  );
  assert.equal(planSelectionWrap({ ...base }).selectionDirection, "none");
  assert.equal(
    planSelectionWrap({ ...base, selectionDirection: "sideways" })
      .selectionDirection,
    "none",
  );
});

test("modifiers, IME, read-only, disabled, and unknown keys are not wrap intents", () => {
  const base = { value: "abcd", selectionStart: 1, selectionEnd: 3 };
  assert.ok(planSelectionWrap({ ...base, key: "<" }));
  assert.equal(planSelectionWrap({ ...base, key: "(", ctrlKey: true }), null);
  assert.equal(planSelectionWrap({ ...base, key: "(", metaKey: true }), null);
  assert.equal(planSelectionWrap({ ...base, key: "(", altKey: true }), null);
  assert.equal(planSelectionWrap({ ...base, key: "(", isComposing: true }), null);
  assert.equal(planSelectionWrap({ ...base, key: "(", keyCode: 229 }), null);
  assert.equal(planSelectionWrap({ ...base, key: "(", readOnly: true }), null);
  assert.equal(planSelectionWrap({ ...base, key: "(", disabled: true }), null);
  assert.equal(planSelectionWrap({ ...base, key: "x" }), null);
  assert.equal(planSelectionWrap({ ...base, key: "" }), null);
  assert.equal(planSelectionWrap({ ...base, key: "ab" }), null);
  assert.equal(planSelectionWrap({ ...base, key: "😀" }), null);
  assert.equal(planSelectionWrap({ ...base, key: "Enter" }), null);
  assert.equal(planSelectionWrap({ ...base, key: "Process" }), null);
});

test("custom pairs override the default set", () => {
  const wrapped = planSelectionWrap({
    value: "ab",
    selectionStart: 0,
    selectionEnd: 2,
    key: "(",
    pairs: { "(": ")" },
  });
  assert.equal(wrapped.text, "(ab)");
  assert.equal(
    planSelectionWrap({
      value: "ab",
      selectionStart: 0,
      selectionEnd: 2,
      key: "[",
      pairs: { "(": ")" },
    }),
    null,
  );
  assert.equal(
    planSelectionWrap({
      value: "ab",
      selectionStart: 0,
      selectionEnd: 2,
      key: "$",
      pairs: { $: "$$" },
    }).text,
    "$ab$$",
  );
});

test("native keydown wraps once through execCommand insertText and restores the inner selection", () => {
  const textarea = createTextarea("hello world");
  const document = createNativeDocument(textarea);
  textarea.ownerDocument = document;
  select(textarea, 6, 11);
  const controller = installSelectionWrapping(textarea);
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "hello (world)");
  assert.equal(document.commandCalls.length, 1);
  assert.deepEqual(document.commandCalls[0], {
    command: "insertText",
    showUI: false,
    value: "(world)",
    focusCallsAtCall: 1,
  });
  assert.equal(textarea.inputEvents.length, 1);
  assert.equal(textarea.rangeTextCalls.length, 0);
  assert.deepEqual(textarea.selectionWrites.at(-1), {
    start: 7,
    end: 12,
    direction: "none",
  });
  assert.equal(textarea.selectionStart, 7);
  assert.equal(textarea.selectionEnd, 12);
  controller.dispose();
});

test("shift-produced brackets still wrap and backward direction is restored", () => {
  const textarea = createTextarea("abcd");
  const document = createNativeDocument(textarea);
  textarea.ownerDocument = document;
  select(textarea, 1, 3, "backward");
  const controller = installSelectionWrapping(textarea);
  const event = pressKey(textarea, "<", { shiftKey: true });
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "a<bc>d");
  assert.equal(document.commandCalls[0].value, "<bc>");
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd], [2, 4]);
  assert.equal(textarea.selectionWrites.at(-1).direction, "backward");
  assert.equal(textarea.selectionDirection, "backward");
  controller.dispose();
});

test("injected insertText hook runs exactly once with the target and wrapped text", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 1, 3);
  const calls = [];
  const controller = installSelectionWrapping(textarea, {
    insertText(target, text) {
      calls.push({ target, text });
      replaceSelection(target, text);
      return true;
    },
  });
  const event = pressKey(textarea, "|");
  assert.equal(event.defaultPrevented, true);
  assert.equal(calls.length, 1);
  assert.equal(calls[0].target, textarea);
  assert.equal(calls[0].text, "|bc|");
  assert.equal(textarea.value, "a|bc|d");
  assert.equal(textarea.inputEvents.length, 0);
  assert.deepEqual(textarea.selectionWrites.at(-1), {
    start: 2,
    end: 4,
    direction: "none",
  });
  controller.dispose();
});

test("a missing execCommand keeps the text and selection and reports a failure", () => {
  const textarea = createTextarea("abcd");
  textarea.ownerDocument = {};
  select(textarea, 1, 3);
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    onFailure: (failure) => failures.push(failure),
  });
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "abcd");
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd], [1, 3]);
  assert.equal(textarea.valueWrites.length, 0);
  assert.equal(textarea.rangeTextCalls.length, 0);
  assert.equal(textarea.inputEvents.length, 0);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "exec-command-unavailable");
  assert.equal(failures[0].expectedValue, "a(bc)d");
  assert.equal(failures[0].actualValue, "abcd");
  assert.equal(failures[0].plan.text, "(bc)");
  controller.dispose();
});

test("execCommand returning false without writing reports rejection", () => {
  const textarea = createTextarea("abcd");
  textarea.ownerDocument = { execCommand: () => false };
  select(textarea, 1, 3);
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    onFailure: (failure) => failures.push(failure),
  });
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "abcd");
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd], [1, 3]);
  assert.equal(textarea.valueWrites.length, 0);
  assert.equal(textarea.rangeTextCalls.length, 0);
  assert.equal(textarea.inputEvents.length, 0);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "exec-command-rejected");
  controller.dispose();
});

test("a command that writes unexpected text is reported without any repair write", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 1, 3);
  const calls = [];
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    insertText(target, text) {
      calls.push(text);
      target.value = text;
      target.selectionStart = text.length;
      target.selectionEnd = text.length;
      return true;
    },
    onFailure: (failure) => failures.push(failure),
  });
  pressKey(textarea, "(");
  assert.equal(calls.length, 1);
  assert.equal(textarea.value, "(bc)");
  assert.equal(textarea.selectionWrites.length, 0);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "value-mismatch");
  assert.equal(failures[0].expectedValue, "a(bc)d");
  assert.equal(failures[0].actualValue, "(bc)");
  assert.equal(calls.length, 1);
  assert.equal(textarea.value, "(bc)");
  controller.dispose();
});

test("a throwing command is reported and leaves the value alone", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 1, 3);
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    insertText() {
      throw new Error("host refused");
    },
    onFailure: (failure) => failures.push(failure),
  });
  pressKey(textarea, "(");
  assert.equal(textarea.value, "abcd");
  assert.equal(textarea.valueWrites.length, 0);
  assert.equal(textarea.selectionWrites.length, 0);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "exec-command-threw");
  controller.dispose();
});

test("a target that becomes unusable right after insertion is reported", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 1, 3);
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    insertText(target, text) {
      target.value = `${target.value.slice(0, 1)}${text}${target.value.slice(3)}`;
      target.disabled = true;
      return true;
    },
    onFailure: (failure) => failures.push(failure),
  });
  pressKey(textarea, "(");
  assert.equal(textarea.value, "a(bc)d");
  assert.equal(textarea.selectionWrites.length, 0);
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "target-unavailable");
  controller.dispose();
});

test("focus that changes the selection aborts with a stale-selection failure", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 1, 3);
  textarea.focus = () => {
    textarea.focusCalls += 1;
    textarea.selectionStart = 0;
    textarea.selectionEnd = 0;
  };
  const failures = [];
  let inserts = 0;
  const controller = installSelectionWrapping(textarea, {
    insertText() {
      inserts += 1;
      return true;
    },
    onFailure: (failure) => failures.push(failure),
  });
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserts, 0);
  assert.equal(textarea.value, "abcd");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "stale-selection");
  controller.dispose();
});

test("composition start suppresses wrapping until composition end resets it", () => {
  const textarea = createTextarea("abcd");
  const document = createNativeDocument(textarea);
  textarea.ownerDocument = document;
  select(textarea, 0, 4);
  const controller = installSelectionWrapping(textarea);
  textarea.dispatchEvent({ type: "compositionstart" });
  let event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, false);
  assert.equal(textarea.value, "abcd");
  assert.equal(document.commandCalls.length, 0);
  event = pressKey(textarea, "(", { isComposing: true });
  assert.equal(event.defaultPrevented, false);
  event = pressKey(textarea, "(", { keyCode: 229 });
  assert.equal(event.defaultPrevented, false);
  textarea.dispatchEvent({ type: "compositionend" });
  event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "(abcd)");
  assert.equal(document.commandCalls.length, 1);
  controller.dispose();
});

test("read-only and disabled textareas are left to the host", () => {
  for (const flag of ["readOnly", "disabled"]) {
    const textarea = createTextarea("abcd");
    select(textarea, 0, 2);
    textarea[flag] = true;
    let insertCalls = 0;
    let failureCalls = 0;
    const controller = installSelectionWrapping(textarea, {
      insertText() {
        insertCalls += 1;
        return true;
      },
      onFailure: () => {
        failureCalls += 1;
      },
    });
    const event = pressKey(textarea, "(");
    assert.equal(event.defaultPrevented, false, flag);
    assert.equal(insertCalls, 0, flag);
    assert.equal(failureCalls, 0, flag);
    assert.equal(textarea.value, "abcd", flag);
    controller.dispose();
  }
});

test("duplicate installs share one controller and dispose is idempotent", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 0, 2);
  let firstCalls = 0;
  let secondCalls = 0;
  const first = installSelectionWrapping(textarea, {
    insertText(target, text) {
      firstCalls += 1;
      replaceSelection(target, text);
      return true;
    },
  });
  const second = installSelectionWrapping(textarea, {
    insertText() {
      secondCalls += 1;
      return true;
    },
  });
  assert.equal(second, first);
  assert.equal(textarea.listenerCount("keydown"), 1);
  assert.equal(textarea.listenerCount("compositionstart"), 1);
  assert.equal(textarea.listenerCount("compositionend"), 1);
  assert.equal(textarea.listenerCount("blur"), 1);
  pressKey(textarea, "(");
  assert.equal(firstCalls, 1);
  assert.equal(secondCalls, 0);
  assert.equal(textarea.value, "(ab)cd");
  first.dispose();
  first.dispose();
  assert.equal(textarea.listenerCount("keydown"), 0);
  assert.equal(textarea.listenerCount("compositionstart"), 0);
  assert.equal(textarea.listenerCount("compositionend"), 0);
  assert.equal(textarea.listenerCount("blur"), 0);
  pressKey(textarea, "(");
  assert.equal(firstCalls, 1);
  assert.equal(textarea.value, "(ab)cd");
  const third = installSelectionWrapping(textarea, {
    insertText(target, text) {
      replaceSelection(target, text);
      return true;
    },
  });
  assert.notEqual(third, first);
  select(textarea, 0, textarea.value.length);
  pressKey(textarea, "[");
  assert.equal(textarea.value, "[(ab)cd]");
  third.dispose();
});

test("dispose removes only its own listeners", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 0, 2);
  let foreignKey = 0;
  let foreignStart = 0;
  let foreignEnd = 0;
  let foreignBlur = 0;
  const keyHandler = () => {
    foreignKey += 1;
  };
  const startHandler = () => {
    foreignStart += 1;
  };
  const endHandler = () => {
    foreignEnd += 1;
  };
  const blurHandler = () => {
    foreignBlur += 1;
  };
  textarea.addEventListener("keydown", keyHandler);
  textarea.addEventListener("compositionstart", startHandler);
  textarea.addEventListener("compositionend", endHandler);
  textarea.addEventListener("blur", blurHandler);
  let inserts = 0;
  const controller = installSelectionWrapping(textarea, {
    insertText() {
      inserts += 1;
      return false;
    },
  });
  assert.equal(textarea.listenerCount("keydown"), 2);
  assert.equal(textarea.listenerCount("blur"), 2);
  controller.dispose();
  assert.equal(textarea.listenerCount("keydown"), 1);
  assert.equal(textarea.listenerCount("compositionstart"), 1);
  assert.equal(textarea.listenerCount("compositionend"), 1);
  assert.equal(textarea.listenerCount("blur"), 1);
  pressKey(textarea, "(");
  textarea.dispatchEvent({ type: "compositionstart" });
  textarea.dispatchEvent({ type: "compositionend" });
  textarea.dispatchEvent({ type: "blur" });
  assert.equal(foreignKey, 1);
  assert.equal(foreignStart, 1);
  assert.equal(foreignEnd, 1);
  assert.equal(foreignBlur, 1);
  assert.equal(inserts, 0);
});

test("disposing an old controller cannot detach a newer one", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 0, 2);
  const first = installSelectionWrapping(textarea, {
    insertText() {
      return false;
    },
  });
  first.dispose();
  let inserts = 0;
  const second = installSelectionWrapping(textarea, {
    insertText(target, text) {
      inserts += 1;
      replaceSelection(target, text);
      return true;
    },
  });
  first.dispose();
  select(textarea, 0, 2);
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserts, 1);
  assert.equal(textarea.value, "(ab)cd");
  assert.equal(textarea.listenerCount("keydown"), 1);
  second.dispose();
});

test("the controller binds only the textarea it is installed on", () => {
  const first = createTextarea("abcd");
  const second = createTextarea("wxyz");
  select(first, 0, 2);
  select(second, 0, 2);
  const controller = installSelectionWrapping(first, {
    insertText() {
      throw new Error("must not run");
    },
  });
  const event = pressKey(second, "(");
  assert.equal(event.defaultPrevented, false);
  assert.equal(second.value, "wxyz");
  assert.equal(second.listenerCount("keydown"), 0);
  assert.equal(first.listenerCount("keydown"), 1);
  controller.dispose();
});

test("failures without a callback are silent and do not throw", () => {
  const textarea = createTextarea("abcd");
  textarea.ownerDocument = {};
  select(textarea, 0, 2);
  const controller = installSelectionWrapping(textarea);
  assert.doesNotThrow(() => pressKey(textarea, "("));
  assert.equal(textarea.value, "abcd");
  controller.dispose();
});

test("default pairs are frozen and empty custom closes are rejected", () => {
  assert.equal(Object.isFrozen(defaultSelectionWrapPairs), true);
  assert.throws(() => {
    defaultSelectionWrapPairs["("] = "]";
  }, TypeError);
  const plan = planSelectionWrap({
    value: "ab",
    selectionStart: 0,
    selectionEnd: 2,
    key: "(",
  });
  assert.equal(plan.text, "(ab)");
  assert.equal(
    planSelectionWrap({
      value: "ab",
      selectionStart: 0,
      selectionEnd: 2,
      key: "(",
      pairs: { "(": "" },
    }),
    null,
  );
  assert.equal(
    planSelectionWrap({
      value: "ab",
      selectionStart: 0,
      selectionEnd: 2,
      key: "(",
      pairs: { "(": 7 },
    }),
    null,
  );
});

test("already-handled keydowns are ignored", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 0, 2);
  let inserts = 0;
  let failures = 0;
  const foreign = (event) => event.preventDefault();
  textarea.addEventListener("keydown", foreign);
  const controller = installSelectionWrapping(textarea, {
    insertText() {
      inserts += 1;
      return true;
    },
    onFailure: () => {
      failures += 1;
    },
  });
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserts, 0);
  assert.equal(failures, 0);
  assert.equal(textarea.value, "abcd");
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd], [0, 2]);
  controller.dispose();
  const other = createTextarea("abcd");
  select(other, 0, 2);
  const control = installSelectionWrapping(other, {
    insertText() {
      inserts += 1;
      return true;
    },
  });
  const synthetic = pressKey(other, "(", { defaultPrevented: true });
  assert.equal(synthetic.defaultPrevented, true);
  assert.equal(inserts, 0);
  assert.equal(other.value, "abcd");
  control.dispose();
});

test("blur clears a composition state that never ended", () => {
  const textarea = createTextarea("abcd");
  const document = createNativeDocument(textarea);
  textarea.ownerDocument = document;
  select(textarea, 0, 4);
  const controller = installSelectionWrapping(textarea);
  textarea.dispatchEvent({ type: "compositionstart" });
  textarea.dispatchEvent({ type: "blur" });
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "(abcd)");
  assert.equal(document.commandCalls.length, 1);
  controller.dispose();
});

test("a throwing focus is reported and never escapes the keyboard handler", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 0, 2);
  textarea.focus = () => {
    throw new Error("focus blocked");
  };
  const failures = [];
  let inserts = 0;
  const controller = installSelectionWrapping(textarea, {
    insertText() {
      inserts += 1;
      return true;
    },
    onFailure: (failure) => failures.push(failure),
  });
  let event;
  assert.doesNotThrow(() => {
    event = pressKey(textarea, "(");
  });
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserts, 0);
  assert.equal(textarea.value, "abcd");
  assert.equal(failures.length, 1);
  assert.equal(failures[0].reason, "focus-failed");
  controller.dispose();
});

test("a throwing onFailure does not escape the keyboard handler", () => {
  const textarea = createTextarea("abcd");
  textarea.ownerDocument = {};
  select(textarea, 0, 2);
  const controller = installSelectionWrapping(textarea, {
    onFailure() {
      throw new Error("listener failed");
    },
  });
  let event;
  assert.doesNotThrow(() => {
    event = pressKey(textarea, "(");
  });
  assert.equal(event.defaultPrevented, true);
  assert.equal(textarea.value, "abcd");
  assert.equal(textarea.valueWrites.length, 0);
  controller.dispose();
});

test("execCommand returning false after the exact write counts as completed", () => {
  const textarea = createTextarea("abcd");
  const document = {
    commandCalls: [],
    execCommand(command, showUI, value) {
      document.commandCalls.push({ command, showUI, value });
      replaceSelection(textarea, value);
      return false;
    },
  };
  textarea.ownerDocument = document;
  select(textarea, 1, 3);
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    onFailure: (failure) => failures.push(failure),
  });
  const event = pressKey(textarea, "(");
  assert.equal(event.defaultPrevented, true);
  assert.equal(document.commandCalls.length, 1);
  assert.equal(textarea.value, "a(bc)d");
  assert.equal(failures.length, 0);
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd], [2, 4]);
  assert.equal(textarea.selectionWrites.at(-1).direction, "none");
  controller.dispose();
});

test("an injected insert hook returning false after the exact write counts as completed", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 1, 3);
  let inserts = 0;
  const failures = [];
  const controller = installSelectionWrapping(textarea, {
    insertText(target, text) {
      inserts += 1;
      replaceSelection(target, text);
      return false;
    },
    onFailure: (failure) => failures.push(failure),
  });
  const event = pressKey(textarea, "|");
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserts, 1);
  assert.equal(textarea.value, "a|bc|d");
  assert.equal(failures.length, 0);
  assert.deepEqual([textarea.selectionStart, textarea.selectionEnd], [2, 4]);
  controller.dispose();
});

test("repeat keydowns keep one wrap per event", () => {
  const textarea = createTextarea("abcd");
  select(textarea, 0, 2);
  let inserts = 0;
  const controller = installSelectionWrapping(textarea, {
    insertText(target, text) {
      inserts += 1;
      replaceSelection(target, text);
      return true;
    },
  });
  const event = pressKey(textarea, "(", { repeat: true });
  assert.equal(event.defaultPrevented, true);
  assert.equal(inserts, 1);
  assert.equal(textarea.value, "(ab)cd");
  controller.dispose();
});

test("nested brackets insert once and matching closers advance without extra inputs", () => {
  const box = createTextarea("frac");
  box.ownerDocument = createNativeDocument(box);
  select(box, 4, 4);
  installSelectionWrapping(box);
  for (const key of ["(", "[", "{"]) assert.equal(pressKey(box, key).defaultPrevented, true);
  assert.equal(box.value, "frac([{}])");
  assert.equal(box.selectionStart, 7);
  replaceSelection(box, "x");
  for (const key of ["}", "]", ")"]) assert.equal(pressKey(box, key).defaultPrevented, true);
  assert.equal(box.value, "frac([{x}])");
  assert.equal(box.selectionStart, box.value.length);
  assert.equal(box.inputEvents.length, 3);
  assert.equal(box.ownerDocument.commandCalls.length, 3);
});

test("Backspace and Delete erase just the surrounding empty pair in one native edit", () => {
  for (const key of ["Backspace", "Delete"]) {
    const box = createTextarea("f([{}])");
    box.ownerDocument = createNativeDocument(box);
    select(box, 4, 4);
    installSelectionWrapping(box);
    for (const expected of ["f([])", "f()", "f"]) {
      assert.equal(pressKey(box, key).defaultPrevented, true);
      assert.equal(box.value, expected);
      assert.equal(box.selectionStart, (expected.length + 1) / 2);
      assert.equal(box.selectionStart, box.selectionEnd);
    }
    assert.equal(box.inputEvents.length, 3);
    assert.deepEqual(box.ownerDocument.commandCalls.map(c => c.command), ["delete", "delete", "delete"]);
  }
});

test("pairing respects literal input, identifiers, modifiers and protected positions", () => {
  for (const [value, at, key, init, skip] of [
    ["abc", 1, "("], ["x", 1, "<"], ["", 0, "|"], ["\\", 1, "("],
    ["\\()", 2, "Backspace"], ["(x)", 1, "Delete"], ["(]", 1, "Backspace"],
    ["())", 2, ")"], ["()", 1, "Backspace", { ctrlKey: true }],
    ["", 0, "{", { isComposing: true }], ["", 0, "(", { keyCode: 229 }],
    ["", 0, "(", {}, () => true],
  ]) {
    const box = createTextarea(value);
    box.ownerDocument = createNativeDocument(box);
    select(box, at, at);
    installSelectionWrapping(box, { skip });
    assert.equal(pressKey(box, key, init).defaultPrevented, false, value + key);
    assert.equal(box.value, value);
    assert.equal(box.selectionStart, at);
    assert.equal(box.ownerDocument.commandCalls.length, 0);
  }
});

test("rejected deletion restores the caret and leaves default editing available", () => {
  const box = createTextarea("()");
  box.ownerDocument = { execCommand: () => false };
  select(box, 1, 1);
  installSelectionWrapping(box);
  assert.equal(pressKey(box, "Backspace").defaultPrevented, false);
  assert.deepEqual([box.selectionStart, box.selectionEnd], [1, 1]);
  assert.equal(box.value, "()");
});

test("Ctrl/Cmd+Shift+opener unwraps one complete pair as one native edit", () => {
  for (const [open, close] of defaultPairEntries) {
    const box = createTextarea("a" + open + "x😀" + close + "b");
    box.ownerDocument = createNativeDocument(box);
    select(box, 1, 6, "backward");
    installSelectionWrapping(box);
    const event = pressKey(box, open === "[" ? "{" : open, { metaKey: true, shiftKey: true });
    assert.equal(event.defaultPrevented, true, open);
    assert.equal(box.value, "ax😀b");
    assert.deepEqual([box.selectionStart, box.selectionEnd, box.selectionDirection], [1, 4, "backward"]);
    assert.equal(box.ownerDocument.commandCalls.length, 1);
  }
  for (const [source, expected] of [['((x+1))', '(x+1)'], ['(")")', '")"'], ["()", ""]]) {
    const box = createTextarea(source);
    box.ownerDocument = createNativeDocument(box);
    select(box, 0, source.length);
    installSelectionWrapping(box);
    assert.ok(pressKey(box, "9", { ctrlKey: true, shiftKey: true }).defaultPrevented);
    assert.equal(box.value, expected);
    assert.equal(box.selectionEnd, expected.length);
  }
});

test("unwrap ignores other shortcuts, protected text and non-pair selections", () => {
  for (const [source, key, extra, skip] of [
    ["(x)+(y)", "("], ["(x\\)", "("], ["([)]", "("], ["(x)", "{"], ["(x", "("], ["", "("],
    ['"a" + "b"', '"'], ["|a|+|b|", "|"], ["<x><y>", "<"],
    ["(x)", "(", { shiftKey: false }], ["(x)", "(", { repeat: true }],
    ["(x)", "(", { altKey: true }], ["(x)", "(", { isComposing: true }],
    ["(x)", "(", {}, () => true],
  ]) {
    const box = createTextarea(source);
    select(box, 0, source.length);
    installSelectionWrapping(box, { skip });
    assert.equal(pressKey(box, key, { ctrlKey: true, shiftKey: true, ...extra }).defaultPrevented, false, source);
    assert.equal(box.value, source);
  }
});
