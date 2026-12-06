import {packageKey,type PackageSpec} from "./manager.ts";
import type {DocumentPackageSnapshot} from "../../typst/document-worker-pool.ts";

export type VerifiedPackageInput = Readonly<{
  spec:PackageSpec;
  contentSha256:string;
  /** Comes from the verified registry snapshot, never the focused document. */
  documentId?:string;
  files:DocumentPackageSnapshot["packages"][number]["files"];
}>;

/**
 * Exact-spec overlay. A private `name@version` only replaces that exact
 * global registration; other explicitly named global versions stay usable.
 * Conflicting entries at the chosen scope fail closed rather than selecting
 * the first record or borrowing another document's version.
 */
export function createPackageSnapshot(records:readonly VerifiedPackageInput[],documentId:string|null):
  {readonly ok:true;readonly snapshot:DocumentPackageSnapshot;readonly scoped:boolean} |
  {readonly ok:false;readonly conflict:string} {
  const groups=new Map<string,{global:VerifiedPackageInput[];owned:VerifiedPackageInput[]}>();
  for(const record of records){
    const isGlobal=!Object.prototype.hasOwnProperty.call(record,"documentId");
    if(!isGlobal && (documentId===null||documentId===""||record.documentId!==documentId))continue;
    const key=packageKey(record.spec);
    const group=groups.get(key)??{global:[],owned:[]};
    (isGlobal?group.global:group.owned).push(record);
    groups.set(key,group);
  }
  let scoped=false;
  const chosen:VerifiedPackageInput[]=[];
  for(const [key,group] of [...groups].sort(([a],[b])=>a<b?-1:a>b?1:0)){
    const visible=group.owned.length>0?group.owned:group.global;
    if(visible.length!==1||!/^[a-f0-9]{64}$/i.test(visible[0].contentSha256))return {ok:false,conflict:key};
    scoped ||= group.owned.length>0;
    chosen.push(visible[0]);
  }
  return {ok:true,scoped,snapshot:{
    key:JSON.stringify(["typst-package-snapshot/v1",scoped?documentId:null,chosen.map(record=>[packageKey(record.spec),record.contentSha256.toLowerCase()])]),
    packages:chosen.map(record=>({...record.spec,files:record.files})),
  }};
}
