import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
const embedded={name:'embedded',setup(b){
  b.onResolve({filter:/\?embedded$/},args=>({path:import.meta.resolve(args.path.replace('?embedded','')),namespace:'embedded'}));
  b.onLoad({filter:/.*/,namespace:'embedded'},async args=>({contents:await readFile(new URL(args.path)),loader:'dataurl'}));
}};
const bundle=await build({entryPoints:['app.js'],bundle:true,minify:true,format:'iife',write:false,legalComments:'inline',plugins:[embedded]});
const preview=process.argv.includes('--preview');
const template=await readFile(preview?'preview.html':'template.html','utf8');
let css=await readFile('style.css','utf8');
if(preview)css+='\n'+await readFile('preview.css','utf8');
const html=template.replace('/*STYLE*/',()=>css).replace('/*APP*/',()=>bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'));
await writeFile(preview?'GLB检查器-卡片版.html':'GLB检查器.html',html);
