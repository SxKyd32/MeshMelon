import {UVMapping} from 'three';

export function readContainer(buffer) {
  const v = new DataView(buffer);
  if (v.byteLength < 20 || v.getUint32(0,true) !== 0x46546c67 || v.getUint32(4,true) !== 2)
    throw Error('请选择有效的 GLB 2.0 二进制模型。');
  if(v.getUint32(8,true)!==v.byteLength) throw Error('GLB 文件长度不匹配，文件可能不完整。');
  let json;
  for(let p=12;p<v.byteLength;) {
    if(p+8>v.byteLength) throw Error('GLB 数据块头不完整。');
    const size=v.getUint32(p,true), type=v.getUint32(p+4,true);
    if(size%4 || p+8+size>v.byteLength) throw Error('GLB 数据块尺寸无效。');
    if(p===12) {
      if(type!==0x4e4f534a) throw Error('缺少 JSON 描述块。');
      json=JSON.parse(new TextDecoder().decode(new Uint8Array(buffer,p+8,size)));
    }
    p+=8+size;
  }
  for(const item of [...(json.buffers||[]),...(json.images||[])]) {
    if(item.uri && !item.uri.startsWith('data:')) throw Error('模型依赖外部文件。请重新导出为包含贴图和缓冲区的 GLB。');
  }
  if(json.asset?.version!=='2.0') throw Error('仅支持 glTF 2.0。');
  return json;
}

// Statistics use the default scene. Geometry diagnostics run once per geometry.
export async function inspect(scene, issues) {
  const totals={triangles:0,vertices:0,meshInstances:0,geometries:0,degenerate:0,flatUV:0,
    missingUV:0,uvFaces:0,stretchedUV:0,boundaries:0,nonManifold:0,components:0,topologySkipped:0,images:[],materials:0,
    missingTextureUV:[],splitGeometries:0,examples:{}};
  const meshes=[],seen=new Set(),materials=new Set(),images=new Map();
  scene.traverse(o=>{if(o.isMesh) meshes.push(o)});
  let lastYield=performance.now();
  for(const [index,mesh] of meshes.entries()) {
    const g=mesh.geometry, pos=g.attributes.position, uv=g.attributes.uv, idx=g.index;
    if(!pos) throw Error('网格缺少位置属性。');
    const count=idx?.count??pos.count, n=Math.floor(count/3), copies=mesh.isInstancedMesh?mesh.count:1;
    totals.triangles+=n*copies; totals.vertices+=pos.count*copies; totals.meshInstances+=copies;
    const meshName=mesh.name||('网格 '+(index+1));
    const records=new Map();
    function record(key,kind,...values){
      if(!records.has(key)){
        const group={mesh,name:meshName,kind,values:[]};
        records.set(key,group);
        (issues[key]??=[]).push(group);
      }
      records.get(key).values.push(...values);
    }
    for(const m of [].concat(mesh.material)) {
      materials.add(m);
      for(const [slot,t] of Object.entries(m)) {
        if(!t?.isTexture || !t.image) continue;
        const channel=t.channel||0;
        if(t.mapping===UVMapping && !g.hasAttribute(channel?'uv'+channel:'uv')){
          totals.missingTextureUV.push(meshName+' / '+slot+' / UV'+channel);
          record('贴图坐标通道','image',{image:t.image,label:slot+' · UV'+channel});
        }
        const image=t.image;
        if(!images.has(image)&&!(image.width>0&&image.height>0))record('贴图尺寸','image',{image,label:t.name||slot});
        if(!images.has(image))images.set(image,{name:t.name||'内嵌图像',width:image.width,height:image.height,slots:new Set()});
        images.get(image).slots.add(slot);
      }
    }
    if(seen.has(g)) continue;
    seen.add(g); totals.geometries++;
    const tracked=['degenerate','flatUV','missingUV','stretchedUV','boundaries','nonManifold','topologySkipped'];
    const before=tracked.map(k=>totals[k]);
    if(!uv)totals.missingUV++;
    // Exact positional weld joins UV seams within this primitive. Cap memory per primitive.
    const topo=n<=250000, edges=new Map(), welded=topo?new Uint32Array(pos.count):null,representatives=[];
    if(topo){
      const ids=new Map();
      for(let i=0;i<pos.count;i++){
        const key=[pos.getX(i),pos.getY(i),pos.getZ(i)].join(',');
        if(!ids.has(key)){ids.set(key,ids.size);representatives.push(i);}
        welded[i]=ids.get(key);
      }
    }else{
      totals.topologySkipped++;
      for(const key of ['开放边界','非流形边','几何连通性'])record(key,'mesh','跳过拓扑统计');
    }
    const parents = new Map();
    function root(vertex){
      if(!parents.has(vertex))parents.set(vertex,vertex);
      while(parents.get(vertex)!==vertex){
        parents.set(vertex,parents.get(parents.get(vertex)));
        vertex=parents.get(vertex);
      }
      return vertex;
    }
    function edge(a,b){
      const rootA=root(a),rootB=root(b);
      if(rootA!==rootB)parents.set(rootB,rootA);
      const key=Math.min(a,b)+','+Math.max(a,b);
      edges.set(key,(edges.get(key)||0)+1);
    }
    for(let i=0;i+2<count;i+=3){
      const a=idx?idx.getX(i):i,b=idx?idx.getX(i+1):i+1,c=idx?idx.getX(i+2):i+2;
      if(Math.max(a,b,c)>=pos.count)throw Error('三角面索引超出顶点范围。');
      const dx=pos.getX(b)-pos.getX(a),dy=pos.getY(b)-pos.getY(a),dz=pos.getZ(b)-pos.getZ(a);
      const ex=pos.getX(c)-pos.getX(a),ey=pos.getY(c)-pos.getY(a),ez=pos.getZ(c)-pos.getZ(a);
      const area2=(dy*ez-dz*ey)**2+(dz*ex-dx*ez)**2+(dx*ey-dy*ex)**2;
      if(!Number.isFinite(area2))throw Error('模型包含无效的顶点坐标。');
      if(area2===0){totals.degenerate++;record('退化三角面','face',i/3);}
      else if(topo){edge(welded[a],welded[b]);edge(welded[b],welded[c]);edge(welded[c],welded[a]);}
      if(uv && area2>0){
        totals.uvFaces++;
        const u1=uv.getX(b)-uv.getX(a),v1=uv.getY(b)-uv.getY(a);
        const u2=uv.getX(c)-uv.getX(a),v2=uv.getY(c)-uv.getY(a);
        const area=u1*v2-u2*v1;
        if(!Number.isFinite(area)||area===0){totals.flatUV++;record('UV0 坐标有效性','face',i/3);}
        else {
          // For the UV-to-surface Jacobian, trace(J'J)/|det J| = k + 1/k.
          // k is the ratio of the principal stretches in normalized UV space.
          const e11=dx*dx+dy*dy+dz*dz,e22=ex*ex+ey*ey+ez*ez,e12=dx*ex+dy*ey+dz*ez;
          const trace=e11*(u2*u2+v2*v2)+e22*(u1*u1+v1*v1)-2*e12*(u1*u2+v1*v2);
          if(trace>2.5*Math.sqrt(area2)*Math.abs(area)){totals.stretchedUV++;record('UV0 拉伸','face',i/3);}
        }
      }
      if((i%24576===0) && performance.now()-lastYield>30){
        await new Promise(resolve=>setTimeout(resolve,0)); lastYield=performance.now();
      }
    }
    for(const [pair,uses] of edges){
      if(uses===2)continue;
      const [a,b]=pair.split(',').map(id=>representatives[id]);
      if(uses===1){totals.boundaries++;record('开放边界','edge',a,b);}
      else{totals.nonManifold++;record('非流形边','edge',a,b);}
    }
    let pieces=0;
    for(const [id,parent] of parents)if(id===parent)pieces++;
    totals.components+=pieces;
    if(pieces>1){totals.splitGeometries++;record('几何连通性','mesh',pieces+' 个连通块');}
    else if(topo&&!pieces)record('几何连通性','mesh','无有效面');
    for(const group of records.values())if(group.kind==='face'||group.kind==='edge')group.values=Uint32Array.from(group.values);
    tracked.forEach((field,i)=>{
      const count=totals[field]-before[i];
      if(count>0){
        const list=totals.examples[field]??=[];
        if(list.length<3)list.push(meshName+'（'+count+'）');
      }
    });
  }
  totals.materials=materials.size;
  totals.images=[...images.values()].map(x=>({...x,slots:[...x.slots]}));
  if(!totals.triangles)throw Error('默认场景没有可检查的三角网格。');
  return totals;
}
