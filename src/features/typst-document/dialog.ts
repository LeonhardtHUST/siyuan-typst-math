import {triggerDownload, type DownloadDeps} from '../formula-export/export-actions.ts';
import {maxTypstSourceBytes,openTypstOriginal,serializeTypstDraft,workingCopyName,type TypstOriginal} from './working-copy.ts';
import {createDocumentCompilePanel} from './compile-panel.ts';
import {documentDependencyAccept,readDocumentDependencies,readDocumentProject,maxDocumentProjectEntries,type DocumentDependencies} from './dependencies.ts';
import type {TypstDocumentCompileService} from '../../typst/worker-service.ts';
import {installDraftHighlight,type DraftHighlight} from '../formula-editor/highlight.ts';
import {documentHighlightTokens} from './highlight.ts';

const openErrors={name:'请选择扩展名为 .typ 的普通文件。',size:'文件超过 256 KiB 限制。',encoding:'源文件必须是有效的 UTF-8 文本，且不含 NUL。',read:'文件读取失败或读取期间发生变化。'};
const projectErrors={name:'路径或文件名不支持',duplicate:'路径有重名、大小写或文件目录冲突',size:'目录超出数量或体积预算',encoding:'文本不是可读的 UTF-8',read:'文件读取失败',entrypoint:'目录根缺少 main.typ'};

/** No retained filesystem handle: the only read capability is an explicitly selected File list. */
export function showTypstDocumentDialog(document:Document,closed:()=>void,createCompiler:()=>TypstDocumentCompileService):()=>void {
  const dialog=document.createElement('dialog');
  dialog.className='typst-formula-png-options';
  dialog.setAttribute('data-typst-document','1');
  dialog.setAttribute('aria-label','Typst 文档工作副本 · Typst document working copy');
  const heading=document.createElement('h2');heading.textContent='Typst 文档工作副本';
  const notes=document.createElement('p');notes.textContent='可直接起草或选择一个 .typ 文件。仅在内存编辑和另存；编译只读取明确选入的依赖，不覆盖原件。';
  const name=document.createElement('p');name.setAttribute('data-typst-document-name','1');
  const editor=document.createElement('div');editor.className='typst-formula-source';editor.setAttribute('data-typst-document-source-wrap','1');
  const edit=document.createElement('textarea');edit.rows=15;edit.maxLength=maxTypstSourceBytes;edit.spellcheck=false;
  edit.className='typst-formula-editor__input';edit.setAttribute('wrap','off');
  edit.setAttribute('aria-label','Typst 文档源码');edit.setAttribute('data-typst-document-source','1');
  editor.append(edit);
  const button=(key:string,label:string)=>{const b=document.createElement('button');b.type='button';b.className='b3-button b3-button--outline';b.textContent=label;b.setAttribute(`data-typst-document-${key}`,'1');return b;};
  const picker=(key:string)=>{const i=document.createElement('input');i.type='file';i.accept='.typ';i.hidden=true;i.setAttribute(`data-typst-document-${key}`,'1');return i;};
  const select=picker('file'), compare=picker('compare-file'), depPicker=picker('dependency-picker'), projectPicker=picker('project-picker');
  depPicker.multiple=true;depPicker.accept=documentDependencyAccept;
  const projectSupported='webkitdirectory' in projectPicker;
  projectPicker.removeAttribute('accept');projectPicker.setAttribute('webkitdirectory','');
  const open=button('open','打开 .typ 文件');
  const openProject=button('project','打开项目目录（main.typ）');openProject.hidden=!projectSupported;
  const reselect=button('compare','重新选择原件进行对照');
  const download=button('download','下载工作副本');
  const closeButton=button('close','关闭');
  const discard=button('discard','确认放弃草稿并关闭');discard.hidden=true;
  const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('data-typst-document-status','1');
  const depsOpen=button('dependencies-open','选择或替换依赖文件');
  const depsClear=button('dependencies-clear','清除依赖');
  const depsSummary=document.createElement('p');depsSummary.setAttribute('data-typst-document-dependencies','1');
  let original:TypstOriginal|null=null,pending=false,ended=false,composing=false;
  let dependencies:DocumentDependencies=[];
  let projectRoot:string|null=null;
  let depsRead:AbortController|null=null;
  let highlight:DraftHighlight|undefined;
  const compile=createDocumentCompilePanel(document,edit,()=>original?.name??null,()=>!pending&&!ended&&!composing,createCompiler,()=>dependencies);
  dialog.append(heading,notes,name,open,openProject,projectPicker,reselect,download,select,compare,editor,status,
    depsOpen,depsClear,depPicker,depsSummary,compile.element,closeButton,discard);
  const prior=document.activeElement as HTMLElement|null;
  const dirty=()=>edit.value!==(original?.text??'');
  const draw=()=>{
    name.textContent=`${projectRoot===null?'':`${projectRoot}/`}${original?.name??'新建 .typ'}${dirty()?' · 有本地编辑':''}`;
    open.disabled=openProject.disabled=pending||dirty()||composing;
    reselect.disabled=pending||!original||composing;
    download.disabled=depsOpen.disabled=pending||composing;
    depsClear.disabled=pending||composing||dependencies.length===0;
    depsSummary.textContent=dependencies.length===0?'未选入依赖。':`${dependencies.length} 份依赖：${dependencies.map(dep=>dep.path).join('、')}`;
    edit.readOnly=pending;compile.draw();highlight?.update('typst',composing);
  };
  const close=()=>{
    if(ended)return;
    ended=true;depsRead?.abort();dependencies=[];compile.close();highlight?.dispose();dialog.remove();closed();if(prior?.isConnected)prior.focus?.();
  };
  const requestClose=()=>{
    if(composing)return;
    if(!dirty()){close();return;}
    status.textContent='草稿只在此窗口中。可先下载另存；放弃后不会保留内存稿。';
    discard.hidden=false;discard.focus();
  };
  const pick=(input:HTMLInputElement)=>{if(ended)return;input.value='';input.click();};
  open.addEventListener('click',()=>{if(!pending&&!dirty()&&!composing)pick(select);});
  reselect.addEventListener('click',()=>{if(!pending&&original&&!composing)pick(compare);});
  select.addEventListener('change',()=>{
    const file=select.files?.[0];select.value='';
    if(ended||!file||pending||dirty()||composing)return;
    pending=true;draw();status.textContent='正在打开工作副本…';
    void openTypstOriginal(file).then(result=>{
      if(ended)return;
      if(result.ok===false){status.textContent=openErrors[result.reason];return;}
      dependencies=[];projectRoot=null;compile.resetWorld();original=result.original;edit.value=original.text;discard.hidden=true;
      status.textContent='已打开只读原件的工作副本。';
    }).catch(()=>{if(!ended)status.textContent=openErrors.read;}).finally(()=>{if(!ended){pending=false;draw();edit.focus();}});
  });
  openProject.addEventListener('click',()=>{if(projectSupported&&!ended&&!pending&&!dirty()&&!composing)pick(projectPicker);});
  projectPicker.addEventListener('change',()=>{
    const selected=projectPicker.files;
    if(!projectSupported||ended||!selected?.length||pending||dirty()||composing){projectPicker.value='';return;}
    if(selected.length>maxDocumentProjectEntries){projectPicker.value='';status.textContent=`未打开目录：${projectErrors.size}。`;return;}
    const files=Array.from(selected);projectPicker.value='';
    const attempt=new AbortController();depsRead=attempt;
    pending=true;compile.clear();draw();status.textContent='正在读取所选项目目录…';
    void readDocumentProject(files,attempt.signal).then(reply=>{
      if(ended||depsRead!==attempt)return;
      if(reply.ok===false){status.textContent=`未打开目录：${projectErrors[reply.reason]}；保留原编辑内容。`;return;}
      const project=reply.project;
      original=project.original;edit.value=original.text;discard.hidden=true;
      projectRoot=project.root;dependencies=project.dependencies;compile.resetWorld();
      status.textContent=`已打开项目工作副本；未读取 ${project.skipped} 份不支持类型的文件。`;
    }).catch(()=>{if(!ended&&depsRead===attempt)status.textContent='读取目录失败；保留原编辑内容。';}).finally(()=>{
      if(!ended&&depsRead===attempt){depsRead=null;pending=false;draw();edit.focus();}
    });
  });
  compare.addEventListener('change',()=>{
    const source=original,file=compare.files?.[0];compare.value='';
    if(ended||!source||!file||pending||composing)return;
    pending=true;draw();status.textContent='正在对照所选文件…';
    void source.compare(file).then(result=>{
      if(ended)return;
      status.textContent=result==='same'?'所选文件与打开时的字节一致；未改动草稿。':
        result==='different'?'所选同名文件与打开时不同；已保留草稿，可另存后手工合并。':
        result==='other-name'?'文件名不同，无法作为原件对照。':openErrors[result];
    }).catch(()=>{if(!ended)status.textContent=openErrors.read;}).finally(()=>{if(!ended){pending=false;draw();}});
  });
  depsOpen.addEventListener('click',()=>{if(!pending&&!ended&&!composing)pick(depPicker);});
  depPicker.addEventListener('change',()=>{
    const files=Array.from(depPicker.files??[]);depPicker.value='';
    if(ended||pending||composing||files.length===0)return;
    const attempt=new AbortController();depsRead=attempt;
    pending=true;compile.clear();draw();status.textContent='正在读取选择的依赖…';
    void readDocumentDependencies(files,attempt.signal).then(reply=>{
      if(ended||depsRead!==attempt)return;
      if(reply.ok===false){
        status.textContent=`未替换依赖：${{name:'文件名或类型不支持',duplicate:'同名文件',size:'超过数量或体积上限',encoding:'文本无效',read:'文件读取失败'}[reply.reason]}。`;
        return;
      }
      dependencies=reply.dependencies;compile.resetWorld();
      status.textContent='已替换依赖；请重新编译。';
    }).catch(()=>{if(!ended&&depsRead===attempt)status.textContent='读取依赖失败；保留上次选择。';}).finally(()=>{
      if(!ended&&depsRead===attempt){depsRead=null;pending=false;draw();}
    });
  });
  depsClear.addEventListener('click',()=>{
    if(ended||pending||composing||dependencies.length===0)return;
    dependencies=[];compile.resetWorld();draw();status.textContent='已清除依赖；请重新编译。';
  });
  edit.addEventListener('input',()=>{discard.hidden=true;compile.clear();draw();});
  edit.addEventListener('compositionstart',()=>{composing=true;compile.clear();draw();});
  edit.addEventListener('compositionend',()=>{composing=false;draw();});
  download.addEventListener('click',()=>{
    if(ended||pending||composing)return;
    const copy=serializeTypstDraft(edit.value);
    if(copy.ok===false){status.textContent=openErrors[copy.reason];return;}
    const outcome=triggerDownload(new Blob([copy.bytes],{type:'text/plain;charset=utf-8'}),workingCopyName(original?.name??null),{
      createObjectUrl:blob=>URL.createObjectURL(blob),revokeObjectUrl:url=>URL.revokeObjectURL(url),
      createAnchor:()=>document.createElement('a'),appendToBody:anchor=>document.body.append(anchor as ReturnType<DownloadDeps['createAnchor']> & Node),
    });
    status.textContent=outcome.ok?'已请求下载副本；请在浏览器下载中确认。原件未写入。':'无法发起下载，草稿未丢失。';
  });
  closeButton.addEventListener('click',requestClose);
  discard.addEventListener('click',()=>{if(!composing&&!discard.hidden)close();});
  dialog.addEventListener('cancel',event=>{event.preventDefault();requestClose();});
  dialog.addEventListener('close',close);
  draw();document.body.append(dialog);
  try{
    dialog.showModal();
    highlight=installDraftHighlight(editor,edit,{tokenize:documentHighlightTokens,matchBrackets:false});
    highlight?.update('typst',false);
    edit.focus();
  }catch(error){close();throw error;}
  return close;
}
