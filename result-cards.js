export function groupResults(assessment, filters, list, summary){
  const categories=[
    {label:'问题',statuses:['不达标'],tone:'problem'},
    {label:'待处理',statuses:['需复核','待设上限','检测不完整'],tone:'review'},
    {label:'已完成',statuses:['达标','不适用'],tone:'done'}
  ];
  const cards=[...list.children];
  filters.replaceChildren();
  summary.textContent='检测概览 · '+cards.length+' 项';
  cards.forEach((card,index)=>{
    const item=assessment.项目[index];
    card.dataset.status=item.结果;
    const head=card.querySelector('.resultHead');
    const disclosure=document.createElement('details');
    const toggle=document.createElement('summary');
    toggle.append(...head.childNodes);
    const info=document.createElement('div');
    info.className='resultBody';
    info.append(...card.querySelectorAll('.measured,.rule,small'));
    disclosure.append(toggle,info);
    head.replaceWith(disclosure);
    if(item.结果==='待设上限'){
      const edit=document.createElement('button');
      edit.textContent='设置预算';edit.className='locateIssue';
      edit.onclick=()=>{document.querySelector('.budgetCard').open=true;document.getElementById('preset').focus();};
      card.append(edit);
    }
  });
  for(const category of categories){
    const button=document.createElement('button');
    const count=cards.filter(card=>category.statuses.includes(card.dataset.status)).length;
    const value=document.createElement('b');
    value.textContent=count;
    button.className='statusCard '+category.tone;button.disabled=!count;
    button.append(category.label,value);
    button.onclick=()=>{
      for(const tab of filters.children)tab.setAttribute('aria-pressed',String(tab===button));
      for(const card of cards)card.hidden=!category.statuses.includes(card.dataset.status);
    };
    filters.append(button);
  }
  filters.querySelector('button:not(:disabled)')?.click();
}
