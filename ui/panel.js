let locale
const t=(zh,en)=>locale.getLocale().active.startsWith('zh')?zh:en
const HF='helixflow', ID='dsh-plugin-helixflow'
const icons={helix:'M4 3c0 11 16 7 16 18M20 3C20 14 4 10 4 21M6 6h12M6 18h12M9 9h6M9 15h6',add:'M5 12h14M12 5v14',remove:'M5 12h14',edit:'M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4',undo:'M9 5l-6 6 6 6M3 11h12q6 0 6 8',redo:'M15 5l6 6-6 6M21 11H9q-6 0-6 8',fit:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',layout:'M2 9h6v6H2zM16 3h6v6h-6zM16 15h6v6h-6zM8 12h4V6h4m-4 6v6h4',close:'M6 6l12 12M6 18L18 6',chat:'M4 4h16v13h-9l-6 4v-4H4zM8 9h8M8 13h5',menu:'M4 6h16M4 12h16M4 18h16'}
icons.zoomIn='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6M10 7v6'
icons.zoomOut='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6'
icons.remove='M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12h10'
function Mark({name='helix',size=17}){return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true},h('path',{d:icons[name]}))}
function button(text,onClick,disabled=false,className='',icon){return h('button',{type:'button',title:text,'aria-label':text,onClick,disabled,className},icon?h(Mark,{name:icon}):text)}
const titleOf=(n,D)=>n.title||D.datasets[n.dataset]?.title||D.tools[n.tool].title
const positioned=g=>g.nodes.some(n=>n.x==null||n.y==null)?arrange(g):g
function removeNode(g,id){
  return {...g,nodes:g.nodes.filter(n=>n.id!==id).map(n=>n.inputs?{...n,inputs:Object.fromEntries(Object.entries(n.inputs).filter(([,ref])=>!ref.startsWith(id+'.')))}:n)}
}
function choices(g,D,id,type){
  const excluded=new Set([id])
  for(let size=-1;size!==excluded.size;){
    size=excluded.size
    for(const n of g.nodes)if(Object.values(n.inputs||{}).some(r=>excluded.has(r.split('.')[0])))excluded.add(n.id)
  }
  return g.nodes.filter(n=>!excluded.has(n.id)).flatMap(n=>Object.entries(D.tools[n.tool].outputs).filter(([,v])=>type==='*'||type===(n.tool==='source'?D.datasets[n.dataset].type:v)).map(([p])=>n.id+'.'+p))
}
function Inspector({n,D,g,change}){
  const tool=D.tools[n.tool]
  return h('div',{className:'hf-fields'},h('small',null,n.id+' · '+tool.desc),
    h('label',null,t('显示名称','Title'),h('input',{value:n.title??'',maxLength:64,placeholder:titleOf({...n,title:''},D),onChange:e=>change({...n,title:e.target.value})})),
    ...Object.entries(tool.params||{}).map(([k,p])=>{
      const props={value:n.params?.[k]??p.default,onChange:e=>change({...n,params:{...n.params,[k]:p.choices?e.target.value:e.target.value===''?'':Number(e.target.value)}})}
      return h('label',{key:k},p.label,p.choices?h('select',props,p.choices.map(v=>h('option',{key:v},v))):h('input',{...props,type:'number',min:p.min,max:p.max,step:p.decimal?'any':1,required:true}))
    }),...Object.entries(tool.inputs).map(([port,type])=>h('label',{key:port},port+' · '+type,h('select',{value:n.inputs?.[port]||'',onChange:e=>{
      const inputs={...n.inputs};if(e.target.value)inputs[port]=e.target.value;else delete inputs[port];change({...n,inputs})
    }},h('option',{value:''},t('未连接','Disconnected')),choices(g,D,n.id,type).map(ref=>h('option',{key:ref},ref))))),
    h('small',null,t('输出 ','Outputs ')+Object.keys(tool.outputs).map(p=>n.id+'.'+p).join(' · ')))
}
function Board({api,inputActions,useTabInfo}){
  const {tab}=useTabInfo(), area=React.useRef(null), history=React.useRef([]), future=React.useRef([])
  const state=React.useState
  const [D,data]=state(null),[g,put]=state(null),[sel,select]=state(''),[view,setView]=state(null),[panel,show]=state(''),[pending,proposal]=state(null),[msg,notify]=state(''),[busy,lock]=state(false),[stale,conflict]=state(false),[q,query]=state(''),[request,ask]=state(''),[online,connected]=state(true),[run,latest]=state(null)
  const dirty=!!g&&g!==D.graph
  function load(d){const graph=positioned(d.graph);data({...d,graph});put(graph);conflict(false);setView(null);select('');show('');history.current=[];future.current=[]}
  async function act(fn){if(busy)return;lock(true);try{await fn()}catch(e){notify(e.message)}finally{lock(false)}}
  const reload=()=>act(async()=>load(await api('init')))
  React.useEffect(()=>{reload()},[])
  React.useEffect(()=>{if(!msg)return;const id=setTimeout(()=>notify(''),5000);return()=>clearTimeout(id)},[msg])
  React.useEffect(()=>{
    if(!D||!tab.visible||busy)return
    let alive=true, timer
    async function poll(){try{
      const r=await api('poll');if(!alive)return
      connected(true);conflict(r.rev!==D.rev);latest(r.runs?.[0]);proposal(r.proposal)
    }catch{if(alive)connected(false)}finally{if(alive)timer=setTimeout(poll,2000)}}
    poll();return()=>{alive=false;clearTimeout(timer)}
  },[D,tab.visible,busy])
  React.useEffect(()=>{if(!dirty)return;const warn=e=>{e.preventDefault();e.returnValue=true};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty])
  if(!g)return h('div',{style:{padding:20}},busy?h('progress'):h(React.Fragment,null,h('p',null,msg||t('未连接到 HelixFlow','Cannot reach HelixFlow')),button(t('重新连接','Retry'),reload)))
  const n=g.nodes.find(a=>a.id===sel), edges=g.nodes.reduce((s,a)=>s+Object.keys(a.inputs||{}).length,0)
  function change(graph,record=true){if(busy)return;if(record){history.current.push(g);if(history.current.length>50)history.current.shift();future.current=[]}put(graph)}
  function step(a,b){if(!a.current.length||busy)return;b.current.push(g);change(a.current.pop(),false);select('');show('')}
  const undo=()=>step(history,future),redo=()=>step(future,history)
  const edit=id=>{select(id);show('edit')}
  const choose=id=>{select(id);if(!id||panel==='add')show('')}
  const fit=()=>setView(fitView(g,area.current.clientWidth,area.current.clientHeight,true))
  function remove(){if(n){change(removeNode(g,sel));select('');show('');notify(t('已移除节点，可撤销','Removed. Undo to restore.'))}}
  async function save(){if(!dirty)return;const r=await api('save',{graph:g,rev:D.rev});data({...D,graph:g,rev:r.rev});notify(t('已保存到 HelixFlow','Saved to HelixFlow'))}
  function zoom(f){const {clientWidth:w,clientHeight:y}=area.current,v=view||fitView(g,w,y),z=Math.max(.1,Math.min(2.5,v.z*f));setView({z,x:w/2+(v.x-w/2)*z/v.z,y:y/2+(v.y-y/2)*z/v.z})}
  function add(tool,dataset){
    let i=1;while(g.nodes.some(a=>a.id===tool+i))i++
    const node={id:tool+i,tool,...(dataset?{dataset}:{})}
    const {clientWidth:w,clientHeight:y}=area.current,v=view||fitView(g,w,y)
    node.x=Math.round((w/2-v.x)/v.z-92);node.y=Math.round((y/2-v.y)/v.z-47)
    while(g.nodes.some(a=>Math.abs(node.x-a.x)<204&&Math.abs(node.y-a.y)<110))node.y+=134
    const inputs=Object.entries(D.tools[tool].inputs)
    if(n&&inputs.length===1){const [p,type]=inputs[0],refs=choices(g,D,node.id,type).filter(r=>r.startsWith(n.id+'.'));if(refs.length===1)node.inputs={[p]:refs[0]}}
    change({...g,nodes:[...g.nodes,node]})
    const z=Math.min(1.1,Math.max(.8,v.z))
    setView({z,x:(w>560?w-320:w)/2-(node.x+92)*z,y:y/2-(node.y+47)*z});edit(node.id)
  }
  function chat(){
    const span=inputActions.captureInsertion()
    act(async()=>{
      await save()
      const text=`[HelixFlow · ${g.name}${n?' · '+n.id:''}] `+t('请用 helix_canvas 读取已保存的画板，按下面要求用最新 rev 调用 helix_propose 提交完整修改提案供我审核，不运行。','Read helix_canvas and use its rev to stage a full helix_propose edit for review without running. ')+request
      if(!inputActions.insertText(text,span))throw Error(t('输入框已变化，请重试','Draft changed. Try again.'))
      ask('');show('');notify(t('已填入当前对话，请核对后发送','Review and send in chat'))
    })
  }
  const titles={edit:t('编辑节点','Edit node'),add:t('添加节点','Add node'),ai:t('对话修改','Edit with chat'),review:t('审核提案','Review proposal'),menu:t('工作流','Workflow'),reload:t('重新载入','Reload')}
  const picker=[...Object.entries(D.datasets).map(([k,x])=>['source',k,x]),...Object.entries(D.tools).filter(([k])=>k!=='source').map(([k,x])=>[k,null,x])].filter(([k,id,x])=>[k,id,x.title,x.cat,x.desc,x.type].join(' ').toLowerCase().includes(q.trim().toLowerCase()))
  const content=()=>{
    if(panel==='add')return h(React.Fragment,null,h('input',{autoFocus:true,placeholder:t('搜索工具或数据','Find tools or data'),value:q,onChange:e=>query(e.target.value)}),!picker.length&&h('p',null,t('没有匹配的节点','No matches')),picker.map(([k,id,x])=>h('button',{key:k+'/'+id,className:'hf-row',onClick:()=>add(k,id),disabled:g.nodes.length>=80},h(Glyph,{tool:k,type:x.type}),h('span',null,x.title,h('small',null,x.cat||x.type,' · ',id||k)),h(Mark,{name:'add'}))))
    if(panel==='edit'&&n)return h(Inspector,{n,D,g,change:a=>change({...g,nodes:g.nodes.map(x=>x.id===a.id?a:x)})})
    if(panel==='ai')return h(React.Fragment,null,h('small',null,g.name,n?' / '+n.id:''),h('textarea',{rows:4,autoFocus:true,value:request,onChange:e=>ask(e.target.value),placeholder:t('例如，给汇总报告添加文件审计','Example: Audit the report file')}),h('small',null,t('在对话中发送后，提案会回到这里。','Send in chat to receive a proposal here.')),button(dirty?t('保存并填入对话','Save and insert in chat'):t('填入对话','Insert in chat'),chat,stale||!!pending||!request.trim()||busy,'hf-primary'))
    if(panel==='review'&&pending){
      const next=pending.graph,old=D.graph,valid=pending.base===D.rev&&!stale
      const def=a=>{if(!a)return '—';const {x,y,...rest}=a;return JSON.stringify(rest,null,2)}
      return h(React.Fragment,null,h('p',null,pending.reason),h('b',null,next.name),...Array.from(new Set([...old.nodes,...next.nodes].map(a=>a.id))).map(id=>{
        const a=old.nodes.find(x=>x.id===id),b=next.nodes.find(x=>x.id===id)
        return def(a)===def(b)?null:h('details',{key:id},h('summary',null,(!a?'+ ':!b?'− ':'~ ')+id),h('pre',null,def(a)+'\n↓\n'+def(b)))
      }),(!valid||dirty)&&h('p',null,!valid?t('版本已变化，请放弃旧提案并重新生成','Outdated proposal. Dismiss and regenerate.'):t('有未保存的编辑，请撤销或保存后重新提案','Unsaved edits. Undo or save and regenerate.')),
      button(t('应用并保存','Apply and save'),()=>act(async()=>{const r=await api('accept',{id:pending.id,rev:D.rev});load({...D,...r});proposal(null);notify(t('已应用，未运行','Applied without running'))}),!valid||dirty,'hf-primary'),button(t('放弃提案','Dismiss'),()=>act(async()=>{await api('dismiss',{id:pending.id});proposal(null);show('')})))
    }
    if(panel==='reload')return h(React.Fragment,null,h('p',null,t('重新载入会放弃未保存的编辑。','Reloading discards unsaved edits.')),button(t('放弃并载入','Discard and reload'),reload))
    if(panel==='menu')return h(React.Fragment,null,h('label',null,t('工作流名称','Workflow name'),h('input',{value:g.name,maxLength:90,onChange:e=>change({...g,name:e.target.value})})),h('small',null,t('切换模板只更改草稿，可撤销','Templates replace the draft. Undo to restore.')),[...(D.templates||[]),{name:t('空白画板','Empty canvas'),nodes:[]}].map(a=>h('button',{key:a.name,onClick:()=>{change(positioned(a));show('');select('');setView(null)}},a.name)),button(t('导出草稿 JSON','Export draft JSON'),()=>{const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([JSON.stringify(g,null,2)],{type:'application/json'}));a.download='helixflow.json';a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)}))
  }
  const toggle=k=>{query('');show(panel===k?'':k)}
  function keys(e){if(e.key==='Escape')show('');if(e.target.closest('input,textarea,select'))return
    if(e.ctrlKey||e.metaKey){if(e.key==='s'){e.preventDefault();if(!stale)act(save)}if(e.key==='z'){e.preventDefault();e.shiftKey?redo():undo()}}
    if(e.key==='Delete'&&n)remove()}
  return h('div',{className:'hf-studio',tabIndex:0,onKeyDown:keys},h('style',null,css),
    h('div',{className:'hf-head'},button(titles.menu,()=>toggle('menu'),false,'','menu'),h('strong',{title:g.name},g.name),h('small',null,!online?t('离线','Offline'):dirty?t('未保存','Unsaved'):t('已保存','Saved')),pending?button(titles.review,()=>toggle('review'),false,'hf-primary'):button(titles.ai,()=>toggle('ai'),false,'hf-chat'),button(t('保存','Save'),()=>act(save),!dirty||busy||stale,'hf-primary')),
    h('div',{ref:area,className:'hf-area'},h(Graph,{graph:g,setGraph:change,D,sel,select:choose,edit,notify,view,setView,status:run?.rev===D.rev&&!dirty?run.steps:{}}),
      h('div',{className:'hf-meta'},h('small',null,`${g.nodes.length} ${t('节点','nodes')} · ${edges} ${t('连线','links')}`),stale&&button(t('有新版本 · 载入','New version · Reload'),()=>dirty?show('reload'):reload())),
      panel&&h('div',{className:'hf-drawer'},h('div',{className:'hf-head'},h('strong',null,titles[panel]),button(t('关闭','Close'),()=>show(''),false,'','close')),content()),
      msg&&h('div',{role:'status',className:'hf-message'},msg),
      h('div',{className:'hf-bar',role:'toolbar','aria-label':'HelixFlow'},
        button(t('缩小','Zoom out'),()=>zoom(.8),false,'','zoomOut'),button(t('适应窗口','Fit'),fit,false,'','fit'),button(t('放大','Zoom in'),()=>zoom(1.25),false,'','zoomIn'),h('i'),
        button(t('自动布局','Arrange'),()=>{change(arrange(g));setView(null)},false,'','layout'),button(t('撤销','Undo'),undo,!history.current.length,'','undo'),button(t('重做','Redo'),redo,!future.current.length,'','redo'),h('i'),
        button(titles.edit,()=>edit(sel),!n,'','edit'),button(t('删除选中节点','Delete node'),remove,!n,'hf-delete','remove'),button(titles.add,()=>toggle('add'),false,'hf-primary','add'))),busy&&h('progress',{style:{position:'absolute',bottom:0,width:'100%'}}))
}
return {inject:['slots','sidebarRightTabs','sidebarRight','locale','connection'],apply(ctx){
  locale=ctx.locale
  const api=makeApi(ctx),title=()=>t('HelixFlow 科研工作流画板','HelixFlow workflow canvas')
  function Entry(){const [error,set]=React.useState('');return h('button',{type:'button',title:error||title(),'aria-label':title(),style:{display:'grid',placeItems:'center',border:0,borderRadius:8,width:30,height:30,background:'color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)',color:'var(--dsw-alias-brand-primary)',cursor:'pointer'},onClick:()=>{try{ctx.sidebarRight.openTab(HF);set('')}catch{set(t('请先打开一个会话','Open a conversation first'))}}},error?'!':h(Mark,{size:21}))}
  ctx.effect(()=>ctx.sidebarRightTabs.register({id:ID,kind:HF,keepMounted:true,title:()=> 'HelixFlow',guide:[{id:'canvas',order:20,title,description:()=>t('编辑流程或审核对话提案','Edit workflows or review chat proposals'),icon:Mark}]}))
  for(const [name,opts,render] of [['sidebar.footer.action',{id:HF,label:title,order:4},Entry],['sidebar.right.pane.tab',{key:ID},props=>h(Board,{...props,api})]])ctx.effect(()=>ctx.slots.inject(name,()=>ctx.slots.register({name,...opts},render)))
}}
