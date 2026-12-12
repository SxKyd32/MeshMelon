import {build} from 'esbuild';
import {readFile,writeFile} from 'node:fs/promises';
const embedded={name:'embedded',setup(b){
  b.onResolve({filter:/\?embedded$/},args=>({path:import.meta.resolve(args.path.replace('?embedded','')),namespace:'embedded'}));
  b.onLoad({filter:/.*/,namespace:'embedded'},async args=>({contents:await readFile(new URL(args.path)),loader:'dataurl'}));
}};
const bundle=await build({entryPoints:['app.js'],bundle:true,minify:true,format:'iife',write:false,legalComments:'inline',plugins:[embedded]});
const icon=await readFile('src/meshmelon.svg');
const template=(await readFile('src/template.html','utf8')).replaceAll('__BRAND_ICON__','data:image/svg+xml;base64,'+icon.toString('base64'));
const css=(await Promise.all(['style.css','preview.css'].map(path=>readFile(path,'utf8')))).join('\n');
const html=template.replace('/*STYLE*/',()=>css).replace('/*APP*/',()=>bundle.outputFiles[0].text.replace(/<\/script/gi,'<\\/script'));
await writeFile('MeshMelon.html',html);
