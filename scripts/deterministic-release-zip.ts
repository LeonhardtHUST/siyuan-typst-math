import { constants } from 'node:fs';
import { lstat, open, readdir, realpath, rename, unlink } from 'node:fs/promises';
import { basename, dirname, isAbsolute, join, relative, resolve } from 'node:path';
import { randomUUID } from 'node:crypto';
import { deflateRawSync } from 'node:zlib';
import { buildPortableZip } from '../src/features/formula-export/portable-zip.ts';

const maxMembers=1024;
const maxSourceBytes=128*1024*1024;
const nested=(parent:string,path:string)=>{
  const test=relative(parent,path);return test===''||(!isAbsolute(test)&&!/^(?:\.\.)(?:[/\\]|$)/.test(test));
};

/** Build from a frozen distribution only. ZIP members do not inherit mtimes, permissions or traversal order. */
export async function writeDeterministicReleaseArchive(inputDir:string,outputPath:string):Promise<void> {
  const input=resolve(inputDir),out=resolve(outputPath);
  const rootStat=await lstat(input);
  if(!rootStat.isDirectory()||rootStat.isSymbolicLink())throw new Error('ZIP input must be a regular directory');
  const root=await realpath(input);
  const target=join(await realpath(dirname(out)),basename(out));
  if(nested(root,target))throw new Error('ZIP output must be outside the distribution');
  const existing=await lstat(target).catch((error:NodeJS.ErrnoException)=>{if(error.code==='ENOENT')return null;throw error;});
  if(existing&&!existing.isFile())throw new Error('ZIP output must be a regular file');
  const entries:{path:string;data:Uint8Array}[]=[];
  const names=new Set<string>();let total=0,count=0;
  async function visit(dir:string,prefix:string):Promise<void>{
    const listing=await readdir(dir);
    for(const name of listing.sort()){
      if(++count>maxMembers)throw new Error('Distribution has too many ZIP members');
      const path=prefix+name, key=path.normalize('NFC').toLowerCase();
      if(names.has(key))throw new Error(`Conflicting ZIP member: ${path}`);
      names.add(key);
      const absolute=join(dir,name),stat=await lstat(absolute);
      if(stat.isSymbolicLink()||!nested(root,await realpath(absolute)))throw new Error(`ZIP member is not a regular distribution path: ${path}`);
      if(stat.isDirectory())await visit(absolute,`${path}/`);
      else if(stat.isFile()){
        total+=stat.size;if(total>maxSourceBytes)throw new Error('Distribution exceeds the ZIP source budget');
        const file=await open(absolute,constants.O_RDONLY|(constants.O_NOFOLLOW??0));
        try{
          const before=await file.stat();
          if(!before.isFile()||before.dev!==stat.dev||before.ino!==stat.ino||before.size!==stat.size||before.mtimeMs!==stat.mtimeMs)
            throw new Error(`ZIP member changed during traversal: ${path}`);
          const data=await file.readFile();const after=await file.stat();
          if(data.length!==stat.size||after.size!==stat.size||after.mtimeMs!==stat.mtimeMs||after.ctimeMs!==before.ctimeMs)
            throw new Error(`ZIP member changed during reading: ${path}`);
          entries.push({path,data});
        }finally{await file.close();}
      }else throw new Error(`ZIP member must be a regular file or directory: ${path}`);
    }
  }
  await visit(root,'');
  if(entries.length===0)throw new Error('Empty distribution cannot be packaged');
  entries.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0);
  const bytes=buildPortableZip(entries,undefined,data=>deflateRawSync(data,{level:9}));
  const temporary=join(dirname(target),`.${basename(target)}.${randomUUID()}.tmp`);
  const file=await open(temporary,'wx',0o644);
  try{
    try{await file.writeFile(bytes);await file.sync();}finally{await file.close();}
    await rename(temporary,target);
  }catch(error){await unlink(temporary).catch(()=>undefined);throw error;}
}

export type DeterministicReleaseZipOptions = {
  /** Runs on the frozen dist tree immediately before the archive is written. */
  readonly prepare?: (distDir: string) => Promise<void>;
};

export function deterministicReleaseZip(inputDir:string,outputPath:string,options:DeterministicReleaseZipOptions={}){
  return {name:'typst-deterministic-release-zip',writeBundle:{order:'post' as const,sequential:true,
    async handler(){
      if(options.prepare!==undefined)await options.prepare(resolve(inputDir));
      await writeDeterministicReleaseArchive(inputDir,outputPath);
    }}};
}
