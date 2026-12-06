import {collectResourceLiterals} from "../resources/paths.ts";
import {packageKey,type PackageSpec} from "./manager.ts";
import {validatePackageSpec} from "./validate.ts";

const pin=/^[a-f0-9]{64}$/i;
const maxPackages=128;
const maxDepth=32;

/** Inspect supported static import/include forms only; no evaluation or fetch. */
export function findPackageDependencies(files:ReadonlyMap<string,Uint8Array>): readonly PackageSpec[] {
  const deps=new Map<string,PackageSpec>();
  const decode=new TextDecoder("utf-8",{fatal:true});
  let sourceBytes=0;
  for(const [filename,bytes] of files){
    if(!filename.endsWith(".typ"))continue;
    sourceBytes+=bytes.byteLength;
    if(sourceBytes>16*1024*1024)throw Error("Typst source dependency scan exceeds 16 MiB");
    for(const ref of collectResourceLiterals(decode.decode(bytes))){
      if(!ref.module || !ref.path.startsWith("@"))continue;
      const match=/^@([a-z]+)\/([A-Za-z0-9][A-Za-z0-9._-]*):([0-9]+\.[0-9]+\.[0-9]+)$/.exec(ref.path);
      if(!match)throw Error("A package dependency is not an exact Typst package reference");
      const spec={namespace:match[1],name:match[2],version:match[3]};
      if(validatePackageSpec(spec)!==null)throw Error("A package dependency is in an unsupported namespace");
      deps.set(packageKey(spec),spec);
      if(deps.size>maxPackages)throw Error("Too many direct package dependencies");
    }
  }
  return [...deps.values()].sort((a,b)=>packageKey(a)<packageKey(b)?-1:1);
}

export type LockedDependencyRecord=Readonly<{spec:PackageSpec;archiveSha256:string;dependencies:readonly PackageSpec[]}>;
export type PackageLockDeck=ReadonlyMap<string|null,ReadonlyMap<string,LockedDependencyRecord>>;

/** Evaluate the same exact-spec overlay for install and removal, without touching startup workers. */
export function planPackageLockChange(deck:PackageLockDeck,owner:string|null,key:string,next:LockedDependencyRecord|null):
  {ok:true;world:ReadonlyMap<string,LockedDependencyRecord>}|{ok:false;issue:string} {
  const changed=new Map(deck.get(owner));
  if(next===null)changed.delete(key);else changed.set(key,next);
  const effective=(target:string|null,after:boolean)=>{
    const source=(scope:string|null)=>after&&scope===owner?changed:deck.get(scope);
    return new Map([...(source(null)??[]),...(target===null?[]:source(target)??[])]);
  };
  const owners=owner===null?new Set([null,...deck.keys()]):new Set([owner]);
  for(const target of owners){
    const before=effective(target,false),after=effective(target,true);
    // A private override of this exact identity means the world did not change.
    if(before.get(key)===after.get(key))continue;
    const verify=(lock:LockedDependencyRecord,world:ReadonlyMap<string,LockedDependencyRecord>)=>
      verifyInstallDependencies(lock,[...world.values()].filter(other=>other!==lock));
    for(const [id,lock] of after){
      const issue=verify(lock,after);
      if(issue===null)continue;
      const previous=before.get(id);
      if(previous===undefined||verify(previous,before)===null||(target===owner&&next===lock)){
        return {ok:false,issue};
      }
    }
  }
  return {ok:true,world:changed};
}

/** Check only the graph reached from root, with exact locks and bounded traversal. */
export function verifyInstallDependencies(root:LockedDependencyRecord,available:readonly LockedDependencyRecord[]):string|null {
  if(available.length>=maxPackages)return "包依赖注册表超过 128 项 · Too many locked packages";
  const graph=new Map<string,LockedDependencyRecord>();
  const duplicates=new Set<string>();
  for(const record of [...available,root]){
    const key=packageKey(record.spec);
    if(graph.has(key))duplicates.add(key);
    graph.set(key,record);
  }
  const seen=new Map<string,number>();
  const onPath=new Set<string>();
  const visit=(key:string,depth:number):string|null=>{
    if(depth>maxDepth)return `依赖链超过 ${maxDepth} 层 · Dependency depth exceeded`;
    if(onPath.has(key))return `依赖循环 · Dependency cycle: ${key}`;
    if(duplicates.has(key))return `依赖锁重复 · Duplicate dependency lock: ${key}`;
    const record=graph.get(key);
    if(!record || !pin.test(record.archiveSha256))return `缺少已锁定依赖 · Missing locked dependency: ${key}`;
    if(record.dependencies.length>maxPackages)return "Too many direct dependencies";
    if((seen.get(key)??0)>=depth)return null;
    seen.set(key,depth);
    onPath.add(key);
    for(const dependency of record.dependencies){
      const issue=visit(packageKey(dependency),depth+1);
      if(issue!==null)return issue;
    }
    onPath.delete(key);
    return null;
  };
  return visit(packageKey(root.spec),1);
}
