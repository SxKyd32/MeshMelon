import {unzipSync} from 'three/addons/libs/fflate.module.js';

export async function readBatch(file){
  const bytes=new Uint8Array(await file.arrayBuffer());
  const entries=[];
  let ordinal=0;
  unzipSync(bytes,{filter:member=>{
    const index=ordinal++;
    if(/\.glb$/i.test(member.name) && !/(^|\/)(__MACOSX\/|\._)/.test(member.name)){
      entries.push({index,path:member.name,report:null,error:null});
    }
    return false;
  }});
  if(!entries.length)throw Error('压缩包中没有 GLB 文件。');
  return {name:file.name,entries,extract(entry){
    let position=0;
    const result=unzipSync(bytes,{filter:()=>position++===entry.index});
    return new File([result[entry.path]],entry.path.split(/[\\/]/).pop());
  }};
}
