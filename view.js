import * as T from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';
import { RoomEnvironment } from 'three/addons/environments/RoomEnvironment.js';
import {selectionOverlay} from './selection.js';
export function createView(stage) {
  const scene=new T.Scene(), cam=new T.PerspectiveCamera(36,1,.01,150);
  const renderer=new T.WebGLRenderer({antialias:true,alpha:true});
  renderer.setPixelRatio(Math.min(devicePixelRatio,2)); stage.prepend(renderer.domElement);
  renderer.toneMapping=T.ACESFilmicToneMapping;
  const environment=new RoomEnvironment(), pmrem=new T.PMREMGenerator(renderer);
  scene.environment=pmrem.fromScene(environment,.04).texture; scene.environmentIntensity=.65;
  pmrem.dispose(); environment.dispose();
  const group=new T.Group();scene.add(group);
  let soloObjects=null;
  const hiddenLayers=new Map();
  function solo(objects){
    for(const [mesh,mask] of hiddenLayers)mesh.layers.mask=mask;
    hiddenLayers.clear();soloObjects=objects;
    if(objects)group.traverse(mesh=>{
      if((mesh.isMesh||mesh.isLine||mesh.isPoints)&&!objects.has(mesh)){
        hiddenLayers.set(mesh,mesh.layers.mask);mesh.layers.disableAll();
      }
    });
    dirty=true;
  }
  const grid=new T.GridHelper(50,100,0x40515b,0x35414a);
  grid.material.transparent=true;grid.material.opacity=.38;scene.add(grid);
  const light=new T.DirectionalLight(0xffeee0,3.2);scene.add(light);
  scene.add(new T.HemisphereLight(0xffffff,0x909eac,1.35));
  const controls=new OrbitControls(cam,renderer.domElement);
  const highlight=selectionOverlay(scene,cam,controls);
  const raycaster=new T.Raycaster();
  renderer.domElement.addEventListener('dblclick',event=>{
    const rect=renderer.domElement.getBoundingClientRect();
    const pointer=new T.Vector2((event.clientX-rect.left)*2/rect.width-1,1-(event.clientY-rect.top)*2/rect.height);
    raycaster.setFromCamera(pointer,cam);
    const hit=raycaster.intersectObjects(group.children,true).find(({object})=>object.isMesh);
    if(hit)stage.dispatchEvent(new CustomEvent('selectpart',{detail:hit.object}));
  });
  const swatch=document.createElement('canvas');swatch.width=swatch.height=128;
  const ctx=swatch.getContext('2d');
  for(let y=0;y<8;y++)for(let x=0;x<8;x++){
    ctx.fillStyle=(x+y)%2?'#405868':'#d7e4d6';ctx.fillRect(x*16,y*16,16,16);
  }
  const checker=new T.CanvasTexture(swatch);checker.wrapS=checker.wrapT=T.RepeatWrapping;checker.colorSpace=T.SRGBColorSpace;
  const mats={clay:new T.MeshStandardMaterial({color:0xb5bfca}),wire:new T.MeshBasicMaterial({color:0x79dcbd,wireframe:true}),uv:new T.MeshBasicMaterial({map:checker})};
  const flatMaterials=new Map();
  mats.normals=new T.MeshNormalMaterial();
  function baseColor(material){
    if(!flatMaterials.has(material)){
      flatMaterials.set(material,new T.MeshBasicMaterial({
        color:material.color??0xffffff,map:material.map??null,vertexColors:material.vertexColors,
        side:material.side,transparent:material.transparent,opacity:material.opacity,
        alphaTest:material.alphaTest,alphaMap:material.alphaMap??null,toneMapped:false
      }));
    }
    return flatMaterials.get(material);
  }
  let originals=new Map(),mixer,action,playing=false,dirty=true,last=0;
  controls.addEventListener('change',()=>dirty=true);
  const modelBounds=new T.Box3();
  const back=new T.Vector3(3.3,2.15,5.6).normalize();
  const right=new T.Vector3().crossVectors(cam.up,back).normalize();
  const up=new T.Vector3().crossVectors(back,right);
  let autoFramed=false;
  controls.addEventListener('start',()=>autoFramed=false);
  function fit(){
    const box=modelBounds.clone();
    if(soloObjects?.size){
      box.makeEmpty();
      group.updateWorldMatrix(true,true);
      for(const mesh of soloObjects){
        const source=mesh.isInstancedMesh||mesh.isSkinnedMesh?mesh:mesh.geometry;
        if(!source.boundingBox)source.computeBoundingBox();
        if(source.boundingBox)box.union(source.boundingBox.clone().applyMatrix4(mesh.matrixWorld));
      }
    }
    if(box.isEmpty())return;
    cam.aspect=Math.max(1,stage.clientWidth)/Math.max(1,stage.clientHeight);
    const tanY=Math.tan(T.MathUtils.degToRad(cam.getEffectiveFOV()/2)),tanX=tanY*cam.aspect;
    box.getCenter(controls.target);
    const corner=new T.Vector3();
    let distance=.05;
    for(const x of [box.min.x,box.max.x])for(const y of [box.min.y,box.max.y])for(const z of [box.min.z,box.max.z]){
      corner.set(x,y,z).sub(controls.target);
      const clearance=Math.max(Math.abs(corner.dot(right))/tanX,Math.abs(corner.dot(up))/tanY);
      distance=Math.max(distance,corner.dot(back)+1.22*clearance+.015);
    }
    cam.position.copy(back).multiplyScalar(distance).add(controls.target);
    cam.near=Math.min(.01,distance*.01);cam.far=Math.max(150,distance+10);
    cam.updateProjectionMatrix();controls.update();autoFramed=true;dirty=true;
  }
  const resize=new ResizeObserver(()=>{
    const w=stage.clientWidth,h=stage.clientHeight;
    if(!w||!h)return;
    renderer.setSize(w,h);cam.aspect=w/h;cam.updateProjectionMatrix();
    if(autoFramed)fit();
    dirty=true;
  });resize.observe(stage);
  renderer.setAnimationLoop(now=>{
    if(playing && mixer){mixer.update(Math.min((now-last)/1000,.08));timeline();dirty=true;}
    last=now;
    if(dirty){scene.updateMatrixWorld();highlight.update();renderer.render(scene,cam);dirty=false;}
  });
  function mode(name){
    for(const [mesh,original] of originals){
      mesh.material=name==='baseColor'?(Array.isArray(original)?original.map(baseColor):baseColor(original)):(mats[name]||original);
    }
    dirty=true;
  }
  function timeline(){
    if(action)stage.dispatchEvent(new CustomEvent('cliptime',{detail:{time:action.time,duration:action.getClip().duration,playing}}));
  }
  function setLight(deg){const a=deg*Math.PI/180;light.position.set(5*Math.sin(a),4,5*Math.cos(a));dirty=true;}
  setLight(36);
  return {mode,fit,setLight,solo,
    selectIssue(mesh,vertices){if(playing){playing=false;timeline();}autoFramed=false;highlight.select(mesh,vertices);dirty=true;},
    clearIssue(){highlight.clear();dirty=true;},
    expose(ev){renderer.toneMappingExposure=2**ev;dirty=true;},
    gridVisible(value){grid.visible=value;dirty=true;},
    togglePlayback(){if(action){playing=!playing;timeline();}},
    seek(time){
      if(!action)return;
      playing=false;
      const duration=action.getClip().duration;
      action.time=Math.max(0,Math.min(time,Math.max(0,duration-1e-7)));
      mixer.update(0);dirty=true;timeline();
    },
    display(asset){
      highlight.clear();
      solo(null);
      mode('material');mixer?.stopAllAction();playing=false;mixer=null;action=null;
      for(const material of flatMaterials.values())material.dispose();
      flatMaterials.clear();
      originals.clear();group.clear();group.position.set(0,0,0);group.scale.setScalar(1);
      const obj=asset.scene;group.add(obj);
      group.updateWorldMatrix(true,true);
      const box=new T.Box3().setFromObject(obj,true),center=box.getCenter(new T.Vector3()),size=box.getSize(new T.Vector3());
      if(box.isEmpty())box.set(center,center);
      const extent=Math.max(size.x,size.y,size.z);
      const scale=extent>0?3/extent:1;
      group.scale.setScalar(scale);group.position.copy(center).multiplyScalar(-scale);
      group.updateWorldMatrix(true,true);
      modelBounds.copy(box).applyMatrix4(group.matrixWorld);
      grid.position.y=(box.min.y-center.y)*scale-.035;
      obj.traverse(o=>{if(o.isMesh)originals.set(o,o.material)});
      if(asset.animations.length)mixer=new T.AnimationMixer(obj);
      fit();
    },
    animate(clip){action?.stop();action=null;playing=Boolean(clip&&mixer);if(playing){action=mixer.clipAction(clip);action.reset().play();mixer.update(0);timeline();}dirty=true;}
  };
}
