import {triggerDownload, type DownloadDeps} from '../formula-export/export-actions.ts';
import {maxTypstSourceBytes,openTypstOriginal,serializeTypstDraft,workingCopyName,type TypstOriginal} from './working-copy.ts';
import {createDocumentCompilePanel} from './compile-panel.ts';
import {documentDependencyAccept,readDocumentDependencies,readDocumentProject,maxDocumentProjectEntries,type DocumentDependencies} from './dependencies.ts';
import type {TypstDocumentCompileService} from '../../typst/worker-service.ts';
import {installDraftHighlight,type DraftHighlight} from '../formula-editor/highlight.ts';
import {documentHighlightTokens} from './highlight.ts';
import {t} from '../../i18n/index.ts';

const openErrors={name:t('dialog.typstDocument.openError.name'),size:t('dialog.typstDocument.openError.size'),encoding:t('dialog.typstDocument.openError.encoding'),read:t('dialog.typstDocument.openError.read')};
const projectErrors={name:t('dialog.typstDocument.projectError.name'),duplicate:t('dialog.typstDocument.projectError.duplicate'),size:t('dialog.typstDocument.projectError.size'),encoding:t('dialog.typstDocument.projectError.encoding'),read:t('dialog.typstDocument.readError'),entrypoint:t('dialog.typstDocument.projectError.entrypoint')};

/** No retained filesystem handle: the only read capability is an explicitly selected File list. */
export function showTypstDocumentDialog(document:Document,closed:()=>void,createCompiler:()=>TypstDocumentCompileService):()=>void {
  const dialog=document.createElement('dialog');
  dialog.className='typst-formula-png-options';
  dialog.setAttribute('data-typst-document','1');
  dialog.setAttribute('aria-label',t('dialog.typstDocument.label'));
  const heading=document.createElement('h2');heading.textContent=t('dialog.typstDocument.title');
  const notes=document.createElement('p');notes.textContent=t('dialog.typstDocument.notes');
  const name=document.createElement('p');name.setAttribute('data-typst-document-name','1');
  const editor=document.createElement('div');editor.className='typst-formula-source';editor.setAttribute('data-typst-document-source-wrap','1');
  const edit=document.createElement('textarea');edit.rows=15;edit.maxLength=maxTypstSourceBytes;edit.spellcheck=false;
  edit.className='typst-formula-editor__input';edit.setAttribute('wrap','off');
  edit.setAttribute('aria-label',t('dialog.typstDocument.sourceLabel'));edit.setAttribute('data-typst-document-source','1');
  editor.append(edit);
  const button=(key:string,label:string)=>{const b=document.createElement('button');b.type='button';b.className='b3-button b3-button--outline';b.textContent=label;b.setAttribute(`data-typst-document-${key}`,'1');return b;};
  const picker=(key:string)=>{const i=document.createElement('input');i.type='file';i.accept='.typ';i.hidden=true;i.setAttribute(`data-typst-document-${key}`,'1');return i;};
  const select=picker('file'), compare=picker('compare-file'), depPicker=picker('dependency-picker'), projectPicker=picker('project-picker');
  depPicker.multiple=true;depPicker.accept=documentDependencyAccept;
  const projectSupported='webkitdirectory' in projectPicker;
  projectPicker.removeAttribute('accept');projectPicker.setAttribute('webkitdirectory','');
  const open=button('open',t('dialog.typstDocument.open'));
  const openProject=button('project',t('dialog.typstDocument.openProject'));openProject.hidden=!projectSupported;
  const reselect=button('compare',t('dialog.typstDocument.compare'));
  const download=button('download',t('dialog.typstDocument.download'));
  const closeButton=button('close',t('common.close'));
  const discard=button('discard',t('dialog.typstDocument.discard'));discard.hidden=true;
  const status=document.createElement('p');status.setAttribute('role','status');status.setAttribute('data-typst-document-status','1');
  const depsOpen=button('dependencies-open',t('dialog.typstDocument.dependenciesOpen'));
  const depsClear=button('dependencies-clear',t('dialog.typstDocument.dependenciesClear'));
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
    name.textContent=`${projectRoot===null?'':`${projectRoot}/`}${original?.name??t('dialog.typstDocument.untitled')}${dirty()?` · ${t('dialog.typstDocument.localEdits')}`:''}`;
    open.disabled=openProject.disabled=pending||dirty()||composing;
    reselect.disabled=pending||!original||composing;
    download.disabled=depsOpen.disabled=pending||composing;
    depsClear.disabled=pending||composing||dependencies.length===0;
    depsSummary.textContent=dependencies.length===0?t('dialog.typstDocument.dependenciesNone'):t('dialog.typstDocument.dependenciesSelected',{count:dependencies.length,paths:dependencies.map(dep=>dep.path).join(t('common.listSeparator'))});
    edit.readOnly=pending;compile.draw();highlight?.update('typst',composing);
  };
  const close=()=>{
    if(ended)return;
    ended=true;depsRead?.abort();dependencies=[];compile.close();highlight?.dispose();dialog.remove();closed();if(prior?.isConnected)prior.focus?.();
  };
  const requestClose=()=>{
    if(composing)return;
    if(!dirty()){close();return;}
    status.textContent=t('dialog.typstDocument.discardHint');
    discard.hidden=false;discard.focus();
  };
  const pick=(input:HTMLInputElement)=>{if(ended)return;input.value='';input.click();};
  open.addEventListener('click',()=>{if(!pending&&!dirty()&&!composing)pick(select);});
  reselect.addEventListener('click',()=>{if(!pending&&original&&!composing)pick(compare);});
  select.addEventListener('change',()=>{
    const file=select.files?.[0];select.value='';
    if(ended||!file||pending||dirty()||composing)return;
    pending=true;draw();status.textContent=t('dialog.typstDocument.opening');
    void openTypstOriginal(file).then(result=>{
      if(ended)return;
      if(result.ok===false){status.textContent=openErrors[result.reason];return;}
      dependencies=[];projectRoot=null;compile.resetWorld();original=result.original;edit.value=original.text;discard.hidden=true;
      status.textContent=t('dialog.typstDocument.opened');
    }).catch(()=>{if(!ended)status.textContent=openErrors.read;}).finally(()=>{if(!ended){pending=false;draw();edit.focus();}});
  });
  openProject.addEventListener('click',()=>{if(projectSupported&&!ended&&!pending&&!dirty()&&!composing)pick(projectPicker);});
  projectPicker.addEventListener('change',()=>{
    const selected=projectPicker.files;
    if(!projectSupported||ended||!selected?.length||pending||dirty()||composing){projectPicker.value='';return;}
    if(selected.length>maxDocumentProjectEntries){projectPicker.value='';status.textContent=t('dialog.typstDocument.projectRejected',{reason:projectErrors.size});return;}
    const files=Array.from(selected);projectPicker.value='';
    const attempt=new AbortController();depsRead=attempt;
    pending=true;compile.clear();draw();status.textContent=t('dialog.typstDocument.readingProject');
    void readDocumentProject(files,attempt.signal).then(reply=>{
      if(ended||depsRead!==attempt)return;
      if(reply.ok===false){status.textContent=t('dialog.typstDocument.projectOpenFailed',{reason:projectErrors[reply.reason]});return;}
      const project=reply.project;
      original=project.original;edit.value=original.text;discard.hidden=true;
      projectRoot=project.root;dependencies=project.dependencies;compile.resetWorld();
      status.textContent=t('dialog.typstDocument.projectOpened',{skipped:project.skipped});
    }).catch(()=>{if(!ended&&depsRead===attempt)status.textContent=t('dialog.typstDocument.projectReadFailed');}).finally(()=>{
      if(!ended&&depsRead===attempt){depsRead=null;pending=false;draw();edit.focus();}
    });
  });
  compare.addEventListener('change',()=>{
    const source=original,file=compare.files?.[0];compare.value='';
    if(ended||!source||!file||pending||composing)return;
    pending=true;draw();status.textContent=t('dialog.typstDocument.comparing');
    void source.compare(file).then(result=>{
      if(ended)return;
      status.textContent=result==='same'?t('dialog.typstDocument.compareSame'):
        result==='different'?t('dialog.typstDocument.compareDifferent'):
        result==='other-name'?t('dialog.typstDocument.compareOtherName'):openErrors[result];
    }).catch(()=>{if(!ended)status.textContent=openErrors.read;}).finally(()=>{if(!ended){pending=false;draw();}});
  });
  depsOpen.addEventListener('click',()=>{if(!pending&&!ended&&!composing)pick(depPicker);});
  depPicker.addEventListener('change',()=>{
    const files=Array.from(depPicker.files??[]);depPicker.value='';
    if(ended||pending||composing||files.length===0)return;
    const attempt=new AbortController();depsRead=attempt;
    pending=true;compile.clear();draw();status.textContent=t('dialog.typstDocument.readingDependencies');
    void readDocumentDependencies(files,attempt.signal).then(reply=>{
      if(ended||depsRead!==attempt)return;
      if(reply.ok===false){
        status.textContent=t('dialog.typstDocument.dependenciesRejected',{reason:{name:t('dialog.typstDocument.dependencyError.name'),duplicate:t('dialog.typstDocument.dependencyError.duplicate'),size:t('dialog.typstDocument.dependencyError.size'),encoding:t('dialog.typstDocument.dependencyError.encoding'),read:t('dialog.typstDocument.readError')}[reply.reason]});
        return;
      }
      dependencies=reply.dependencies;compile.resetWorld();
      status.textContent=t('dialog.typstDocument.dependenciesReplaced');
    }).catch(()=>{if(!ended&&depsRead===attempt)status.textContent=t('dialog.typstDocument.dependenciesReadFailed');}).finally(()=>{
      if(!ended&&depsRead===attempt){depsRead=null;pending=false;draw();}
    });
  });
  depsClear.addEventListener('click',()=>{
    if(ended||pending||composing||dependencies.length===0)return;
    dependencies=[];compile.resetWorld();draw();status.textContent=t('dialog.typstDocument.dependenciesCleared');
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
    status.textContent=outcome.ok?t('dialog.typstDocument.downloadRequested'):t('dialog.typstDocument.downloadFailed');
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
