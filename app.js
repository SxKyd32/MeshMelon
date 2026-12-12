import {readBatch} from './zip-batch.js';
import {renderReport} from './report.js';
import * as T from 'three';
import { GLTFLoader } from 'three/addons/loaders/GLTFLoader.js';
import { DRACOLoader } from 'three/addons/loaders/DRACOLoader.js';
import { MeshoptDecoder } from 'three/addons/libs/meshopt_decoder.module.js';
import decoderURL from 'three/examples/jsm/libs/draco/gltf/draco_decoder.js?embedded';
import {inspect,readContainer} from './inspect.js';
import {assess} from './assessment.js';
import {groupResults} from './result-cards.js';
import {presets,budgetGeometry,evaluateBudget} from './budgets.js';
import {createView} from './view.js';
import {createResources} from './resources.js';

const $=id=>document.getElementById(id), format=n=>n.toLocaleString('zh-CN');
const rows=[
 ['多视角造型','clay','旋转灰模，对照参考图检查轮廓、背面厚度、比例和部件数量。'],
 ['几何结构完整性','clay','检查部件粘连、浮空碎片和意外封口。留意把手内孔、薄片及遮挡面。'],
 ['贴图与几何对齐','material','检查纹样跨接缝是否连续，贴图边界与模型部件是否对齐。纯色材质可记为不适用。'],
 ['材质与光照响应','material','拖动光照滑块，观察高光是否移动，基础色是否含固定阴影。'],
 ['UV 质量','uv','棋盘使用第一套 UV。观察方格是否拉伸、密度是否一致，结合材质视图核对接缝。'],
 ['面数与几何利用率','wire','观察曲面轮廓和平面的三角形密度。项目硬上限可在「自动检测」中填写。'],
 ['网格清理与可编辑性','wire','结合开边、非流形边、退化面计数检查内部面和零散部件。']
];
const skinRow=['角色变形','material','播放文件内动画，观察肩、肘和手指。缺少动作时，请在绑定工具中测试后记录结论。'];
const ratings=['需返修','通过','优秀','不适用'];
let view,active,request=0,checklist=rows,reviews=[],budget=null,key='',busy=false;
let batch=null, locked=false;
const resources=createResources(()=>view,()=>mode('material'));
let navigation=null;
function endSelection(){
  if(navigation)view?.clearIssue();
  navigation=null;$('issueTools').hidden=true;
}
function goToIssue(index){
  const {groups,total}=navigation;
  let offset=index;
  for(const group of groups){
    const stride=group.kind==='edge'?2:1,length=group.values.length/stride;
    if(offset>=length){offset-=length;continue;}
    const value=group.values[offset*stride];
    const {mesh,kind}=group;
    let vertices=null,label=value;
    if(kind==='face'){
      const idx=mesh.geometry.index;
      vertices=[0,1,2].map(c=>idx?idx.getX(value*3+c):value*3+c);
      label='三角面 #'+(value+1);
    }else if(kind==='edge'){
      vertices=[value,group.values[offset*2+1]];label='边 '+vertices.map(n=>n+1).join('–');
    }else if(kind==='image'){
      label=value.label;resources.openIssueImage(value.image,label);
    }
    view?.selectIssue(mesh,vertices);
    $('issueLabel').textContent=group.name+' · '+label;
    $('issueIndex').textContent=(index+1)+' / '+total;
    $('prevIssue').disabled=index===0;$('nextIssue').disabled=index===total-1;
    $('issueTools').hidden=false;navigation.index=index;
    break;
  }
}
$('closeIssue').onclick=endSelection;
$('prevIssue').onclick=()=>goToIssue(navigation.index-1);
$('nextIssue').onclick=()=>goToIssue(navigation.index+1);
$('reset').addEventListener('click',endSelection);
document.addEventListener('keydown',event=>{if(event.key==='Escape'&&!$('textureDialog').open)endSelection();});
const draco=new DRACOLoader(new T.LoadingManager().setURLModifier(()=>decoderURL));
draco.setDecoderConfig({type:'js'});
function el(tag,txt,cls){const e=document.createElement(tag);if(txt!==undefined)e.textContent=txt;if(cls)e.className=cls;return e;}
function notice(msg){$('notice').textContent=msg;$('notice').hidden=!msg;}
function mode(name){
  view?.mode(name);
  const diagnostic=['baseColor','normals'].includes(name);
  const other=$('debugView').options[0];
  other.textContent=document.querySelector('[data-mode="'+name+'"]')?.textContent??'';
  $('debugView').value=diagnostic||name==='material'?name:'other';
  $('viewLabel').textContent=diagnostic?$('debugView').selectedOptions[0].textContent:'透视视图';
  document.querySelectorAll('[data-mode]').forEach(b=>{b.classList.toggle('active',b.dataset.mode===name);b.setAttribute('aria-pressed',String(b.dataset.mode===name))});
}
document.querySelectorAll('[data-mode]').forEach(b=>b.onclick=()=>mode(b.dataset.mode));
const panels=document.querySelectorAll('[data-panel]');
for(const button of panels){
  button.onclick=()=>{
    for(const tab of panels){
      const selected=tab===button;
      $(tab.dataset.panel).hidden=!selected;
      tab.setAttribute('aria-pressed',String(selected));
    }
  };
}
$('reset').onclick=()=>view?.fit();
$('light').oninput=e=>view?.setLight(+e.target.value);
$('debugView').onchange=e=>mode(e.target.value);
$('exposure').oninput=e=>view?.expose(Number(e.target.value));
$('gridToggle').onchange=e=>view?.gridVisible(e.target.checked);
$('playPause').onclick=()=>view?.togglePlayback();
$('playhead').oninput=e=>view?.seek(Number(e.target.value));
$('stage').addEventListener('cliptime',({detail:{time,duration,playing}})=>{
  $('playhead').max=duration;$('playhead').value=time;
  $('clipTime').textContent=time.toFixed(2)+' / '+duration.toFixed(2)+' s';
  $('playPause').textContent=playing?'暂停':'播放';
});
const displayOptions=document.querySelector('.displayOptions');
document.addEventListener('pointerdown',event=>{if(!displayOptions.contains(event.target))displayOptions.open=false;});
displayOptions.onkeydown=event=>{if(event.key==='Escape'){displayOptions.open=false;displayOptions.querySelector('summary').focus();}};
function save(){rememberCurrent();renderBatch();try{localStorage.setItem(key,JSON.stringify({reviews,budget,preset:$('preset').value,target:$('budgetTarget').value}));}catch{notice('浏览器无法保存复核进度，请导出报告留存。');}}
function progress(){
  const count=reviews.filter(x=>x.status!=='待复核').length;
  $('progress').textContent=count+' / '+reviews.length;
  $('progressBar').max=reviews.length;
  $('progressBar').value=count;
}
function renderChecks(){
  $('checks').replaceChildren();
  checklist.forEach(([title,display,help],i)=>{
    const review=reviews[i],card=el('article',undefined,'reviewCard');
    const head=el('div',undefined,'reviewHead'),toggle=el('button',review.note?'已备注':'详情');
    const body=el('div',undefined,'reviewbody'),notes=el('textarea'),clear=el('button','清除评分');
    body.id='reviewDetail'+i;body.hidden=true;
    toggle.setAttribute('aria-label',title+'的提示与备注');
    toggle.setAttribute('aria-controls',body.id);toggle.setAttribute('aria-expanded','false');
    toggle.onclick=()=>{
      body.hidden=!body.hidden;toggle.setAttribute('aria-expanded',String(!body.hidden));
      if(!body.hidden)mode(display);
    };
    head.append(el('h3',title),toggle);
    const choices=el('fieldset',undefined,'ratingChoices');
    choices.setAttribute('aria-label',title+'评分');
    for(const value of ratings){
      const label=el('label'),input=el('input');
      input.type='radio';input.name='rating'+i;input.value=value;input.checked=review.status===value;
      input.onchange=()=>{review.status=value;clear.disabled=false;progress();save();};
      label.append(input,el('span',value));choices.append(label);
    }
    clear.disabled=review.status==='待复核';
    clear.onclick=()=>{
      choices.querySelector(':checked').checked=false;review.status='待复核';
      clear.disabled=true;progress();save();choices.querySelector('input').focus();
    };
    notes.value=review.note;notes.placeholder='添加备注…';notes.setAttribute('aria-label',title+'备注');
    notes.oninput=()=>{review.note=notes.value;toggle.textContent=review.note?'已备注':'详情';save();};
    body.append(el('p',help),notes,clear);card.append(head,choices,body);$('checks').append(card);
  });progress();
}
for(const [id,preset] of presets){
  $('preset').add(new Option(preset.name+' · '+format(preset.limit)+' 面',id));
}
$('preset').add(new Option('自定义','custom'));
function budgetResult(){
  return evaluateBudget(active.geometry,presets.get($('preset').value),budget,$('budgetTarget').value);
}
function showBudget(){
  const preset=presets.get($('preset').value),result=budgetResult();
  const hard=result.limit!==null;
  $('budget').readOnly=Boolean(preset);
  $('limitLabel').hidden=$('budget').hidden=Boolean(preset);
  if(preset)$('budget').value=preset.limit;
  const hasParts=active.geometry.targets.some(t=>t.triangles<active.geometry.targets[0].triangles);
  $('budgetTarget').hidden=$('targetLabel').hidden=!hasParts;
  $('budgetState').textContent=result.scope+' · '+format(result.actual)+' 面'+(hard?' · '+result.status:'');
  if($('budgetChip'))$('budgetChip').textContent=hard?result.name+' · '+format(result.limit):'未设置';
  $('budgetState').classList.toggle('warn',result.status==='不达标');
}
$('preset').onchange=$('budgetTarget').onchange=()=>{
  if(!active)return;
  $('budget').value=budget??'';
  active.assessment=null;showBudget();showResults();save();
};
$('budget').oninput=()=>{
  if(!active)return;
  const input=$('budget');budget=input.validity.valid&&Number.isSafeInteger(input.valueAsNumber)&&input.valueAsNumber>0?input.valueAsNumber:null;
  showBudget();
  if(!input.validity.valid || (input.value && budget===null))$('budgetState').textContent='请输入有效的正整数。';
  active.assessment=null;
  showResults();
  save();
};
function showResults(){
  endSelection();
  const result=active.assessment;
  const input=$('budget');
  $('runChecks').disabled=busy || (!input.readOnly && (!input.validity.valid || Boolean(input.value && budget===null)));
  $('runChecks').textContent=result?'重新检测':'一键检测';
  $('details').replaceChildren();
  if(!result){
    $('scanSummary').textContent='点击一键检测，查看各项实测值与判定结果。';
    $('groups')?.replaceChildren();
    return;
  }
  const counts=new Map();
  for(const item of result.项目){
    counts.set(item.结果,(counts.get(item.结果)||0)+1);
    const card=el('article',undefined,'metricrow');
    const heading=el('div',undefined,'resultHead');
    const badge=el('strong',item.结果,'resultBadge');
    badge.dataset.status=item.结果;
    heading.append(el('b',item.检查项),badge);
    card.append(heading,el('span',item.实测,'measured'),el('span',item.判定依据,'rule'));
    if(item.涉及位置.length)card.append(el('small','位置举例 · '+item.涉及位置.join('、')));
    const groups=active.issues[item.检查项];
    if(groups?.length && (view||groups[0].kind==='image')){
      const total=groups.reduce((n,g)=>n+g.values.length/(g.kind==='edge'?2:1),0);
      const labels={face:'定位三角面',edge:'定位边',mesh:'定位网格',image:'查看贴图'};
      const locate=el('button',labels[groups[0].kind]+'　›','locateIssue');
      locate.onclick=()=>{
        endSelection();
        if(!$('clearSolo').hidden)$('clearSolo').click();
        navigation={groups,total,index:0};goToIssue(0);
        if(groups[0].kind!=='image')$('issueTools').scrollIntoView({block:'nearest'});
      };
      card.append(locate);
    }
    $('details').append(card);
  }
  $('scanSummary').textContent='已检测 '+result.项目.length+' 项 · '+[...counts].map(([label,n])=>label+' '+n).join(' / ');
  if($('groups'))groupResults(result,$('groups'),$('details'),$('scanSummary'));
}
function scanCurrent(){
  const policy=budgetResult();
  active.issues['三角面预算']=[];
  if(policy.status==='不达标'){
    active.asset.scene.traverse(mesh=>{
      if(!mesh.isMesh)return;
      let match=policy.targetId==='all';
      for(let n=mesh;n&&!match;n=n.parent){
        const a=active.asset.parser.associations.get(n);
        if(!a)continue;
        match=String(a.nodes)===policy.targetId;
      }
      if(match)active.issues['三角面预算'].push({mesh,name:mesh.name||'网格',kind:'mesh',values:['预算统计范围']});
    });
  }
  active.assessment=assess(active.metrics,policy);
  rememberCurrent();
}
$('runChecks').onclick=()=>{
  if(!active || busy || $('runChecks').disabled)return;
  scanCurrent();showResults();renderBatch();
};
function release(asset){
  const disposed=new Set();function drop(o){if(!disposed.has(o)){o.dispose();disposed.add(o);}}
  for(const scene of asset.scenes)scene.traverse(o=>{if(o.geometry)drop(o.geometry);if(o.material)for(const m of [].concat(o.material)){
    for(const t of Object.values(m))if(t?.isTexture){drop(t);if(t.image?.close&&!disposed.has(t.image)){t.image.close();disposed.add(t.image);}}
    drop(m);
  }});
}
async function prepare(file){
  let asset;
  try{
    const buffer=await file.arrayBuffer(),json=readContainer(buffer);
    if((json.extensionsRequired||[]).includes('KHR_texture_basisu'))throw Error('此版本不支持必须使用 KTX2/Basis 的文件，请导出 PNG 或 JPEG 贴图。');
    const manager=new T.LoadingManager();let failed=false;
    manager.onError=()=>failed=true;
    manager.setURLModifier(url=>{if(!/^(data:|blob:)/i.test(url))throw Error('发现外部资源。请导出自包含 GLB。');return url;});
    const loader=new GLTFLoader(manager).setDRACOLoader(draco).setMeshoptDecoder(MeshoptDecoder);
    asset=await loader.parseAsync(buffer,'');
    if(failed)throw Error('有内嵌资源无法解码，请检查图像或重新导出 GLB。');
    const issues={};
    const metrics=await inspect(asset.scene,issues);
    const sha=Array.from(new Uint8Array(await crypto.subtle.digest('SHA-256',buffer)),b=>b.toString(16).padStart(2,'0')).join('');
    let skin=false;asset.scene.traverse(o=>{if(o.isSkinnedMesh)skin=true});
    return {asset,name:file.name,size:file.size,sha,metrics,issues,skin,geometry:budgetGeometry(json)};
  }catch(error){if(asset)release(asset);throw error;}
}
function preferenceKey(model,entry){
  const base='meshscope-v1-'+model.sha;
  return entry?base+'-zip-'+JSON.stringify([batch.name,entry.path,entry.index]):base;
}
function preferences(model,entry){
  let saved;
  try{saved=JSON.parse(localStorage.getItem(preferenceKey(model,entry))??localStorage.getItem(preferenceKey(model)));}catch{}
  const list=model.skin?[...rows,skinRow]:rows;
  const manual=Number.isSafeInteger(saved?.budget)&&saved.budget>0?saved.budget:null;
  const preset=presets.has(saved?.preset)?saved.preset:'custom';
  const target=model.geometry.targets.some(t=>t.id===saved?.target)?saved.target:'all';
  const notes=list.map((_,i)=>({status:ratings.includes(saved?.reviews?.[i]?.status)?saved.reviews[i].status:'待复核',note:String(saved?.reviews?.[i]?.note||'')}));
  return {list,manual,preset,target,notes};
}
async function load(file,entry=null){
  const token=++request;busy=true;$('export').disabled=true;notice('正在读取 '+file.name+' …');
  let asset;
  try{
    const model=await prepare(file);
    asset=model.asset;
    if(token!==request)return false;
    $('start').hidden=true;
    $('workspace').hidden=false;
    if(!view){
      try{view=createView($('stage'));$('renderError').hidden=true;}
      catch{$('renderError').hidden=false;}
    }
    const old=active?.asset;view?.display(asset);
    active={...model,entry};asset=null;if(old)release(old);
    const prefs=preferences(model,entry);
    checklist=prefs.list;reviews=prefs.notes;budget=prefs.manual;key=preferenceKey(model,entry);
    $('preset').value=prefs.preset;
    $('budgetTarget').replaceChildren(...model.geometry.targets.map(t=>new Option(t.id==='all'?t.name:'　'.repeat(Math.min(5,t.depth))+t.name+' · #'+t.id,t.id)));
    $('budgetTarget').value=prefs.target;
    $('budget').value=budget??'';$('assetName').textContent=file.name;
    $('fileInfo').textContent='GLB 2.0　/　'+(file.size/1048576).toFixed(2)+' MiB';
    const metrics=model.metrics;
    for(const [id,n] of [['tris',metrics.triangles],['verts',metrics.vertices],['mats',metrics.materials],['tex',metrics.images.length]])$(id).textContent=format(n);
    $('clip')?.remove();
    $('transport').hidden=true;
    if(active.asset.animations.length){
      const clips=el('select');clips.id='clip';clips.setAttribute('aria-label','动作预览');clips.add(new Option('静止姿势',''));
      active.asset.animations.forEach((a,i)=>clips.add(new Option(a.name||'动作 '+(i+1),i)));
      clips.onchange=()=>{
        const clip=active.asset.animations[clips.value];
        $('transport').hidden=!clip || !view;view?.animate(clip);
      };
      document.querySelector('.viewbar').prepend(clips);
    }
    mode('material');resources.bind(active.asset);renderChecks();showBudget();notice('');
    if(entry?.report?.自动检测?.项目)scanCurrent();
    if(entry)entry.error=null;
    return true;
  }catch(e){if(entry)entry.error=e.message;if(token===request)notice(file.name+' 导入失败。'+e.message+(active?'　当前仍显示 '+active.name+'。':''));}
  finally{
    if(asset)release(asset);
    if(token===request){
      busy=false;
      if(active)showResults();
      $('start').hidden=Boolean(active);
      $('workspace').hidden=!active;
      $('open').hidden=!active;
      $('export').hidden=!active;
      $('export').disabled=!active;
    }
  }
}
$('open').onclick=()=>$('file').click();
$('choose').onclick=()=>$('file').click();
window.addEventListener('keydown',event=>{
  if((event.ctrlKey||event.metaKey)&&!event.shiftKey&&!event.altKey&&event.key.toLowerCase()==='o'){
    event.preventDefault();
    if(!event.repeat)$('file').click();
  }
});
$('file').onchange=e=>{const f=e.target.files[0];if(f)importFile(f);e.target.value='';};
window.ondragover=e=>{e.preventDefault();document.body.classList.add('drag');};
window.ondragleave=e=>{if(!e.relatedTarget)document.body.classList.remove('drag');};
window.ondrop=e=>{e.preventDefault();document.body.classList.remove('drag');const f=e.dataTransfer.files[0];if(f)importFile(f);};
$('export').onclick=()=>{
  if(!active||busy||locked)return;
  download(currentReport(),active.name.replace(/\.glb$/i,'')+'-检查报告.html');
};
function currentReport(){return makeReport(active,budgetResult(),checklist,reviews);}
function rememberCurrent(){
  if(active?.entry)active.entry.report=currentReport();
}
function makeReport(model,policy,list,notes){
  const hardLimit=policy.limit;
  return {工具:'MeshScope',时间:new Date().toISOString(),文件:model.name,字节数:model.size,SHA256:model.sha,
    统计范围:'默认场景。面数、顶点数按实例累计，其余几何诊断按几何去重。边计数跳过单份超过25万面的几何。',自动指标:model.metrics,三角面硬上限:hardLimit,预算结果:policy.status,面数预算:policy,
    自动检测:model.assessment??{状态:'待检测'}, 
    人工复核:list.map(([title],i)=>({检查项:title,结果:notes[i].status,备注:notes[i].note}))};
}
function download(report,filename){
  const url=URL.createObjectURL(new Blob([renderReport(report)],{type:'text/html;charset=utf-8'}));
  const a=el('a');a.href=url;a.download=filename;a.click();setTimeout(()=>URL.revokeObjectURL(url),10000);
};

function entryStatus(entry){
  if(entry.error)return '读取失败';
  const items=entry.report?.自动检测?.项目;
  if(!items)return '待检测';
  if(items.some(i=>i.结果==='不达标'))return '有问题';
  if(items.some(i=>['需复核','检测不完整','待设上限'].includes(i.结果)))return '待处理';
  return '达标';
}
function batchCounts(){
  const totals={模型数:batch.entries.length,已检测:0,有问题:0,待处理:0,达标:0,读取失败:0,待检测:0};
  for(const entry of batch.entries){
    const status=entryStatus(entry);
    totals[status]++;
    if(entry.report?.自动检测?.项目 && !entry.error)totals.已检测++;
  }
  return totals;
}
function renderBatch(){
  const bar=$('batchBar');
  if(!bar)return;
  bar.hidden=!batch;
  if(!batch)return;
  const totals=batchCounts();
  $('batchName').textContent=batch.name;
  $('batchState').textContent='已检 '+totals.已检测+' / '+totals.模型数+(totals.读取失败?' · 失败 '+totals.读取失败:'');
  const current=batch.entries.indexOf(active?.entry);
  $('modelPosition').textContent=(current<0?'–':current+1)+' / '+batch.entries.length;
  $('batchModel').disabled=locked;
  $('prevModel').disabled=locked||current<=0;
  $('nextModel').disabled=locked||current>=batch.entries.length-1;
  $('scanBatch').disabled=locked;
  $('exportBatch').disabled=locked || !batch.entries.some(entry=>entry.report||entry.error);
}
async function exclusive(task){
  if(locked||busy)return;
  locked=true;
  $('workspace').inert=true;
  $('open').disabled=$('choose').disabled=true;
  renderBatch();
  try{await task();}
  catch(error){notice(error.message);}
  finally{
    locked=false;$('workspace').inert=false;
    $('open').disabled=$('choose').disabled=false;
    renderBatch();
  }
}
async function previewEntry(entry){
  try{return await load(batch.extract(entry),entry);}
  catch(error){entry.error=error.message;notice(entry.path+' 读取失败。'+error.message);return false;}
}
function importFile(file){
  return exclusive(async()=>{
    if($('modelDialog')?.open)$('modelDialog').close();
    if(!/\.zip$/i.test(file.name)||!$('batchBar')){
      if(await load(file))batch=null;
      return;
    }
    notice('正在打开 '+file.name+' …');
    const next=await readBatch(file);
    batch=next;renderBatch();
    for(const entry of next.entries){
      if(await previewEntry(entry))return;
    }
    notice('包内模型均读取失败，可导出批量报告查看原因。');
  });
}
if($('batchBar')){
  const dialog=$('modelDialog'),list=$('modelRows'),search=$('modelSearch'),message=$('modelMessage');
  function showMessage(value){
    message.textContent=value;message.hidden=!value;
  }
  function renderModels(){
    const query=search.value.trim().toLowerCase();
    const fragment=document.createDocumentFragment();
    for(const [index,entry] of batch.entries.entries()){
      if(!entry.path.toLowerCase().includes(query))continue;
      const parts=entry.path.split(/[\\/]/),name=parts.pop();
      const row=el('button',undefined,'modelRow'),info=el('span',undefined,'modelInfo');
      info.append(el('b',name));
      if(parts.length)info.append(el('small',parts.join('/')));
      const status=entryStatus(entry),badge=el('span',status,'modelStatus');
      badge.dataset.status=status;
      const current=active?.entry===entry;
      row.setAttribute('aria-current',String(current));
      row.title=entry.path;row.dataset.index=index;
      const marker=el('span',current?'✓':'◇','modelMark');
      marker.setAttribute('aria-hidden','true');
      row.append(marker,info,badge);
      fragment.append(row);
    }
    list.replaceChildren(fragment);
    showMessage(list.childElementCount?'':'没有匹配的模型');
  }
  async function switchModel(index){
    const entry=batch.entries[index];
    if(!entry||locked)return;
    if(entry===active?.entry){dialog.close();return;}
    list.inert=true;search.disabled=true;
    let loaded=false;
    try{
      if(dialog.open)showMessage('正在打开 '+entry.path);
      await exclusive(async()=>{loaded=await previewEntry(entry);});
    }finally{list.inert=false;search.disabled=false;}
    if(dialog.open){
      if(loaded){dialog.close();$('batchModel').focus();}
      else{renderModels();showMessage(entry.path+' · '+(entry.error||'读取失败'));search.focus();}
    }
  }
  $('batchModel').onclick=()=>{
    $('modelArchive').textContent=batch.name;
    search.value='';renderModels();dialog.showModal();search.focus();
    list.querySelector('[aria-current=true]')?.scrollIntoView({block:'nearest'});
  };
  $('closeModels').onclick=()=>dialog.close();
  dialog.onclick=event=>{
    if(event.target!==dialog)return;
    const rect=dialog.getBoundingClientRect();
    if(event.clientX<rect.left||event.clientX>rect.right||event.clientY<rect.top||event.clientY>rect.bottom)dialog.close();
  };
  search.oninput=renderModels;
  list.onclick=event=>{
    const row=event.target.closest('.modelRow');
    if(row)switchModel(Number(row.dataset.index));
  };
  $('prevModel').onclick=()=>switchModel(batch.entries.indexOf(active?.entry)-1);
  $('nextModel').onclick=()=>switchModel(batch.entries.indexOf(active?.entry)+1);
  $('scanBatch').onclick=()=>exclusive(async()=>{
    for(const [i,entry] of batch.entries.entries()){
      $('batchState').textContent='检查 '+(i+1)+' / '+batch.entries.length+' · '+entry.path;
      await new Promise(resolve=>setTimeout(resolve,0));
      let model;
      try{
        if(active?.entry===entry){scanCurrent();showResults();}
        else{
          model=await prepare(batch.extract(entry));
          const settings=preferences(model,entry);
          const policy=evaluateBudget(model.geometry,presets.get(settings.preset),settings.manual,settings.target);
          model.assessment=assess(model.metrics,policy);
          entry.report=makeReport(model,policy,settings.list,settings.notes);
        }
        entry.error=null;
      }catch(error){entry.error=error.message;entry.report=null;}
      finally{if(model)release(model.asset);}
    }
    const c=batchCounts();
    notice('批量检查完成 · 有问题 '+c.有问题+' · 待处理 '+c.待处理+' · 达标 '+c.达标+' · 读取失败 '+c.读取失败);
  });
  $('exportBatch').onclick=()=>{
    if(!batch||locked)return;
    const report={工具:'MeshScope',时间:new Date().toISOString(),压缩包:batch.name,汇总:batchCounts(),
      模型:batch.entries.map(e=>({路径:e.path,状态:entryStatus(e),错误:e.error,报告:e.report}))};
    download(report,batch.name.replace(/\.zip$/i,'')+'-批量检查报告.html');
  };
}
