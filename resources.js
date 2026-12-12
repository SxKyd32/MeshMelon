const $ = id => document.getElementById(id);
const slots = {map:'基础色',normalMap:'法线',roughnessMap:'粗糙度 · G',metalnessMap:'金属度 · B',aoMap:'环境遮蔽 · R',emissiveMap:'自发光',alphaMap:'透明度'};
function element(tag, text, cls){
  const node=document.createElement(tag);
  if(text!==undefined)node.textContent=text;
  if(cls)node.className=cls;
  return node;
}
function button(label, action, cls){
  const node=element('button',label,cls);
  node.onclick=action;
  return node;
}
function thumbnail(image,maxSize=96){
  if(!(image.width>0&&image.height>0))return element('small','图像尺寸无效');
  const canvas=element('canvas');
  const ratio=Math.min(maxSize/image.width,maxSize/image.height,1);
  canvas.width=Math.max(1,Math.round(image.width*ratio));
  canvas.height=Math.max(1,Math.round(image.height*ratio));
  canvas.getContext('2d').drawImage(image,0,0,canvas.width,canvas.height);
  return canvas;
}

// Render the visible crop only, including when inspecting large maps at native size.
function textureViewer(){
  const dialog=$('textureDialog'),pane=$('texturePane');
  const sheet=element('div',undefined,'textureSheet'),canvas=element('canvas');
  sheet.append(canvas);
  let image,frame=0;
  function paint(){
    frame=0;
    if(!dialog.open||!image)return;
    const w=pane.clientWidth,h=pane.clientHeight;
    const scale=$('zoom').value==='fit'?Math.min(w/image.width,h/image.height):Number($('zoom').value);
    const sw=Math.max(1,Math.round(image.width*scale)),sh=Math.max(1,Math.round(image.height*scale));
    sheet.style.width=sw+'px';sheet.style.height=sh+'px';
    const left=Math.min(Math.floor(pane.scrollLeft),Math.max(0,sw-w));
    const top=Math.min(Math.floor(pane.scrollTop),Math.max(0,sh-h));
    canvas.width=Math.min(w,sw);canvas.height=Math.min(h,sh);
    if(!canvas.width||!canvas.height)return;
    canvas.style.transform='translate('+left+'px,'+top+'px)';
    const ctx=canvas.getContext('2d',{willReadFrequently:true});
    ctx.imageSmoothingEnabled=scale<1;
    ctx.drawImage(image,-left,-top,sw,sh);
    const ch='RGBA'.indexOf($('channel').value);
    if($('channel').value!=='RGBA'){
      const pixels=ctx.getImageData(0,0,canvas.width,canvas.height),data=pixels.data;
      for(let i=0;i<data.length;i+=4){
        const value=data[i+ch];data[i]=data[i+1]=data[i+2]=value;data[i+3]=255;
      }
      ctx.putImageData(pixels,0,0);
    }
  }
  function schedule(){if(!frame)frame=requestAnimationFrame(paint);}
  new ResizeObserver(schedule).observe(pane);
  pane.onscroll=schedule;
  $('channel').onchange=paint;
  $('zoom').onchange=()=>{pane.scrollTo(0,0);paint();};
  $('closeTexture').onclick=()=>dialog.close();
  dialog.addEventListener('close',()=>{if(!dialog.open){image=null;canvas.width=canvas.height=1;}});
  return (entry,channel='RGBA')=>{
    if(!sheet.isConnected)pane.append(sheet);
    image=entry.image;$('textureTitle').textContent=entry.name;
    if(!(image.width>0&&image.height>0)){
      image=null;sheet.hidden=true;$('textureSize').textContent='图像尺寸无效';dialog.showModal();return;
    }
    sheet.hidden=false;
    $('textureSize').textContent=image.width+' × '+image.height;
    $('channel').value=channel;$('zoom').value='fit';dialog.showModal();pane.scrollTo(0,0);paint();
  };
}

export function createResources(getView, materialMode){
  const openImage=textureViewer(),list=$('resourceList');
  let asset,kind='parts',materialEntries,imageEntries,meshMaterials,partNames;
  let meshNodes,expanded,selected;
  const materialsName=m=>materialEntries.get(m).name;
  function collect(root){
    const set=new Set();
    root.traverse(o=>{if(o.isMesh)set.add(o)});
    return set;
  }
  function solo(set,label){
    const view=getView();
    if(!view)return;
    view.solo(set);view.fit();$('clearSolo').hidden=!set;
    $('clearSolo').textContent=set?'仅显示 · '+label+'　×':'';
  }
  $('clearSolo').onclick=()=>solo(null);
  function selectTab(value){
    document.querySelector('[data-panel="resources"]').click();
    kind=value;
    render();
  }
  document.querySelectorAll('[data-resource]').forEach(b=>b.onclick=()=>selectTab(b.dataset.resource));
  function showPart(node){
    selected=node;
    for(let parent=node.parent;parent && parent!==asset.scene;parent=parent.parent)expanded.add(parent);
    selectTab('parts');
    list.querySelector('[aria-current="true"]')?.scrollIntoView({block:'nearest'});
  }
  $('stage').addEventListener('selectpart',event=>{
    if(partNames?.has(event.detail))showPart(event.detail);
  });
  function showMaterial(material){
    selectTab('materials');
    const detail=document.getElementById('material-'+material.uuid);
    detail.open=true;detail.scrollIntoView({block:'nearest'});
  }
  function partRow(node,depth){
    const children=node.children.filter(n=>partNames.has(n));
    const row=element('div',undefined,'partRow');row.style.paddingLeft=(Math.min(depth,8)*12)+'px';
    if(children.length){
      const toggle=button(expanded.has(node)?'▾':'▸',()=>{if(expanded.has(node))expanded.delete(node);else expanded.add(node);render();},'disclose');
      toggle.setAttribute('aria-label','展开或收起 '+partNames.get(node));toggle.setAttribute('aria-expanded',expanded.has(node));row.append(toggle);
    }else row.append(element('span','·','leaf'));
    const part=button(partNames.get(node),()=>{selected=node;render();},'partSelect');
    part.setAttribute('aria-current',String(selected===node));
    const assoc=asset.parser.associations.get(node);
    const type=node.isInstancedMesh?'实例 ×'+node.count:assoc?.primitives!==undefined&&assoc?.nodes===undefined?'图元':node.isMesh?'网格':'节点';
    part.append(element('small',type));row.append(part);list.append(row);
    if(selected===node){
      const meshes=collect(node),related=new Set();
      for(const mesh of meshes)for(const m of meshMaterials.get(mesh)||[])related.add(m);
      const controls=element('div',undefined,'resourceLinks');
      if(getView())controls.append(button('单独查看',()=>solo(meshes,partNames.get(node)),'soloBtn'));
      for(const m of related)controls.append(button(materialsName(m)+' ›',()=>showMaterial(m)));
      list.append(controls);
    }
    if(expanded.has(node))children.forEach(n=>partRow(n,depth+1));
  }
  function imageTile(entry,label,maxSize=96){
    const tile=button('',()=>openImage(entry),'imageTile');
    const thumb=element('span',undefined,'thumb');thumb.append(thumbnail(entry.image,maxSize));
    tile.append(thumb,element('b',label),element('small',entry.image.width+' × '+entry.image.height));return tile;
  }
  function render(){
    if(!asset)return;
    list.classList.toggle('textureGallery',kind==='images' && imageEntries.size>0);
    for(const tab of document.querySelectorAll('.resourceTabs button'))tab.setAttribute('aria-pressed',String(tab.dataset.resource===kind));
    list.replaceChildren();
    if(kind==='parts'){
      const label=meshNodes.size===1?'单个网格节点':meshNodes.size+' 个网格节点';
      list.append(element('small',label,'resourceCount'));
      asset.scene.children.filter(n=>partNames.has(n)).forEach(n=>partRow(n,0));
    }else if(kind==='materials'){
      for(const [m,entry] of materialEntries){
        const detail=element('details'),head=element('summary'),dot=element('i',undefined,'swatch');
        dot.style.background='#'+(m.color?.getHexString()||'ffffff');
        head.append(dot,element('b',entry.name),element('small',entry.meshes.size+' 个网格'));
        detail.id='material-'+m.uuid;detail.append(head);
        const body=element('div',undefined,'materialBody'),fields=element('dl',undefined,'matFields');
        const facts=[['基础色','#'+(m.color?.getHexString()||'ffffff')],['金属度',m.metalness],['粗糙度',m.roughness],['不透明度',m.opacity],['双面',m.side===2?'是':'否']];
        for(const [name,value] of facts)if(value!==undefined)fields.append(element('dt',name),element('dd',typeof value==='number'?+value.toFixed(3):value));
        body.append(fields);
        const maps=element('div',undefined,'imageGrid');
        for(const [key,t] of entry.slots)maps.append(imageTile(imageEntries.get(t.image),(slots[key]||key)+' · UV'+t.channel));
        body.append(maps);
        const links=element('div',undefined,'resourceLinks');
        if(getView())links.append(button('在模型中查看',()=>{materialMode();solo(entry.meshes,entry.name);},'soloBtn'));
        for(const n of entry.meshes)links.append(button(partNames.get(n)+' ›',()=>showPart(n)));
        body.append(links);detail.append(body);list.append(detail);
      }
    }else{
      if(!imageEntries.size)list.append(element('small','当前模型未使用贴图。','resourceCount'));
      for(const entry of imageEntries.values()){
        const card=element('article',undefined,'imageCard');
        const uses=[...new Set([...entry.users.values()].flat())];
        const names=uses.map(use=>use.split(' · ')[0]);
        const title=names.join(' / ');
        const tile=imageTile(entry,title,384);
        tile.setAttribute('aria-label','打开'+title+'贴图 · '+entry.name);
        tile.title=entry.name;
        card.append(tile);
        const channels=element('div',undefined,'mapChannels');
        for(const use of uses){
          const [name,channel]=use.split(' · ');
          if(!channel)continue;
          const chip=button(channel+' '+name,()=>openImage(entry,channel));
          chip.dataset.channel=channel;
          chip.title='查看'+channel+'通道';
          channels.append(chip);
        }
        if(channels.childElementCount)card.append(channels);
        const info=element('details',undefined,'mapUsage');
        const links=element('div',undefined,'resourceLinks');
        for(const [m,uses] of entry.users)links.append(button(materialsName(m)+' · '+uses.join(' / ')+' ›',()=>showMaterial(m)));
        info.append(element('summary','引用材质 · '+entry.users.size),element('small',entry.name),links);
        card.append(info);list.append(card);
      }
    }
  }
  function bind(next){
    if($('textureDialog').open)$('textureDialog').close();
    asset=next;selected=null;expanded=new Set();kind='parts';$('clearSolo').hidden=true;
    materialEntries=new Map();imageEntries=new Map();meshMaterials=new Map();meshNodes=new Set();partNames=new Map();
    const json=asset.parser.json,associations=asset.parser.associations;
    asset.scene.traverse(mesh=>{
      if(!mesh.isMesh)return;
      for(let n=mesh;n && n!==asset.scene;n=n.parent){
        const a=associations.get(n)||{};
        const name=json.nodes?.[a.nodes]?.name||n.name||(a.nodes!==undefined?'节点 '+(a.nodes+1):'网格 '+(partNames.size+1));
        if(!partNames.has(n))partNames.set(n,name);
      }
      let owner=mesh;
      while(owner.parent!==asset.scene && associations.get(owner)?.nodes===undefined)owner=owner.parent;
      meshNodes.add(owner);
      const mats=[].concat(mesh.material);meshMaterials.set(mesh,mats);
      for(const material of mats){
        if(!materialEntries.has(material)){
          const name=material.name||'材质 '+(materialEntries.size+1);
          const slots=Object.entries(material).filter(([,v])=>v?.isTexture && v.image);
          materialEntries.set(material,{name,slots,meshes:new Set()});
        }
        const entry=materialEntries.get(material);entry.meshes.add(mesh);
        for(const [key,t] of entry.slots){
          if(!imageEntries.has(t.image))imageEntries.set(t.image,{image:t.image,name:t.name||'贴图 '+(imageEntries.size+1),users:new Map()});
          const users=imageEntries.get(t.image).users;
          if(!users.has(material))users.set(material,new Set());
          users.get(material).add(slots[key]||key);
        }
      }
    });
    for(const e of imageEntries.values())for(const [m,keys] of e.users)e.users.set(m,[...keys]);
    for(const n of asset.scene.children)expanded.add(n);
    render();
  }
  return {bind,openIssueImage(image,label){
    const entry=imageEntries.get(image);
    if(entry)openImage({...entry,name:entry.name+' · '+label});
  }};
}

