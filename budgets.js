const format = n => n.toLocaleString('zh-CN');

export const presets = new Map([
  ['background', {name:'远景小物', limit:2000}],
  ['prop',       {name:'常规道具', limit:10000}],
  ['detail',     {name:'近景道具', limit:30000}],
  ['hero',       {name:'特写主体', limit:80000}]
]);

// Material primitives belong to their source mesh. Repeated nodes reuse its budget.
export function budgetGeometry(json) {
  const meshes=new Map(),targets=[];
  function visit(index,depth){
    const node=json.nodes[index],mesh=json.meshes?.[node.mesh];
    const target={id:String(index),name:node.name||mesh?.name||'节点 '+(index+1),depth,triangles:0,instances:0};
    targets.push(target);
    if(mesh){
      if(!meshes.has(node.mesh)){
        let triangles=0;
        for(const primitive of mesh.primitives){
          const count=json.accessors[primitive.indices??primitive.attributes.POSITION]?.count??0;
          switch(primitive.mode??4){
            case 4: triangles+=Math.floor(count/3);break;
            case 5: case 6: triangles+=Math.max(0,count-2);break;
          }
        }
        meshes.set(node.mesh,{id:node.mesh,name:mesh.name||'Mesh '+node.mesh,triangles});
      }
      const perMesh=meshes.get(node.mesh).triangles;
      const attributes=node.extensions?.EXT_mesh_gpu_instancing?.attributes;
      const count=attributes?json.accessors[Object.values(attributes)[0]]?.count??1:1;
      target.triangles=perMesh*count;target.instances=perMesh?count:0;
    }
    for(const child of node.children||[]){
      const part=visit(child,depth+1);
      target.triangles+=part.triangles;target.instances+=part.instances;
    }
    return target;
  }
  const whole={id:'all',name:'整个默认场景',triangles:0,instances:0};
  for(const root of json.scenes[json.scene??0].nodes||[]){
    const part=visit(root,0);whole.triangles+=part.triangles;whole.instances+=part.instances;
  }
  return {targets:[whole,...targets.filter(t=>t.triangles)]};
}

export function evaluateBudget(geometry, preset, manual, targetId){
  const limit=preset?.limit??manual;
  const target=geometry.targets.find(t=>t.id===targetId)??geometry.targets[0];
  const actual=target.triangles;
  const status=limit===null?'待设上限':actual>limit?'不达标':'达标';
  const name=preset?.name??'自定义';
  const scope=target.id==='all'?'整个模型':target.name;
  const rule=limit===null?'选择面数档位或输入上限。':name+' · 上限 '+format(limit)+' 三角面。';
  return {name,limit,scope,targetId:target.id,actual,status,rule};
}
