import { currentLocale } from "../../i18n/index.ts";
import { pairs, preferences, preferred, learn, type Counts } from "./aliases.ts";
import { journal, exclusively } from "./backup.ts";
import { apply, scan, limit, type Options } from "./workspace.ts";

export function createUsageController(options: Options) {
  let choices = preferences(options.initial);
  let busy = false;
  function mount(host: HTMLElement) {
    const doc = host.ownerDocument;
    const tr = (zh: string, en: string) => currentLocale() === "zh_CN" ? zh : en;
    const section = doc.createElement("details");
    const title = doc.createElement("summary");
    title.textContent = tr("写法偏好与批量替换","Math spelling preferences and bulk replacement");
    const controls = doc.createElement("fieldset");
    controls.setAttribute("style","min-width:0;border:none;padding:8px 0");
    const status = doc.createElement("p");
    status.setAttribute("aria-live","polite");
    const confirm = doc.createElement("div");
    const rows = doc.createElement("div");
    rows.setAttribute("data-typst-scroll", "");
    rows.setAttribute("style","max-height:15rem;overflow:auto;margin:8px 0");
    const hint = doc.createElement("p");
    hint.textContent = tr(
      "更改偏好后立即保存。扫描只统计已打开笔记本里的公式，不改笔记。每组至少出现 20 次且多数写法的 95% 置信区间下限超过一半时，才会自动填入空白项。",
      "Preferences save immediately. Scan counts formulas in open notebooks and fills unset preferences after 20 observations with a majority at 95% confidence. Scanning leaves notes unchanged.");
    const selected = new Set<string>();
    let counts: Counts = {};
    const button = (label: string, parent: HTMLElement, run: () => Promise<void>) => {
      const b = doc.createElement("button");
      b.type = "button";
      b.className = "b3-button b3-button--outline";
      b.setAttribute("style","margin:3px");
      b.textContent = label;
      b.onclick = () => {
        if (busy) return;
        confirm.replaceChildren();
        status.textContent = "";
        void task(run);
      };
      parent.append(b);
    };
    const task = async (run: () => Promise<void>) => {
      if (busy) return;
      busy = controls.disabled = true;
      try { await run(); }
      catch (error) {
        console.warn("[typst] usage",error);
        status.textContent = tr("操作已停止。可恢复已确认的写入。未能核对的块请下载备份副本后手动比对。","Stopped. Restore verified writes only. Download the backup to check any unverified blocks manually.");
      } finally {
        busy = controls.disabled = false;
        render();
      }
    };
    const render = () => {
      rows.replaceChildren();
      for (const [a,b] of pairs) {
        const line = doc.createElement("div");
        line.setAttribute("style","display:flex;align-items:center;gap:8px;flex-wrap:wrap;margin:4px");
        const check = doc.createElement("input");
        check.type = "checkbox";
        check.disabled = !choices[a];
        check.checked = selected.has(a);
        check.setAttribute("aria-label",tr("批量替换 ","Replace ") + a);
        check.onchange = () => {
          confirm.replaceChildren();
          check.checked ? selected.add(a) : selected.delete(a);
        };
        const label = doc.createElement("code");
        label.textContent = a + " / " + b;
        label.setAttribute("style","min-width:12em");
        const select = doc.createElement("select");
        select.className = "b3-select";
        select.setAttribute("aria-label",label.textContent);
        for (const value of ["",a,b]) {
          const option = doc.createElement("option");
          option.value = value;
          option.textContent = value || tr("保持原样","Unspecified");
          select.append(option);
        }
        select.value = choices[a] ?? "";
        select.onchange = () => {
          confirm.replaceChildren();
          void task(async () => {
            const next = preferences({...choices,[a]:select.value});
            await options.save(next);
            choices = next;
            if (!choices[a]) selected.delete(a);
            status.textContent = tr("偏好已保存。","Preferences saved.");
          });
        };
        const left = counts[a] ?? 0, right = counts[b] ?? 0, total = left + right;
        line.append(check,label,select);
        if (total) line.append(`${left} (${Math.round(100*left/total)}%) / ${right} (${Math.round(100*right/total)}%)`);
        rows.append(line);
      }
    };
    const progress = (n: number) => {status.textContent = tr(`已处理 ${n} 个块…`,`Processed ${n} blocks…`);};
    const active = () => options.active() && section.isConnected;
    const report = ({written,skipped}: {written:number; skipped:number}) => {
      status.textContent = tr(`已写入 ${written} 个块，跳过 ${skipped} 个已打开、已更改或已移动的块。本机备份仍保留。`,
        `Updated ${written} blocks. Skipped ${skipped} open, changed or moved blocks. Local backup retained.`);
    };
    controls.append(hint);
    button(tr("扫描并采用常用写法","Scan and learn"), controls, async () => {
      progress(0);
      const result = await scan({...options,active},{},progress);
      if (!active()) return;
      counts = result.counts;
      const next = learn(counts,choices);
      const added = Object.keys(next).length - Object.keys(choices).length;
      if (added) await options.save(next);
      choices = next;
      status.textContent = tr(`统计了 ${result.total} 条公式，跳过 ${result.skipped} 项。新增 ${added} 项偏好。`,
        `Counted ${result.total} formulas. Skipped ${result.skipped} items. Learned ${added} preferences.`);
    });
    button(tr("勾选所有已设偏好","Select all preferences"),controls,async () => {
      Object.keys(choices).forEach(key=>selected.add(key));
    });
    button(tr("取消勾选","Deselect all"),controls,async () => selected.clear());
    controls.append(rows);
    const caution = doc.createElement("p");
    caution.textContent = tr("替换前请关闭相关文档，暂停同步和其他设备上的编辑。思源无法原子地检查并写入。备份只保存在本机浏览器中，清理缓存可能丢失。每次最多备份 16 MiB，确认结果后可删除备份。",
      "Close affected documents, pause sync and stop editing on other devices. SiYuan cannot check and write atomically. Clearing browser storage may remove this local backup. Each batch is limited to 16 MiB. Delete the backup after checking your results.");
    controls.append(caution);
    button(tr("预览所选替换","Preview selected changes"),controls,async () => {
      if (!selected.size) {status.textContent = tr("请先勾选写法。","Select a spelling first."); return;}
      if (await journal("read")) {status.textContent = tr("已有备份，确认不再需要后才能删除并开始新批次。","Check and delete the previous backup before starting a new batch.");return;}
      progress(0);
      const filtered = Object.fromEntries([...selected].map(a=>[a,choices[a]]));
      const {batch,bytes,skipped} = await scan({...options,active},filtered,progress);
      if (bytes > limit) {status.textContent = tr("备份超过 16 MiB，请减少勾选项。","Backup exceeds 16 MiB. Select fewer spellings.");return;}
      const n = batch.edits.length;
      status.textContent = tr(`预计修改 ${n} 个块，跳过 ${skipped} 项。备份约 ${Math.ceil(bytes/1024)} KiB。`,
        `${n} blocks to update. Skipped ${skipped} items. Estimated backup ${Math.ceil(bytes/1024)} KiB.`);
      if (!n) return;
      const sample = doc.createElement("pre");
      sample.setAttribute("style","white-space:pre-wrap;max-height:12rem;overflow:auto");
      sample.textContent = Object.entries(filtered).map(([key,to]) => pairs.find(p=>p[0]===key)!.find(v=>v!==to) + " → " + to).join("\n")
        + "\n" + batch.edits.slice(0,10).map(edit=>edit.id).join("\n");
      confirm.append(sample);
      button(tr("备份并替换","Back up and apply"),confirm,() => exclusively(async () => {
        await journal("create",batch);
        if (JSON.stringify(await journal("read")) !== JSON.stringify(batch)) throw Error("Backup readback failed");
        report(await apply({...options,active},batch,false,progress));
      }));
    });
    button(tr("下载备份副本","Download backup copy"),controls,async () => {
      const saved = await journal("read");
      if (!saved) {status.textContent = tr("没有备份。","No backup found.");return;}
      const link = doc.createElement("a");
      link.download = "typst-usage-backup.json";
      link.href = URL.createObjectURL(new Blob([JSON.stringify(saved,null,2)],{type:"application/json"}));
      link.click();
      setTimeout(()=>URL.revokeObjectURL(link.href),30_000);
    });
    for (const restore of [true,false]) {
      const label = restore ? tr("恢复上次替换","Restore last batch") : tr("删除本机备份","Delete local backup");
      button(label,controls,async () => {
        const saved = await journal("read");
        if (!saved) {status.textContent = tr("没有备份。","No backup found.");return;}
        const n = restore ? (await journal("recover"))?.edits.length ?? 0 : saved.edits.length;
        status.textContent = restore ? tr(`仅恢复已确认写入的 ${n} 个块。`,`Restore only the ${n} verified writes.`) :
          tr(`备份中有 ${n} 个块。`,`Backup contains ${n} blocks.`);
        button(tr("确认","Confirm ") + label,confirm,()=>exclusively(async () => {
          if (JSON.stringify(await journal("read")) !== JSON.stringify(saved)) throw Error("Backup changed");
          if (restore) {
            const recovery = await journal("recover");
            if (!recovery) throw Error("Missing backup");
            report(await apply({...options,active},recovery,true,progress));
          }
          else {await journal("clear");status.textContent = tr("备份已删除。","Backup deleted.");}
        }));
      });
    }
    controls.append(status,confirm);
    section.append(title,controls);
    host.append(section);
    render();
  }
  return { mount, preferred: (word: string) => preferred(word,choices) };
}
