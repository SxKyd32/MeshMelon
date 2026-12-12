const entities={'&':'&amp;','<':'&lt;','>':'&gt;','"':'&quot;',"'":'&#39;'};
const esc=value=>String(value??'').replace(/[&<>"']/g,c=>entities[c]);
const number=value=>Number(value).toLocaleString('zh-CN');
function badge(status){
  const tone=['有问题','不达标','读取失败','需返修'].includes(status)?'bad':
    ['达标','通过','优秀'].includes(status)?'ok':['待处理','需复核','检测不完整','待设上限'].includes(status)?'warn':'neutral';
  return '<span class="badge '+tone+'">'+esc(status)+'</span>';
}
function table(headers,rows){
  return '<div class="scroll"><table><thead><tr>'+headers.map(h=>'<th>'+esc(h)+'</th>').join('')+
    '</tr></thead><tbody>'+rows.map(cells=>'<tr>'+cells.map(c=>'<td>'+c+'</td>').join('')+'</tr>').join('')+'</tbody></table></div>';
}
function stats(pairs){
  return '<dl>'+pairs.map(([key,value])=>'<div><dt>'+esc(key)+'</dt><dd>'+esc(number(value))+'</dd></div>').join('')+'</dl>';
}
function modelDetails(report){
  const m=report.自动指标, checks=report.自动检测.项目, policy=report.面数预算;
  const summary=checks?Object.entries(checks.reduce((counts,item)=>{
    counts[item.结果]=(counts[item.结果]||0)+1;return counts;
  },{})).map(([name,n])=>esc(name)+' '+n).join('　·　'):'待检测';
  const measurements=checks?table(['检查项','结果','实测与位置','判定依据'],checks.map(i=>[
    esc(i.检查项),badge(i.结果),esc(i.实测)+(i.涉及位置.length?'<small>涉及位置　'+esc(i.涉及位置.join('、'))+'</small>':''),esc(i.判定依据)
  ])):'<p>导出时尚未执行自动检测。</p>';
  const reviews=table(['人工复核项','评分','备注'],report.人工复核.map(i=>[
    esc(i.检查项),badge(i.结果),esc(i.备注)||'—'
  ]));
  return stats([['三角面',m.triangles],['顶点',m.vertices],['材质',m.materials],['贴图',m.images.length]])+
    '<h3>面数预算</h3><p>'+esc(policy.scope)+'　·　实测 '+number(policy.actual)+' 面　·　'+
    (policy.limit===null?'未设上限':esc(policy.name)+'，上限 '+number(policy.limit)+' 面')+'　'+badge(policy.status)+'</p>'+
    '<h3>自动检测</h3><p class="summary">'+summary+'</p>'+measurements+'<h3>人工复核</h3>'+reviews+
    '<p class="fine">'+esc(report.统计范围)+'</p><small>SHA-256　'+esc(report.SHA256)+'</small>';
}
function batchDetails(report){
  const priority=['读取失败','有问题','待处理','待检测','达标'];
  const entries=[...report.模型].sort((a,b)=>priority.indexOf(a.状态)-priority.indexOf(b.状态));
  const total=report.汇总;
  const index=table(['包内模型','自动检测状态','三角面'],entries.map((e,i)=>[
    '<a href="#model-'+i+'">'+esc(e.路径)+'</a>',badge(e.状态),e.报告?number(e.报告.自动指标.triangles):'—'
  ]));
  return '<p>已检测 '+number(total.已检测)+' / '+number(total.模型数)+' 个模型</p>'+
    stats(priority.map(status=>[status,total[status]]))+'<h2 id="index">模型清单</h2>'+index+
    entries.map((e,i)=>'<section id="model-'+i+'"><a class="back" href="#index">返回清单 ↑</a><h2>'+esc(e.路径)+'</h2>'+badge(e.状态)+
      (e.错误?'<p>读取失败原因　'+esc(e.错误)+'</p>':e.报告?modelDetails(e.报告):'<p>导出时尚未检测此模型。</p>')+'</section>').join('');
}
const css=`
*{box-sizing:border-box}body{max-width:1080px;margin:auto;padding:36px 24px 60px;color:#25232c;background:#faf9fc;font:14px/1.65 "Segoe UI","Microsoft YaHei",sans-serif;overflow-wrap:anywhere}
header{border-bottom:2px solid #37313e;padding-bottom:16px}h1{font-size:28px;margin:4px 0}h2{font-size:21px;margin:24px 0 8px}h3{margin:20px 0 6px}
p{margin:8px 0}.summary,small,.fine{color:#595562}small{display:block;font-size:12px}.fine{font-size:12px;margin-top:18px}
dl{display:flex;flex-wrap:wrap;gap:8px;margin:16px 0}dl div{background:#eeecf4;border-radius:12px;padding:8px 16px}dt{font-size:12px}dd{margin:0;font-size:22px;font-weight:600}
.scroll{overflow-x:auto}table{border-collapse:collapse;width:100%;background:white;font-size:13px}th,td{padding:9px 10px;text-align:left;vertical-align:top;border-bottom:1px solid #e3e0e8}th{background:#eeecf3;white-space:nowrap}td{white-space:pre-line}
.badge{display:inline-block;white-space:nowrap;padding:1px 8px;font-size:12px;border-radius:12px;background:#ecebf0;color:#494652}.bad{background:#fae6e3;color:#892d23}.warn{background:#fff0d4;color:#785315}.ok{background:#e4f1df;color:#355a28}
section{margin-top:28px;padding:18px;border:1px solid #dedbe4;border-radius:15px;background:white}section h2{margin-top:0}a{color:#514075}.back{float:right;font-size:12px}
@media(max-width:600px){body{padding:16px 10px}section{padding:10px}th,td{padding:6px}}
@media print{@page{margin:16mm}body{background:white;max-width:none;padding:0}.scroll{overflow:visible}.back{display:none}section{border:0;padding:0;break-before:page}tr,dl{break-inside:avoid}h2,h3{break-after:avoid}a{color:inherit}}
`;
export function renderReport(report){
  const batch=Array.isArray(report.模型);
  const title=batch?'批量检查报告':'模型检查报告';
  const file=esc(batch?report.压缩包:report.文件);
  const time=new Date(report.时间).toLocaleString('zh-CN',{hour12:false});
  return '<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width, initial-scale=1">'+
    '<meta http-equiv="Content-Security-Policy" content="default-src \'none\'; style-src \'unsafe-inline\'"><title>'+file+' · '+title+
    '</title><style>'+css+'</style></head><body><header><small>MeshScope · '+title+'</small><h1>'+file+'</h1><small>导出于 '+esc(time)+
    '</small></header><main>'+(batch?batchDetails(report):modelDetails(report))+'</main></body></html>';
}

