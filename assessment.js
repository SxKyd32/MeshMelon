const number = value => value.toLocaleString('zh-CN');

export function assess(m, budget) {
  const items = [];
  function add(title, status, measured, rule, locations = []) {
    items.push({检查项:title, 结果:status, 实测:measured, 判定依据:rule, 涉及位置:locations});
  }
  const pass = '达标', fail = '不达标', review = '需复核', na = '不适用';
  const examples = m.examples;
  add('三角面预算',budget.status,budget.scope+' · '+number(budget.actual)+' 面。',budget.rule);
  add('退化三角面', m.degenerate ? fail : pass, number(m.degenerate)+' 个零面积三角面。',
    '局部空间内，零面积三角面应为 0。', examples.degenerate);
  add('贴图坐标通道', !m.images.length ? na : m.missingTextureUV.length ? fail : pass,
    number(m.missingTextureUV.length)+' 处材质贴图引用缺失的 UV 通道。',
    '每个贴图槽引用的 UV 通道都应存在于对应网格。', m.missingTextureUV.slice(0,3));
  add('UV0 坐标有效性', m.flatUV ? fail : !m.uvFaces ? na : pass,
    number(m.flatUV)+' 个面在 UV0 中折叠或含无效坐标，已检查 '+number(m.uvFaces)+' 个面。另有 '+number(m.missingUV)+' 份几何缺少 UV0。',
    '在带 UV0 的非退化面上，UV 三角形面积应有限且大于零（取绝对值）。', examples.flatUV);
  const stretchFaces = m.uvFaces - m.flatUV;
  add('UV0 拉伸', !stretchFaces ? na : m.stretchedUV ? review : pass,
    number(m.stretchedUV)+' / '+number(stretchFaces)+' 个有效面超过拉伸阈值。',
    '沿用归一化 UV 的 2∶1 拉伸比阈值。超出时用棋盘预览确认，长方形贴图需结合实际材质判断。', examples.stretchedUV);
  const coverage = '每份几何独立合并相同坐标顶点。已检查 '+number(m.geometries-m.topologySkipped)+' / '+number(m.geometries)+' 份几何。'
    +(m.topologySkipped ? '单份超过 25 万面的几何已跳过拓扑统计。' : '');
  function topologyStatus(needsReview) {
    if (m.topologySkipped) return '检测不完整';
    return needsReview ? review : pass;
  }
  add('开放边界', topologyStatus(m.boundaries), number(m.boundaries)+' 条开边（已检查范围）。',
    '开边为 0 时达标。薄片或分材质边界可合理开放。'+coverage, examples.boundaries);
  add('非流形边', topologyStatus(m.nonManifold), number(m.nonManifold)+' 条边连接超过两个面（已检查范围）。',
    '每条边最多连接两个面。重叠零件或特殊拓扑需复核。'+coverage, examples.nonManifold);
  add('几何连通性', topologyStatus(m.splitGeometries > 0 || !m.components),
    number(m.components)+' 个连通块，涉及 '+number(m.geometries)+' 份几何。',
    '单份几何有分离块时，检查是否为有意拆分的零件。'+coverage);
  add('贴图尺寸', !m.images.length ? na : m.images.every(i=>i.width>0 && i.height>0) ? pass : fail,
    m.images.length ? m.images.map(i=>i.name+' · '+i.width+' × '+i.height+' · '+i.slots.join(', ')).join('\n') : '当前场景材质使用 0 张贴图。',
    '检查材质关联图像的宽高是否可读且大于零。');
  const order = ['不达标','检测不完整','需复核','待设上限','达标','不适用'];
  items.sort((a,b)=>order.indexOf(a.结果)-order.indexOf(b.结果));
  return {检测时间:new Date().toISOString(),三角面硬上限:budget.limit,面数预算:budget,项目:items};
}
