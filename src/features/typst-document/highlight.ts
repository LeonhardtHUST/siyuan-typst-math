import type { MathToken, MathTokenKind } from '../../editor/math-language.ts';

const maxSource=16_384;
const maxTokens=2_048;
const controlWords=new Set(['let','set','show','import','include','if','else','for','while','return','break','continue','context']);

/** A bounded lexical aid, not a Typst parser. Every UTF-16 unit stays in the mirror. */
export function documentHighlightTokens(source:string):readonly MathToken[]|null {
  if(source.length>maxSource)return null;
  const result:MathToken[]=[];
  const add=(from:number,to:number,kind:MathTokenKind)=>{
    if(to>from)result.push({from,to,kind,text:source.slice(from,to)});
  };
  const ident=/#([\p{L}_][\p{L}\p{N}\p{M}_-]*)/uy;
  let cursor=0,plain=0;
  while(cursor<source.length){
    const begin=cursor,char=source[cursor];
    if(char==='\\'){cursor=Math.min(cursor+2,source.length);continue;}
    let token:MathTokenKind|null=null;
    if(source.startsWith('/*',cursor)){
      let depth=1;cursor+=2;
      while(cursor<source.length&&depth){
        if(source.startsWith('/*',cursor)){depth++;cursor+=2;}
        else if(source.startsWith('*/',cursor)){depth--;cursor+=2;}
        else cursor++;
      }
      token='comment';
    }else if(source.startsWith('//',cursor)&&source[cursor-1]!==':'){
      while(cursor<source.length&&!/[\r\n]/.test(source[cursor]))cursor++;
      token='comment';
    }else if(char==='`'){
      while(source[cursor]==='`')cursor++;
      const run=cursor-begin;
      while(cursor<source.length){
        if(source[cursor]!=='`'){cursor++;continue;}
        const fence=cursor;while(source[cursor]==='`')cursor++;
        if(cursor-fence===run)break;
      }
      token='string';
    }else if(char==='"'){
      cursor++;
      while(cursor<source.length&&!/[\r\n]/.test(source[cursor])){
        if(source[cursor]==='\\'&&cursor+1<source.length){cursor+=2;continue;}
        if(source[cursor++]==='"')break;
      }
      token='string';
    }else if(char==='#'){
      ident.lastIndex=cursor;
      const matched=ident.exec(source);
      if(matched){cursor=ident.lastIndex;token=controlWords.has(matched[1])?'keyword':'command';}
    }else if(char==='='&&(cursor===0||/[\r\n]/.test(source[cursor-1]))){
      while(source[cursor]==='=')cursor++;
      if(/[ \t]/.test(source[cursor]??''))token='keyword';
    }else if(char==='$'){
      cursor++;token='symbol';
    }
    if(token){add(plain,begin,'plain');add(begin,cursor,token);plain=cursor;if(result.length>maxTokens)return null;}
    if(cursor===begin)cursor++;
  }
  add(plain,source.length,'plain');
  return result.length<=maxTokens?result:null;
}
