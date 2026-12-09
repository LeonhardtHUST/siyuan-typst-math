import assert from "node:assert/strict";
import test from "node:test";
import {
  buttonState,
  canSave,
  describeEditorStatus,
  createFormulaEditorModel,
  editDraft,
  isDirty,
  saveDraft,
  setComposing,
  validateDraft,
} from "../../src/features/formula-editor/editor.ts";
import { setLocaleForTesting } from "../../src/i18n/index.ts";

const target = { id: "b1", source: "x + 1", dialect: "typst", display: "block" };
const ok = { ok: true, issues: [] };
const makeHooks = (overrides = {}) => {
  const calls = { validate: [], save: [] };
  const hooks = {
    calls,
    validate: async (source) => {
      calls.validate.push(source);
      return ok;
    },
    save: async (source, expected) => {
      calls.save.push([source, expected]);
      return { status: "written" };
    },
    ...overrides,
  };
  return { hooks, calls };
};

test("初始状态：草稿等于原源、不可保存", () => {
  const model = createFormulaEditorModel(target);
  assert.equal(model.draft, "x + 1");
  assert.equal(isDirty(model), false);
  assert.equal(canSave(model), false);
  assert.deepEqual(buttonState(model), { save: false, cancel: true, copy: true });
});

test("改动后可保存；改回原值又不可保存", () => {
  let model = createFormulaEditorModel(target);
  model = editDraft(model, "x + 2");
  assert.equal(isDirty(model), true);
  assert.equal(canSave(model), true);
  model = editDraft(model, "x + 1");
  assert.equal(canSave(model), false, "回到原值就不该允许保存");
});

test("空草稿（或纯空白）不允许保存", () => {
  let model = createFormulaEditorModel(target);
  model = editDraft(model, "   ");
  assert.equal(canSave(model), false);
});

test("校验失败时不允许保存；类型为 warning 时仍可保存", async () => {
  let model = editDraft(createFormulaEditorModel(target), "x +");
  const failing = makeHooks({ validate: async () => ({ ok: false, issues: [{ severity: "error", message: "unexpected end" }] }) });
  model = await validateDraft(model, failing.hooks);
  assert.equal(model.validation.ok, false);
  assert.equal(canSave(model), false);

  let warned = editDraft(createFormulaEditorModel(target), "x + 2");
  const warning = makeHooks({ validate: async () => ({ ok: true, issues: [{ severity: "warning", message: "unused" }] }) });
  warned = await validateDraft(warned, warning.hooks);
  assert.equal(canSave(warned), true, "warning 不应阻止保存");
});

test("校验抛错被当作 error，且保留消息", async () => {
  const model = await validateDraft(
    editDraft(createFormulaEditorModel(target), "bad"),
    makeHooks({ validate: async () => { throw new Error("worker crashed"); } }).hooks,
  );
  assert.equal(model.validation.ok, false);
  assert.match(model.message, /worker crashed/);
});

test("输入法组合中：不校验、不保存", async () => {
  let model = editDraft(createFormulaEditorModel(target), "中文");
  model = setComposing(model, true);
  const { hooks, calls } = makeHooks();
  model = await validateDraft(model, hooks);
  assert.deepEqual(calls.validate, [], "组合期间不该触发编译");
  assert.equal(canSave(model), false);

  model = setComposing(model, false);
  assert.equal(canSave(model), true, "组合结束后恢复可保存");
});

test("保存成功 → saved，且不再可保存", async () => {
  const { hooks, calls } = makeHooks();
  let model = editDraft(createFormulaEditorModel(target), "x + 2");
  model = await saveDraft(model, hooks);
  assert.equal(model.status, "saved");
  assert.deepEqual(calls.save, [["x + 2", "x + 1"]], "写回必须带上打开时的原始源作为并发基准");
  assert.equal(canSave(model), false);
});

test("外部已改动 → stale，保留草稿且给出可读说明", async () => {
  const { hooks } = makeHooks({ save: async () => ({ status: "stale", actual: "x + 9" }) });
  let model = editDraft(createFormulaEditorModel(target), "x + 2");
  model = await saveDraft(model, hooks);
  assert.equal(model.status, "stale");
  assert.equal(model.draft, "x + 2", "冲突时不能丢掉用户草稿");
  assert.match(model.message, /源已被外部修改/);
  assert.match(model.message, /x \+ 9/);
});

test("保存抛错 → failed，消息保留，草稿不丢", async () => {
  const { hooks } = makeHooks({ save: async () => { throw new Error("transaction rejected"); } });
  let model = editDraft(createFormulaEditorModel(target), "x + 2");
  model = await saveDraft(model, hooks);
  assert.equal(model.status, "failed");
  assert.match(model.message, /transaction rejected/);
  assert.equal(model.draft, "x + 2");
});

test("宿主拒绝（只读/加密）→ failed 并带原因", async () => {
  const { hooks } = makeHooks({ save: async () => ({ status: "rejected", message: "readonly notebook" }) });
  let model = editDraft(createFormulaEditorModel(target), "x + 2");
  model = await saveDraft(model, hooks);
  assert.equal(model.status, "failed");
  assert.match(model.message, /readonly notebook/);
});

test("保存中不允许取消，保存结束恢复", async () => {
  const model = editDraft(createFormulaEditorModel(target), "x + 2");
  let resolveSave;
  const pending = new Promise((resolve) => { resolveSave = resolve; });
  const hooks = { validate: async () => ok, save: () => pending };
  const saving = saveDraft(model, hooks);
  // 保存进行中：取消禁用
  await Promise.resolve();
  assert.equal(buttonState({ ...model, status: "saving" }).cancel, false);
  resolveSave({ status: "written" });
  const done = await saving;
  assert.equal(buttonState(done).cancel, true);
});

test("新增内容后再保存：仍以打开时的原源作为并发基准", async () => {
  const { hooks, calls } = makeHooks();
  let model = editDraft(createFormulaEditorModel(target), "x + 2");
  model = await saveDraft(model, hooks);
  model = editDraft(model, "x + 3");
  model = await saveDraft(model, hooks);
  assert.deepEqual(calls.save, [
    ["x + 2", "x + 1"],
    ["x + 3", "x + 1"],
  ]);
});

test("状态文案单语：按当前语言只给一条，不再中英拼接（E2-07）", () => {
  const base = createFormulaEditorModel({ id: "b", source: "x", dialect: "typst", display: "block" });
  // 第三项是调用方自定义消息：语言无关，两种语言下都原样透出。
  const cases = [
    [base, /^未修改$/, /^Unchanged$/],
    [editDraft(base, "y"), /^已修改$/, /^Modified$/],
    [{ ...editDraft(base, "y"), status: "saving" }, /^保存中…$/, /^Saving…$/],
    [{ ...editDraft(base, "y"), status: "saved" }, /^已保存$/, /^Saved$/],
    [{ ...editDraft(base, "y"), status: "stale", message: "源已被外部修改" }, /源已被外部修改/, /源已被外部修改/],
    [{ ...editDraft(base, "y"), status: "failed", message: "boom" }, /^boom$/, /^boom$/],
    [setComposing(editDraft(base, "y"), true), /^输入中…$/, /^Composing…$/],
    [{ ...editDraft(base, "y"), validation: { ok: false, issues: [{ severity: "error", message: "bad" }] } }, /^不可保存：bad$/, /^Cannot save: bad$/],
    [{ ...editDraft(base, "y"), validation: { ok: true, issues: [{ severity: "warning", message: "hint" }] } }, /^可保存（有提示：hint）$/, /^Savable \(warning: hint\)$/],
  ];
  try {
    setLocaleForTesting("zh_CN");
    for (const [model, zh] of cases) {
      const described = describeEditorStatus(model);
      assert.match(described, zh);
      assert.doesNotMatch(described, / · /, "状态文案不得拼接中英文");
    }
    setLocaleForTesting("en_US");
    for (const [model, , en] of cases) {
      const described = describeEditorStatus(model);
      assert.match(described, en);
      assert.doesNotMatch(described, / · /, "状态文案不得拼接中英文");
    }
  } finally {
    setLocaleForTesting(null);
  }
});
