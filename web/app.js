const $=s=>document.querySelector(s), $$=s=>Array.from(document.querySelectorAll(s)), cp=structuredClone
const paths={
add:'M12 5v14M5 12h14',minus:'M5 12h14',close:'M6 6l12 12M18 6L6 18',undo:'M9 4L3 10l6 6M3 10h11a6 6 0 0 1 6 6v3',redo:'M15 4l6 6-6 6m6-6H10a6 6 0 0 0-6 6v3',
menu:'M5 12h.1m6.8 0h.1m6.8 0h.1',fit:'M4 9V4h5m6 0h5v5m0 6v5h-5m-6 0H4v-5',
run:'M6 4l14 8-14 8z',save:'M4 4h13l3 3v13H4zM8 4v6h8V4M8 20v-6h8v6',
ai:'M10 4Q11 13 19 13Q11 14 10 22Q9 14 1 13Q9 12 10 4ZM19 2v6m-3-3h6',
tools:'M3 3h7v7H3zM14 3h7v7h-7zM3 14h7v7H3zM17.5 14v7M14 17.5h7',
templates:'M3 4h18v16H3zM10 4v16m0-9h11',
arrange:'M2 9h6v6H2zM16 3h6v6h-6zM16 15h6v6h-6zM8 12h4V6h4m-4 6v6h4',
history:'M3 11a9 9 0 1 1 2 7M3 5v6h6m3-5v6l4 2',play:'M5 9v6m6-11v16m6-13v10m5-7v4',
file:'M5 3h9l5 5v13H5zM14 3v6h5M9 13h6M9 17h6',
scale:'M4 17v-6m5 9V4m6 14V8m5 7V6',match:'M3 5h3c6 0 4 7 10 7h5M3 19h3c6 0 4-7 10-7m1-4 4 4-4 4',
chart:'M3 3v18h18M7 16l4-6 4 2 5-7M17 5h3v3',sort:'M6 4v16m-3-3 3 3 3-3M12 5h9m-9 6h6m-6 6h3',
rna:'M5 3c0 10 14 8 14 18M19 3C19 13 5 11 5 21M6 6h12M8 9h8m-8 6h8m-10 3h12',
mol:'M5 8l7-4 7 4v8l-7 4-7-4zM9 9l3-2m4 3v4m-4 3-3-2',
arrow:'M5 12h14m-6-6 6 6-6 6',help:'M21 12a9 9 0 1 1-18 0a9 9 0 1 1 18 0M9 9a3 3 0 1 1 4 3q-1 0-1 2m0 3h.1',
ok:'M4 12l5 5L20 6',download:'M12 3v12m-5-5 5 5 5-5M4 16v5h16v-5'}
const icon=n=>'<svg class="ico" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="'+(n==='menu'?3.5:1.8)+'" stroke-linecap="round" stroke-linejoin="round"><path d="'+paths[n]+'"/></svg>'
const esc=v=>String(v??'').replaceAll('&','&amp;').replaceAll('<','&lt;').replaceAll('>','&gt;').replaceAll('"','&quot;').replaceAll("'","&#39;")
const attrs={source:['file','#197a70','#def4ed'],scale:['scale','#416bc1','#e6efff'],merge:['match','#8557b7','#f2eaff'],correlate:['chart','#bf7422','#fff1db'],sort:['sort','#ad7025','#fff1db'],report:['file','#157968','#d9f4ec'],fasta:['rna','#3774b9','#e6efff'],design:['rna','#8f57af','#f1e9ff'],obabel:['mol','#a66034','#ffebdd']}
function tile(t){let [sym,c,b]=attrs[t]||attrs.scale;return '<span class="tile" style="--ink:'+c+';--pale:'+b+'">'+icon(sym)+'</span>'}
let token=location.hash?decodeURIComponent(location.hash.slice(1)):sessionStorage.helix||''
history.replaceState({},'',location.pathname)
let D,g,rev,dirty=false,tab='ai',sel='',link='',stack=[],future=[],z=1,dx=0,dy=0,drag=null,pending=null,runs=[],run=null,tipTimer,promptText='',working=false,requesting=false
const board=$('#board'),panel=$('#panel'),modal=$('#modal')
function toast(t){$('#notice').hidden=false;$('#notice').textContent=t;clearTimeout(tipTimer);tipTimer=setTimeout(()=>$('#notice').hidden=true,4400)}
window.onunhandledrejection=e=>{toast(e.reason.message);if(modal.open){let p=$('#modalerror');if(p)p.textContent=e.reason.message}}
async function api(name,b={}){
 let r=await fetch('/api/'+name,{method:'POST',headers:{'Content-Type':'application/json',Authorization:'Bearer '+token},body:JSON.stringify(b)})
 let data=await r.json();if(!r.ok)throw Error(data.error);return data
}
function dialog(title,content){modal.innerHTML='<div><div class="line"><h2>'+esc(title)+'</h2><button class="x">'+icon('close')+'</button></div>'+content+'<div class="bad" id="modalerror"></div></div>';$('.x').onclick=()=>modal.close();if(!modal.open)modal.showModal()}
const node=k=>g.nodes.find(n=>n.id===k), title=n=>n.title||D.datasets[n.dataset]?.title||D.tools[n.tool].title
const outs=n=>n.tool==='source'?{file:D.datasets[n.dataset].type}:D.tools[n.tool].outputs
const tag=s=>({ok:'完成',running:'运行中',failed:'失败',blocked:'阻断',unknown:'中断待查'})[s]||'待运行'
const templ=(a,b)=>'<div class="text"><b>'+esc(a)+'</b><small>'+esc(b)+'</small></div>'
const item=(id,a,b,t='file')=>'<button class="item wide" data-i="'+esc(id)+'">'+icon(t)+templ(a,b)+icon('arrow')+'</button>'
function download(name,blob){let a=document.createElement('a');a.href=URL.createObjectURL(blob);a.download=name;a.click();setTimeout(()=>URL.revokeObjectURL(a.href),2000)}
const json=(name,x)=>download(name+'.json',new Blob([JSON.stringify(x,null,2)],{type:'application/json'}))
function snap(){stack.push(cp(g));if(stack.length>50)stack.shift();future=[]}
function changed(){dirty=true;run=null;draw()}
function loadGraph(graph,edit=true){
 if(edit)snap();g=cp(graph);sel=link='';run=null;dirty=edit;$('#name').value=g.name
 if(g.nodes.some(n=>n.x==null||n.y==null))layout()
 fit();show('ai')
}
function layout(){
 let levels={},vis=new Set()
 function visit(n){
   if(Object.hasOwn(levels,n.id))return levels[n.id]
   if(vis.has(n.id))throw Error('存在环路')
   vis.add(n.id)
   let level=0
   for(let ref of Object.values(n.inputs||{})){let prev=node(ref.split('.')[0]);if(prev)level=Math.max(level,visit(prev)+1)}
   vis.delete(n.id);return levels[n.id]=level
 }
 g.nodes.forEach(visit)
 let max=Math.max(...Object.values(levels),0)
 for(let k=0;k<=max;k++){
  let group=g.nodes.filter(n=>levels[n.id]===k)
  group.forEach((n,j)=>{n.x=k*246;n.y=(j-(group.length-1)/2)*219})
 }
}
function fit(){
 const a=g.nodes,x=Math.min(...a.map(n=>n.x)),y=Math.min(...a.map(n=>n.y))
 let w=Math.max(...a.map(n=>n.x))+192-x,h=Math.max(...a.map(n=>n.y))+104-y
 if(!a.length){dx=80;dy=180;z=1}
 else {z=Math.max(.22,Math.min(1.18,(board.clientWidth-80)/w,(board.clientHeight-175)/h));dx=(board.clientWidth-z*w)/2-x*z;dy=(board.clientHeight-z*h)/2-y*z}
 draw()
}
function transform(){
 $('#world').style.transform='translate('+dx+'px,'+dy+'px) scale('+z+')'
 board.style.backgroundPosition=dx+'px '+dy+'px';$('#zoom').textContent=Math.round(z*100)+'%'
}
function zoom(f,x=board.clientWidth/2,y=board.clientHeight/2){let next=Math.min(2,Math.max(.2,z*f));dx=x-(x-dx)*next/z;dy=y-(y-dy)*next/z;z=next;transform()}
function point(n,k,input){
 let ports=Object.keys(input?D.tools[n.tool].inputs:outs(n))
 return [n.x+(input?0:192),n.y+52+(ports.indexOf(k)-(ports.length-1)/2)*24]
}
function path(a,b){
 let d=Math.max(26,Math.abs(b[0]-a[0])*.48)
 return 'M'+a+' C'+(a[0]+d)+','+a[1]+' '+(b[0]-d)+','+b[1]+' '+b
}
function wires(mouse){
 let html=''
 for(let n of g.nodes)for(let [k,ref] of Object.entries(n.inputs||{})){
  let [id,p]=ref.split('.'),s=node(id);if(!s)continue
  const d=path(point(s,p,false),point(n,k,true)),on=sel===n.id||sel===id
  html+='<path class="hit" data-edge="'+n.id+'.'+k+'" d="'+d+'"/><path fill="none" stroke="'+(on?'#038d7b':'#8ca9ab')+'" stroke-width="2.2" d="'+d+'"/>'
 }
 if(mouse&&link){let [id,k]=link.split('.');html+='<path fill="none" stroke-dasharray="6 5" stroke="#008879" stroke-width="2" d="'+path(point(node(id),k,false),mouse)+'"/>'}
 $('#wires').innerHTML=html
}
function draw(){
 transform();wires();if(document.activeElement!==$('#name'))$('#name').value=g.name
 $('#saved').textContent=dirty?'● 未保存':'已保存';$('#undo').disabled=!stack.length;$('#redo').disabled=!future.length
 let missing=0,edges=0
 $('#cards').innerHTML=g.nodes.map(n=>{
 const t=D.tools[n.tool],status=run?.nodes[n.id]?.status
 function ports(input){return Object.keys(input?t.inputs:outs(n)).map(k=>{
 let open=input&&!n.inputs?.[k];if(open)missing++;else if(input)edges++
 let key=n.id+'.'+k,tip=(input?'输入 ':'输出 ')+k+' · '+(input?t.inputs[k]:outs(n)[k])
 return '<button class="port '+(input?'in':'out')+(open?' open':'')+(link===key?' active':'')+'" title="'+esc(tip)+'" data-port="'+key+'" style="top:'+(point(n,k,input)[1]-n.y)+'px"></button>'}).join('')}
 return '<div data-node="'+n.id+'" class="node '+(n.id===sel?'selected ':'')+(status||'')+'" style="left:'+n.x+'px;top:'+n.y+'px"><div class="face">'+tile(n.tool)+templ(title(n),t.cat+' · '+(n.tool==='source'?D.datasets[n.dataset].type:n.tool))+'</div><div class="nodefoot"><span>'+esc(n.id.slice(0,14))+'</span><span class="'+(status==='failed'?'bad':'')+'">'+(status?tag(status):Object.values(outs(n)).join(' · ').slice(0,18))+'</span></div>'+ports(true)+ports(false)+'</div>'
 }).join('')
 $('#count').textContent=g.nodes.length+' 节点  /  '+edges+' 连接'+(missing?'  /  '+missing+' 待连接':'')
 $('#guide').textContent=link?'已选 '+link+'，点击目标输入端口 · Esc 取消':!g.nodes.length?'从左上角添加节点，或打开一个模板':''
}
function connect(n,k,ref){
 if(!ref){snap();delete (n.inputs||{})[k];changed();show('edit');return}
 let [id,p]=ref.split('.'),s=node(id),typ=D.tools[n.tool].inputs[k]
 if(typ!=='*'&&outs(s)[p]!==typ){toast('需要 '+typ+'，收到 '+outs(s)[p]);show('edit');return}
 const seen=new Set();function reaches(x){if(seen.has(x.id))return false;seen.add(x.id);return x.id===n.id||Object.values(x.inputs||{}).some(l=>reaches(node(l.split('.')[0])))}
 if(reaches(s)){toast('此连接会形成环路');show('edit');return}
 snap();(n.inputs??={})[k]=ref;link='';sel=n.id;changed();show('edit')
}
function where(e){let r=board.getBoundingClientRect();return [(e.clientX-r.x-dx)/z,(e.clientY-r.y-dy)/z]}
board.onwheel=e=>{e.preventDefault();let r=board.getBoundingClientRect();zoom(e.deltaY<0?1.1:1/1.1,e.clientX-r.x,e.clientY-r.y)}
board.onpointerdown=e=>{
 if(e.target.closest('.bar')||e.button!==0)return
 const el=e.target.closest('[data-node]'),p=e.target.closest('[data-port]'),edge=e.target.dataset.edge
 if(p){
  if(p.classList.contains('out')){link=p.dataset.port;drag={wire:true};draw()}
  else{let [id,k]=p.dataset.port.split('.');sel=id;if(link)connect(node(id),k,link);else{show('edit');draw()}}
  return
 }
 if(edge){let [id,k]=edge.split('.');sel=id;show('edit');draw();toast('在右侧更换或断开输入 '+k);return}
 let n=el&&node(el.dataset.node)
 if(!n){sel=link='';if(tab==='edit')show('ai')}
 else{sel=n.id;link='';show('edit')}
 drag={n,x:e.clientX,y:e.clientY,x0:n?n.x:dx,y0:n?n.y:dy};draw()
}
window.onpointermove=e=>{
 if(!drag)return
 if(drag.wire){wires(where(e));return}
 let {n,x,y,x0,y0}=drag,X=e.clientX-x,Y=e.clientY-y
 if(n){
  if(!drag.moved&&Math.abs(X)+Math.abs(Y)<3)return
  if(!drag.moved){snap();drag.moved=true}
  n.x=Math.round(x0+X/z);n.y=Math.round(y0+Y/z);dirty=true;draw()
 }else{dx=x0+X;dy=y0+Y;transform()}
}
window.onpointerup=e=>{
 if(drag?.wire){let dest=document.elementFromPoint(e.clientX,e.clientY)?.closest('.in');if(dest&&link){let [id,k]=dest.dataset.port.split('.');connect(node(id),k,link)}wires()}
 drag=null
}
window.onpointercancel=()=>drag=null
async function save(){
 const checkpoint=JSON.stringify(g);let r=await api('save',{graph:g,rev});rev=r.rev;dirty=checkpoint!==JSON.stringify(g);draw();if(dirty)throw Error('画板刚发生变化，请重新保存')
}
const tabs={ai:['ai','工作流助手'],tools:['tools','节点库'],edit:['arrange','节点设置'],runs:['play','运行记录'],history:['history','保存版本'],help:['help','操作说明']}
function show(key){
 tab=key;let aside=$('aside');aside.hidden=!key
 $('nav').innerHTML=Object.entries(tabs).filter(([k])=>k!=='edit').map(([k,[ic,n]])=>'<button class="'+(tab===k?'on ':'')+(pending&&k==='ai'?'dot':'')+'" data-tab="'+k+'" title="'+n+'">'+icon(ic)+'</button>').join('')
 $$('[data-tab]').forEach(b=>b.onclick=()=>{show(b.dataset.tab===tab?'':b.dataset.tab);fit()})
 if(!key)return
 $('#paneltop').innerHTML=icon(tabs[key][0])+tabs[key][1]+'<span class="space"></span><button title="收起">'+icon('close')+'</button>'
 $('#paneltop button').onclick=()=>{show('');fit()}
 panel.innerHTML=''
 if(key==='tools')library()
 if(key==='edit'){if(!node(sel))return show('ai');edit(node(sel))}
 if(key==='ai')assistant()
 if(key==='runs')listRuns()
 if(key==='history')versions()
 if(key==='help')panel.innerHTML='<h3>编辑画板</h3><p>从节点右端圆点拖到下游左端，或先后点击两个端口。选择节点后可在右侧精确绑定，橙色表示缺少输入。点击连线可定位输入。</p><p>拖动空白处平移，滚轮缩放。Ctrl+Z 撤销，Ctrl+S 保存，Delete 删除选中节点。</p><h3>计算与数据</h3><p>选择主机后先预检。内置示例为合成数据，服务器文件需在 config.json 登记。运行结果保存在计算端，历史记录可取回小文件。</p><h3>模型与隐私</h3><p>Harness 工具读取已保存流程。画板直连仅发送需求、流程和工具元信息，标题也会发送。请勿包含机密。</p>'
}
function library(){
 panel.innerHTML='<input id="filter" placeholder="搜索工具或数据…" aria-label="搜索节点"><div id="matches"></div>'
 const redraw=()=>{
 let a=Object.entries(D.tools).filter(([k])=>k!=='source').map(([k,v])=>[k,v.title,v.desc,k,v.cat])
 a.unshift(...Object.entries(D.datasets).map(([k,v])=>['@'+k,v.title,v.type,'source','数据']))
 a=a.filter(v=>v.join(' ').toLowerCase().includes($('#filter').value.toLowerCase()))
 $('#matches').innerHTML=[...new Set(a.map(x=>x[4]))].map(cat=>'<h4 style="margin:12px 0 6px">'+esc(cat)+'</h4>'+a.filter(x=>x[4]===cat).map(([k,n,d,t])=>'<button style="margin:3px 0" class="item wide" data-add="'+esc(k)+'">'+tile(t)+templ(n,d)+icon('add')+'</button>').join('')).join('')||'<p>没有匹配项，请先在 registry.json 中登记。</p>'
 $$('[data-add]').forEach(b=>b.onclick=()=>{
   let k=b.dataset.add,tool=k.startsWith('@')?'source':k,j=1;while(node(tool+j))j++
   let n={id:tool+j,tool,x:Math.round((board.clientWidth/2-dx)/z-96),y:Math.round((board.clientHeight/2-dy)/z-52)}
   if(tool==='source')n.dataset=k.slice(1)
   while(g.nodes.some(a=>Math.abs(n.x-a.x)<200&&Math.abs(n.y-a.y)<114))n.y+=128
   snap();g.nodes.push(n);sel=n.id;changed();show('edit');fit()
 })
 };$('#filter').oninput=redraw;redraw()
}
function edit(n){
 let t=D.tools[n.tool],params=t.params||{}
 panel.innerHTML='<div class="row">'+tile(n.tool)+templ(t.title,n.id)+'</div><p>'+esc(t.desc)+'</p><label>显示名称<input id="title" maxlength="64" value="'+esc(title(n))+'"></label>'+
 Object.entries(params).map(([k,s])=>'<label>'+esc(s.label)+(s.choices?'<select data-param="'+k+'">'+s.choices.map(v=>'<option '+(v===(n.params?.[k]??s.default)?'selected':'')+'>'+esc(v)+'</option>').join('')+'</select>':'<input type="number" step="'+(s.decimal?'any':'1')+'" data-param="'+k+'" min="'+s.min+'" max="'+s.max+'" value="'+(n.params?.[k]??s.default)+'">')+'</label>').join('')+
 Object.entries(t.inputs).map(([k,v])=>'<label>输入 '+k+' · '+v+'<select data-input="'+k+'"><option value="">未连接</option>'+g.nodes.filter(a=>a!==n).map(a=>Object.entries(outs(a)).filter(([p,typ])=>v==='*'||v===typ).map(([p])=>'<option '+(n.inputs?.[k]===a.id+'.'+p?'selected':'')+' value="'+a.id+'.'+p+'">'+esc(title(a))+' · '+a.id+'.'+p+'</option>').join('')).join('')+'</select></label>').join('')+
 '<h4>输出端口</h4>'+Object.entries(outs(n)).map(([k,v])=>'<div class="line"><code>'+n.id+'.'+k+'</code><span class="tag">'+esc(v)+'</span></div>').join('')+
 (n.tool==='source'?'<p>数据 ID · '+esc(n.dataset)+'<br>来源 · '+(D.profiles[$('#profile').value].has.includes(n.dataset)?'已登记文件':!D.datasets[n.dataset].example?'待登记':'合成示例')+'</p>':'')+
 '<div class="space"></div><button class="danger" id="delete">删除节点</button>'
 $('#title').onchange=e=>{snap();n.title=e.target.value.trim();changed()}
 $$('[data-param]').forEach(el=>el.onchange=()=>{if(!el.checkValidity()||el.value===''){edit(n);return}snap();(n.params??={})[el.dataset.param]=el.type==='number'?Number(el.value):el.value;changed()})
 $$('[data-input]').forEach(el=>el.onchange=()=>connect(n,el.dataset.input,el.value))
 $('#delete').onclick=remove
}
function remove(){
 if(!sel)return
 snap();g.nodes=g.nodes.filter(n=>n.id!==sel)
 for(let n of g.nodes)for(let [k,v] of Object.entries(n.inputs||{}))if(v.split('.')[0]===sel)delete n.inputs[k]
 sel=link='';changed();show('tools')
}
function diff(a,b){
 const clean=({x,y,...rest})=>rest
 let lines=a.name===b.name?[]:['名称 → '+b.name]
 for(const n of b.nodes){
   let before=a.nodes.find(v=>v.id===n.id)
   if(!before)lines.push('+ '+n.id+' · '+title(n))
   else if(JSON.stringify(clean(n))!==JSON.stringify(clean(before)))lines.push('~ '+n.id+' · '+title(n))
 }
 for(let n of a.nodes)if(!b.nodes.find(v=>v.id===n.id))lines.push('− '+n.id+' · '+title(n))
 return lines.join('\n')||'无计算逻辑变化'
}
function assistant(){
 if(pending){
  panel.innerHTML='<span class="fine">● 待人工审阅</span><h2>'+esc(pending.graph.name)+'</h2><p>'+esc(pending.reason)+'</p><pre>'+esc(diff(g,pending.graph))+'</pre><button id="inspect">核对前后定义</button><button class="primary" id="accept">应用提案并保存</button><button id="reject">放弃提案</button><small>应用后仍需单独预检和确认运行。</small>'
  $('#inspect').onclick=()=>dialog('修改对照','<h4>当前图</h4><pre>'+esc(JSON.stringify(g,null,2))+'</pre><h4>提案</h4><pre>'+esc(JSON.stringify(pending.graph,null,2))+'</pre>')
  $('#accept').onclick=async()=>{if(dirty)throw Error('本地有未保存的编辑，请先导出或刷新后重试');let r=await api('accept',{rev,id:pending.id});snap();pending=null;rev=r.rev;loadGraph(r.graph,false);toast('已应用，尚未运行')}
  $('#reject').onclick=async()=>{await api('dismiss',{id:pending.id});pending=null;show('ai')}
  return
 }
 const ideas=g.nodes.some(n=>n.tool==='scale')?['把两路标准化都改为秩转换','检查配对缺失，至少保留 5 个样本','增加一个报告文件审计节点']:['补充文件审计与质量检查','检查输入连接和可优化步骤','新建双组学配对分析流程']
 panel.innerHTML='<div class="hero">'+icon('ai')+'</div><h2>一起设计下一步</h2><p>描述分析目标，指定要调整的节点 ID。助手将生成可审阅的流程修改提案。</p><div class="hr"></div><h4>试试这些需求</h4>'+ideas.map((s,j)=>'<button data-preset="'+j+'" class="item">'+icon('arrow')+'<span class="text">'+s+'</span></button>').join('')+
 '<div class="space"></div><div class="ask"><textarea placeholder="想构建或优化什么流程？" id="prompt" rows="4"></textarea><div class="line"><span class="fine">'+(D.ai?'DeepSeek · 直连':D.plugin?'Harness · 复制到对话':'复制到外部模型')+'</span><button class="primary" id="send">'+(working?'等待中…':D.ai?'生成提案':'复制请求')+icon('arrow')+'</button></div></div><div class="line"><button class="quiet" id="paste">粘贴 JSON 提案</button><button class="quiet" id="info">连接说明</button></div>'
 $('#prompt').value=promptText;$('#prompt').oninput=e=>promptText=e.target.value
 $$('[data-preset]').forEach(b=>b.onclick=()=>{$('#prompt').value=promptText=ideas[b.dataset.preset];$('#prompt').focus()})
 $('#send').disabled=working
 $('#send').onclick=async()=>{
   if(!promptText.trim())return toast('请先输入需求')
   if(dirty)await save()
   if(!D.ai){
     const s=D.plugin?'请调用 helix_canvas 读取最新工作流和登记表。按以下需求生成完整图，使用返回的 rev 作为 revision，通过 helix_propose 提交 JSON 字符串提案，不要运行。需求：'+promptText:
     '仅输出 JSON，格式 {"reason":"改动说明","graph":{"name":"流程名","nodes":[{"id":"a","tool":"source","dataset":"rna"}]}}。仅按登记目录生成无环工作流，inputs 取值为上游 ID.输出端口名；source 指定 dataset；不写命令。'+promptText+'\n'+JSON.stringify({graph:g,tools:D.tools,datasets:D.datasets})
     try{await navigator.clipboard.writeText(s);toast('已复制，请粘贴到'+(D.plugin?' Harness 对话，提交后画板会自动提示':'模型对话，再粘贴 JSON 提案'))}
     catch{dialog('复制到模型对话','<textarea rows="9" readonly>'+esc(s)+'</textarea>')}
     return
   }
   working=true;assistant()
   try{let result=await api('ai',{prompt:promptText,rev});if(!result.staged)dialog('助手建议','<p>'+esc(result.reason)+'</p>');else promptText='';await poll()}
   finally{working=false;if(tab==='ai')assistant()}
 }
 $('#info').onclick=()=>dialog('两种模型连接','<p>在 Harness 中使用 helix_canvas 读取已保存的流程，再让模型调用 helix_propose。提案会回到本画板，默认不执行。</p><p>如需在这里直接生成，启动服务前在主机配置 HELIX_API_KEY 和可选 HELIX_MODEL。直连向 DeepSeek 发送提示词、流程名称与节点、数据标签和工具说明，不发送文件正文、执行日志和主机路径。模型可能计费。</p>')
 $('#paste').onclick=()=>{
   dialog('粘贴模型返回的提案','<textarea id="pasted" rows="10" placeholder="含 reason 和 graph 的 JSON"></textarea><button id="stage">检查并暂存</button>')
   $('#stage').onclick=async()=>{let proposal=JSON.parse($('#pasted').value);if(dirty)await save();let outcome=await api('paste',{proposal,rev});if(!outcome.staged){dialog('修改建议','<p>'+esc(outcome.reason)+'</p>');return}modal.close();await poll();show('ai')}
 }
}
async function versions(){
 const a=await api('history');if(tab!=='history')return
 panel.innerHTML='<p>保留最近 30 个旧版本。载入后可编辑，保存才会替换当前图。</p>'+a.map(({at,graph},j)=>item(j,graph.name,new Date(at).toLocaleString(),'history')).join('')
 $$('#panel [data-i]').forEach(b=>b.onclick=()=>loadGraph(a[b.dataset.i].graph))
}
function listRuns(){
 panel.innerHTML='<h4>最近 15 次运行</h4>'+(runs.map(r=>item(r.id,tag(r.status)+' · '+r.name,new Date(r.at).toLocaleString()+' · '+r.profile,'play')).join('')||'<p>尚未运行。点击右上角「预检并运行」检查本机或远程软件。</p>')
 $$('#panel [data-i]').forEach(b=>b.onclick=async()=>result(await api('result',{id:b.dataset.i})))
}
function result(r){
 dialog(r.graph.name+' · '+tag(r.status),'<small>'+esc(r.at)+' · '+esc(r.profile)+'</small><pre>'+esc(r.path||r.error||'连接执行端…')+'</pre>'+
   r.graph.nodes.map(n=>{
    let e=r.nodes[n.id];return '<div class="sheet"><div class="line"><b>'+esc(title(n))+'</b><span class="'+(e?.status==='failed'?'bad':'fine')+'">'+tag(e?.status)+' '+(e?.seconds!=null?e.seconds+'s':'')+'</span></div>'+
      (e?.error?'<pre class="bad">'+esc(e.error)+'</pre>':'')+(e?.files||[]).map(f=>'<div class="line"><small>'+esc(f.port)+' · '+f.bytes+' B</small>'+(n.tool!=='source'&&f.bytes<=5242880?'<button data-file="'+n.id+'.'+f.port+'">'+icon('download')+'取回</button>':'')+'</div>').join('')+'</div>'
   }).join('')+'<button id="manifest">导出执行记录 JSON</button><button id="snapshot">将本次流程载入画板</button>')
 $('#manifest').onclick=()=>json(r.id,r)
 $('#snapshot').onclick=()=>{loadGraph(r.graph);modal.close()}
 $$('[data-file]').forEach(b=>b.onclick=async()=>{let [node,port]=b.dataset.file.split('.'),p=await api('file',{id:r.id,node,port});download(node+'_'+p.name,new Blob([Uint8Array.from(atob(p.data),c=>c.charCodeAt(0))]))})
}
async function poll(){
 if(requesting)return;requesting=true
 try{
  const d=await api('poll')
  if(d.rev!==rev){$('#saved').textContent='另有新版本，请刷新'}
  if(d.proposal?.id!==pending?.id){pending=d.proposal;if(tab==='ai')show('ai');else if(pending){$('[data-tab=ai]').classList.add('dot');toast('收到新提案，请打开助手审阅')}}
  if(JSON.stringify(d.runs)!==JSON.stringify(runs)){
    runs=d.runs;if(tab==='runs')listRuns()
    if(!dirty&&runs[0]){
      let r=await api('result',{id:runs[0].id})
      if(r.rev===rev&&!dirty){run=r;draw();if(r.status!=='running'&&tab==='runs')toast('运行'+tag(r.status)+'，点击记录查看详情')}
    }
  }
 }finally{requesting=false}
}
async function check(){
 if(dirty)await save()
 const profile=$('#profile').value,base=rev
 dialog('正在预检','<p class="spin">检查端口、依赖、可执行文件和数据路径…</p>')
 const data=await api('check',{rev:base,profile})
 if(!modal.open)return
 dialog('确认计算计划','<p>'+esc(D.profiles[profile].label)+' · 并行上限 '+data.parallel+' · 可用 '+data.freeGB+' GB</p><pre>'+esc(data.root)+'\n'+esc(JSON.stringify(data.tools,null,2))+'</pre><h4>按依赖顺序检查参数与数据来源</h4><pre>'+esc(data.plan.map(s=>s.id+'   '+s.command.join(' ')+' '+(s.dataset||'')+'\n  '+JSON.stringify(s.params)+'  '+JSON.stringify(s.inputs)+' → '+Object.values(s.outputs).join(', ')).join('\n\n'))+'</pre><p>本次将创建独立结果目录。预检只核对可访问性和结构，未运行科学计算。请确认输入与计算资源。</p><button class="primary" id="confirmRun">确认运行 '+data.plan.length+' 个节点</button>')
 $('#confirmRun').onclick=async e=>{
  e.target.disabled=true
  try{await api('run',{profile,ticket:data.ticket,rev:base,confirm:true});modal.close();show('runs');await poll()}
  catch(err){e.target.disabled=false;throw err}
 }
}
function chooseTemplate(){
 dialog('从模板开始','<p>替换当前草稿，可撤销。前两项使用合成数据，无需下载数据库。</p>'+D.templates.map((t,i)=>item(i,t.name,['Python 3.10+ · sort · 8 节点','Python 3.10+ · 读取已有设计评分','需 Open Babel · 内置分子示例','需 Foldseek 及两份已登记 CIF','需绑定 helix-pocket 和 Gemmi · 合成坐标'][i],'templates')).join('')+item('new','空白画板','从输入文件开始','add'))
 $$('#modal [data-i]').forEach(b=>b.onclick=()=>{modal.close();loadGraph(D.templates[b.dataset.i]||{name:'新工作流',nodes:[]});if(!g.nodes.length)show('tools')})
}
function back(a,b){if(!a.length)return;b.push(cp(g));loadGraph(a.pop(),false);changed()}
async function start(){
 try{D=await api('init')}
 catch(e){
  dialog('连接私人画板','<p>请从服务终端打开含访问码的链接，或将 # 后的访问码输入下方。</p><input type="password" id="access"><button id="connect">连接</button>')
  $('#connect').onclick=()=>{token=$('#access').value;modal.close();start()};return
 }
 sessionStorage.helix=token;rev=D.rev
 $('#profile').innerHTML=Object.entries(D.profiles).map(([k,v])=>'<option value="'+esc(k)+'">'+esc(v.label)+'</option>').join('')
 $('#profile').onchange=()=>{if(tab==='edit')show('edit')}
 for(let [id,ico] of Object.entries({plus:'add',templates:'templates',arrange:'arrange',minus:'minus',more:'add',fit:'fit',save:'save',run:'run',undo:'undo',redo:'redo',menu:'menu'}))$('#'+id).insertAdjacentHTML('afterbegin',icon(ico))
 loadGraph(D.graph,false);if(innerWidth<900)show('');fit()
 $('#name').onchange=e=>{snap();g.name=e.target.value.trim()||'新工作流';changed()}
 $('#plus').onclick=()=>show('tools')
 $('#undo').onclick=()=>back(stack,future);$('#redo').onclick=()=>back(future,stack)
 $('#fit').onclick=fit;$('#minus').onclick=()=>zoom(.85);$('#more').onclick=()=>zoom(1.16)
 $('#arrange').onclick=()=>{snap();layout();changed();fit()}
 $('#save').onclick=async()=>{await save();toast('已保存到工作区')}
 $('#templates').onclick=chooseTemplate;$('#run').onclick=check
 $('#menu').onclick=()=>{
  dialog('工作流文件','<button id="import">导入 JSON 并检查</button><button id="export">导出当前 JSON</button><button id="versions">保存版本历史</button>')
  $('#import').onclick=()=>$('#upload').click()
  $('#export').onclick=()=>{json('helixflow',g);modal.close()}
  $('#versions').onclick=()=>{modal.close();show('history')}
 }
 $('#upload').onchange=async e=>{
   const f=e.target.files[0];if(!f)return;e.target.value=''
   const graph=JSON.parse(await f.text());await api('validate',{graph});modal.close();loadGraph(graph);toast('已载入，尚未保存')
 }
 window.addEventListener('keydown',e=>{
  if(modal.open||['INPUT','TEXTAREA','SELECT'].includes(e.target.tagName))return
  if(e.key==='Escape'){link='';draw()}
  if(e.key==='Delete')remove()
  if(e.ctrlKey||e.metaKey){if(e.key==='z'){e.preventDefault();$('#undo').click()}if(e.key==='s'){e.preventDefault();$('#save').click()}}
 })
 window.addEventListener('beforeunload',e=>{if(dirty){e.preventDefault();e.returnValue=''}})
 window.onresize=fit;await poll();setInterval(()=>poll().catch(()=>{$('#saved').textContent='连接中断'}),1700)
}
start()
