import type { Batch } from "./workspace.ts";

// One local, workspace-specific journal. add() refuses to replace a previous
// batch, including an interrupted one. Persist only blocks with changes.
export async function journal(action: "read" | "clear" | "create" | "verified" | "recover", batch?: Batch, id?: string): Promise<Batch | undefined> {
  const host = window as unknown as {siyuan?: {config?: {system?: {workspaceDir?: string}}}};
  const key = host.siyuan?.config?.system?.workspaceDir;
  if (action === "verified" && !id) throw Error("Missing receipt");
  if (!key) throw Error("Workspace unknown");
  const db = await new Promise<IDBDatabase>((resolve,reject) => {
    const request = indexedDB.open("siyuan-typst-math-usage",1);
    request.onupgradeneeded = () => request.result.createObjectStore("batches");
    request.onerror = () => reject(request.error);
    request.onsuccess = () => resolve(request.result);
  });
  try {
    return await new Promise<Batch | undefined>((resolve,reject) => {
      const tx = db.transaction("batches",action === "read" || action === "recover" ? "readonly" : "readwrite",{durability:"strict"});
      const store = tx.objectStore("batches");
      // Keep write receipts separate. A skipped or never reached block must
      // not be rolled back even if someone later makes the same edit.
      const range = IDBKeyRange.bound([key,""],[key,"\uffff"]);
      const request = action === "read" || action === "recover" ? store.get(key) :
        action === "create" ? store.add(batch,key) :
        action === "verified" ? store.add(id,[key,id!]) : store.delete(key);
      if (action === "clear") store.delete(range);
      const receipts = action === "recover" ? store.getAll(range) : null;
      tx.onabort = () => reject(tx.error);
      tx.oncomplete = () => {
        const value: Batch | undefined = request.result;
        if (receipts && value) {
          const touched = new Set(receipts.result);
          resolve({...value, edits:value.edits.filter(edit=>touched.has(edit.id))});
        } else resolve(action === "read" ? value : undefined);
      };
    });
  } finally { db.close(); }
}

export async function exclusively(run: () => Promise<void>) {
  if (!navigator.locks) throw Error("Web Locks unavailable");
  await navigator.locks.request("siyuan-typst-math-usage", {ifAvailable:true}, async lock => {
    if (!lock) throw Error("Another batch in progress");
    await run();
  });
}
