import {sanitizeSvg,svgNamespace} from '../../renderer/svg-sanitizer.ts';
import {protocolLimits,type DocumentSvgArtifact,type SizePt} from '../../typst/worker-protocol.ts';

const number='[+-]?(?:\\d+(?:\\.\\d*)?|\\.\\d+)(?:[eE][+-]?\\d+)?';
const translate=new RegExp(`^translate\\(\\s*(${number})(?:\\s*,\\s*|\\s+)(${number})\\s*\\)$`);
const close=(a:number,b:number,tolerance=0.01)=>Number.isFinite(a)&&Number.isFinite(b)&&Math.abs(a-b)<=tolerance;

/** Compare the sanitized DOM with the renderer session, not metadata inferred from that same DOM. */
export function matchesDocumentSvgGeometry(root:Element,pages:readonly SizePt[]):boolean {
  if(root.localName!=='svg'||root.namespaceURI!==svgNamespace||pages.length<1||pages.length>protocolLimits.maxSvgPages)return false;
  const body=Array.from(root.children).filter(child=>child.localName!=='defs'||child.namespaceURI!==svgNamespace);
  if(body.length!==pages.length)return false;
  let y=0,maxWidth=0;
  for(const [i,element] of body.entries()){
    const expected=pages[i]!;
    if(!Number.isFinite(expected.width)||!Number.isFinite(expected.height)||expected.width<=0||expected.height<=0)return false;
    const move=translate.exec(element.getAttribute('transform')??'');
    const w=Number(element.getAttribute('data-page-width')),h=Number(element.getAttribute('data-page-height'));
    if(element.localName!=='g'||element.namespaceURI!==svgNamespace||element.getAttribute('class')!=='typst-page'||
      !move||!close(Number(move[1]),0)||!close(Number(move[2]),y)||w<=0||h<=0||!close(w,expected.width)||!close(h,expected.height))return false;
    y+=expected.height;maxWidth=Math.max(maxWidth,expected.width);
  }
  const box=(root.getAttribute('viewBox')??'').trim().split(/[\s,]+/).map(Number);
  return box.length===4&&close(box[0]!,0)&&close(box[1]!,0)&&close(box[2]!,maxWidth)&&close(box[3]!,y)&&
    close(Number(root.getAttribute('width')),maxWidth)&&close(Number(root.getAttribute('height')),y);
}

export function serializeDocumentSvg(artifact:DocumentSvgArtifact):string|null {
  const clean=sanitizeSvg(artifact.svg,{themeStyle:'none',typstStaticPage:true,scopeFactory:()=> 'typstDocumentPage'});
  return clean.ok&&clean.removedAttributes===0&&clean.removedElements===0&&clean.element&&
    matchesDocumentSvgGeometry(clean.element,artifact.pages)?clean.svg:null;
}
