import test from "node:test";
import assert from "node:assert/strict";
import { DatabaseSync } from "node:sqlite";
import { loadBacklinks, installBacklinkCounter } from "../../src/features/equation-reference/backlinks.ts";

const id = n => "20261213010101-" + String(n).padStart(7, "0");

function setup(t) {
  const db = new DatabaseSync(":memory:");
  t.after(() => db.close());
  db.exec(`CREATE TABLE refs (def_block_id, block_id, content);
    CREATE TABLE attributes (block_id, root_id, name, value);
    CREATE TABLE blocks (id, hpath, content, markdown, box, root_id);`);
  const source = {
    blockId:id(1), documentId:id(2),
    targets: async () => [
      {blockId:id(1), label:"eq:a", state:"unique", number:"1"},
      {blockId:id(1), label:"eq:b", state:"unique", number:"2"},
      {blockId:id(1), label:"eq:c", state:"conflict", number:"3"},
      {blockId:id(4), label:"eq:d", state:"unique", number:"4"},
    ],
    async post(path, {stmt,mode}) {
      assert.equal(mode,"readonly");
      assert.equal(path, "/api/query/sql");
      return {code:0, data:db.prepare(stmt).all()};
    },
  };
  const block = (n, markdown="") => db.prepare("INSERT INTO blocks VALUES (?, ?, ?, ?, NULL, NULL)").run(id(n), "/Doc", "Text", markdown);
  const ref = (n, anchor) => db.prepare("INSERT INTO refs VALUES (?, ?, ?)").run(id(1), id(n), anchor);
  const attr = (n, root, label) => db.prepare("INSERT INTO attributes VALUES (?, ?, 'custom-typst-equation-ref', ?)").run(id(n), id(root), label);
  return {source,block,ref,attr};
}

test("backlinks match native block deduplication, multi-row anchors and document-scoped attributes", async t => {
  const {source,block,ref,attr} = setup(t);
  block(10, `((${id(1)} "eq:a")) ((${id(1)} "eq:b | See {number}"))`);
  ref(10,"eq:a");
  attr(10,2,"eq:a");
  for (let n=11; n<17; n++) block(n);
  attr(11,2,"eq:b");
  attr(12,8,id(2)+"#eq:b");
  attr(13,8,"eq:a");
  attr(14,2,"eq:c");
  attr(15,2,"eq:d");
  ref(16,"unrelated anchor");
  const result = await loadBacklinks(source,0);
  assert.deepEqual(result.items.map(row=>[row.id,row.number]), [
    [id(10),"(1) (2)"],[id(11),"(2)"],[id(12),"(2)"],[id(16),"整块"],
  ]);
  assert.equal(result.more,false);
  source.targets = async () => null;
  const partial = await loadBacklinks(source,0);
  assert.equal(partial.partial,true);
  assert.deepEqual(partial.items.map(row=>row.id),[id(10),id(16)]);
});

test("backlink pages are bounded and invalid document IDs never reach the query", async t => {
  const {source,block,ref} = setup(t);
  for (let n=10; n<33; n++) {block(n);ref(n,"eq:a");}
  const first = await loadBacklinks(source,0);
  assert.equal(first.items.length,20);
  assert.equal(first.more,true);
  const last = await loadBacklinks(source,20);
  assert.deepEqual(last.items.map(row=>row.id),[id(30),id(31),id(32)]);
  assert.equal(last.more,false);
  await assert.rejects(loadBacklinks({...source,documentId:"invalid"},0), /Invalid backlink request/);
  await assert.rejects(loadBacklinks(source,-1), /Invalid backlink request/);
});

test("counter intercepts only handled plain math clicks and releases its listener", () => {
  let active;
  const win = {addEventListener(_,fn){active=fn},removeEventListener(_,fn){assert.equal(active,fn);active=null}};
  let type = "NodeParagraph", intercepted = 0, enabled = false;
  const block = {getAttribute:()=>type};
  const target = {closest:selector=>selector===".protyle-attr--refcount" && {parentElement:{parentElement:block}}};
  const event = {target,preventDefault(){intercepted++},stopImmediatePropagation(){}};
  const dispose = installBacklinkCounter(win,node=>{assert.equal(node,block);return enabled;});
  active(event);
  type = "NodeMathBlock";
  active(event);
  enabled = true;
  active({...event,ctrlKey:true});
  assert.equal(intercepted,0);
  active(event);
  assert.equal(intercepted,1);
  dispose();
  assert.equal(active,null);
});
