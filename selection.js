import * as T from 'three';

// The overlay lives outside the imported asset so inspection never changes its geometry.
export function selectionOverlay(scene, camera, controls){
  const layer=new T.Group();
  scene.add(layer);
  const geometry=new T.BufferGeometry();
  const positions=new T.Float32BufferAttribute(new Float32Array(9),3);
  geometry.setAttribute('position',positions);
  const paint={color:0xffa324,depthTest:false,depthWrite:false,toneMapped:false};
  const face=new T.Mesh(geometry,new T.MeshBasicMaterial({...paint,transparent:true,opacity:.6,side:T.DoubleSide}));
  const outline=new T.LineLoop(geometry,new T.LineBasicMaterial(paint));
  const dots=new T.Points(geometry,new T.PointsMaterial({...paint,size:7,sizeAttenuation:false}));
  const box=new T.Box3(),bounds=new T.Box3Helper(box,0xffa324);
  bounds.material.depthTest=false;bounds.material.depthWrite=false;
  layer.add(face,outline,dots,bounds);layer.visible=false;
  layer.children.forEach((object,i)=>{object.renderOrder=10000+i;object.frustumCulled=false;});
  const point=new T.Vector3(),instance=new T.Matrix4();
  let selected=null,saved=null;
  function update(){
    if(!selected)return;
    const {mesh,vertices}=selected;
    mesh.updateWorldMatrix(true,false);
    if(!vertices){
      if(mesh.isInstancedMesh||mesh.isSkinnedMesh){mesh.computeBoundingBox();box.copy(mesh.boundingBox);}
      else{if(!mesh.geometry.boundingBox)mesh.geometry.computeBoundingBox();box.copy(mesh.geometry.boundingBox);}
      box.applyMatrix4(mesh.matrixWorld);return;
    }
    box.makeEmpty();
    if(mesh.isInstancedMesh)mesh.getMatrixAt(0,instance);
    vertices.forEach((idx,i)=>{
      mesh.getVertexPosition(idx,point);
      if(mesh.isInstancedMesh)point.applyMatrix4(instance);
      point.applyMatrix4(mesh.matrixWorld);
      positions.setXYZ(i,point.x,point.y,point.z);box.expandByPoint(point);
    });
    positions.needsUpdate=true;
  }
  function select(mesh,vertices){
    if(!saved)saved={position:camera.position.clone(),target:controls.target.clone(),near:camera.near};
    selected={mesh,vertices};layer.visible=true;bounds.visible=!vertices;
    face.visible=vertices?.length===3;outline.visible=dots.visible=Boolean(vertices);
    geometry.setDrawRange(0,vertices?.length||0);update();
    const direction=camera.position.clone().sub(controls.target).normalize();
    if(vertices?.length===3){
      const a=new T.Vector3().fromBufferAttribute(positions,0),b=new T.Vector3().fromBufferAttribute(positions,1),c=new T.Vector3().fromBufferAttribute(positions,2);
      const normal=b.sub(a).cross(c.sub(a)).normalize();
      if(normal.lengthSq()>.5){if(normal.dot(direction)<0)normal.negate();direction.copy(normal);}
    }
    const radius=Math.max(.003,box.getSize(point).length()/2);
    box.getCenter(controls.target);
    const distance=radius*4/Math.min(camera.aspect,1);
    camera.near=Math.min(saved.near,distance*.015);camera.updateProjectionMatrix();
    camera.position.copy(direction).multiplyScalar(distance).add(controls.target);controls.update();
  }
  function clear(){
    if(!saved)return;
    camera.position.copy(saved.position);controls.target.copy(saved.target);camera.near=saved.near;
    camera.updateProjectionMatrix();controls.update();
    selected=null;saved=null;layer.visible=false;
  }
  return {update,select,clear};
}

