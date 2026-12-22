let locale
const t=(zh,en)=>locale.getLocale().active.startsWith('zh')?zh:en
const HF='helixflow', ID='dsh-plugin-helixflow'
const icons={helix:'M4 3c0 11 16 7 16 18M20 3C20 14 4 10 4 21M6 6h12M6 18h12M9 9h6M9 15h6',add:'M5 12h14M12 5v14',remove:'M5 12h14',edit:'M4 20l5-1L21 7l-4-4L5 15zM14 6l4 4',undo:'M9 5l-6 6 6 6M3 11h12q6 0 6 8',redo:'M15 5l6 6-6 6M21 11H9q-6 0-6 8',fit:'M3 9V3h6m6 0h6v6m0 6v6h-6m-6 0H3v-6',layout:'M2 9h6v6H2zM16 3h6v6h-6zM16 15h6v6h-6zM8 12h4V6h4m-4 6v6h4',move:'M12 2v20M2 12h20M9 5l3-3 3 3M9 19l3 3 3-3M5 9l-3 3 3 3M19 9l3 3-3 3',close:'M6 6l12 12M6 18L18 6',chat:'M4 4h16v13h-9l-6 4v-4H4zM8 9h8M8 13h5',menu:'M4 6h16M4 12h16M4 18h16'}
icons.zoomIn='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6M10 7v6'
icons.zoomOut='M17 10a7 7 0 1 1-14 0 7 7 0 1 1 14 0M15 15l6 6M7 10h6'
icons.remove='M22 12a10 10 0 1 1-20 0 10 10 0 1 1 20 0M7 12h10'
icons.play='M7 4l13 8-13 8z'
icons.pause='M7 5h4v14H7zm6 0h4v14h-4z'
icons.stop='M6 6h13v13H6z'
icons.download='M12 3v12m-5-5 5 5 5-5M4 20h16'
icons.history='M3 12a9 9 0 1 0 3-7L3 8m0-5v5h5M12 7v5l3 2'
icons.save='M5 3h12l2 2v16H5zM8 3v5h8V3M8 21v-8h8v8'
icons.activity='M3 12h4l2-7 4 14 2-7h6'
icons.terminal='M4 5h16v14H4zM8 9l3 3-3 3M13 15h4'
icons.folder='M3 6h7l2 2h9v11H3z'
icons.chevron='M6 9l6 6 6-6'
icons.network='M12 3a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM5 17a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM19 17a2 2 0 1 1 0 4 2 2 0 0 1 0-4ZM12 7v4M6.5 17l4.3-5M17.5 17l-4.3-5'
function Mark({name='helix',size=17}){return h('svg',{width:size,height:size,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,strokeLinejoin:'round',strokeLinecap:'round','aria-hidden':true},h('path',{d:icons[name]}))}
function button(text,onClick,disabled=false,className='',icon){return h('button',{type:'button',title:text,'aria-label':text,onClick,disabled,className},icon?h(React.Fragment,null,h(Mark,{name:icon}),className.split(' ').includes('hf-icon')?null:h('span',null,text)):text)}
const titleOf=(n,D)=>n.title||D.datasets[n.dataset]?.title||D.tools[n.tool].title
const positioned=g=>g.nodes.some(n=>n.x==null||n.y==null)?arrange(g):g
const runLabel=s=>({ok:t('完成','Done'),failed:t('失败','Failed'),cancelled:t('已取消','Cancelled'),running:t('运行中','Running'),unknown:t('状态未知','Unknown')})[s]||s
function downloadBlob(name,data,type='application/json'){
  const a=document.createElement('a');a.href=URL.createObjectURL(new Blob([data],{type}));a.download=name
  a.click();setTimeout(()=>URL.revokeObjectURL(a.href),1500)
}
function removeNode(g,id){
  return {...g,nodes:g.nodes.filter(n=>n.id!==id).map(n=>n.inputs?{...n,inputs:Object.fromEntries(Object.entries(n.inputs).filter(([,ref])=>!ref.startsWith(id+'.')))}:n)}
}
function runProgress(run){
  const states=run?.nodes||run?.steps||{},ids=run?.graph?.nodes?.map(n=>n.id)||Object.keys(states)
  let done=0,failed=0,running=0
  for(const id of ids){
    const s=typeof states[id]==='string'?states[id]:states[id]?.status||'pending'
    if(s==='ok'||s==='failed'||s==='cancelled'||s==='blocked'){done++;if(s!=='ok')failed++}
    else if(s==='running')running++
  }
  const total=run?.graph?.nodes?.length||run?.total||ids.length
  return {total,done,failed,running,percent:total?Math.min(100,Math.round(done/total*100)):0}
}
function runLogs(run){
  const out=[]
  if(run?.error)out.push({id:'运行',status:run.status||'failed',text:String(run.error)})
  for(const [id,v] of Object.entries(run?.nodes||{})){
    if(v?.error)out.push({id,status:v.status||'failed',text:String(v.error)})
    else if(v?.log)out.push({id,status:v.status||'ok',text:String(v.log)})
  }
  return out
}
function runFiles(run){
  return Object.entries(run?.nodes||{}).flatMap(([node,v])=>(v?.files||[]).map(f=>({node,...f,name:String(f.path||'').split(/[\\/]/).pop()||f.port})))
}
function formatBytes(bytes){
  const n=Number(bytes)||0
  if(n<1024)return n+' B'
  if(n<1048576)return (n/1024).toFixed(n<10240?1:0)+' KB'
  return (n/1048576).toFixed(n<10485760?1:0)+' MB'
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
      const value=n.params?.[k]??p.default
      const set=v=>change({...n,params:{...n.params,[k]:v}})
      if(p.checkbox)return h('label',{key:k},p.label,h('input',{type:'checkbox',checked:value===true,onChange:e=>set(e.target.checked)}))
      const props={value,onChange:e=>set(p.choices||p.kind?e.target.value:e.target.value===''?'':Number(e.target.value))}
      return h('label',{key:k},p.label,p.choices?h('select',props,p.choices.map(v=>h('option',{key:v},v))):p.kind?h('input',{...props,type:'text',maxLength:p.maxLength||120,required:true,spellCheck:false}):h('input',{...props,type:'number',min:p.min,max:p.max,step:p.decimal?'any':1,required:true}))
    }),...Object.entries(tool.inputs).map(([port,type])=>h('label',{key:port},port+' · '+type,h('select',{value:n.inputs?.[port]||'',onChange:e=>{
      const inputs={...n.inputs};if(e.target.value)inputs[port]=e.target.value;else delete inputs[port];change({...n,inputs})
    }},h('option',{value:''},t('未连接','Disconnected')),choices(g,D,n.id,type).map(ref=>h('option',{key:ref},ref))))),
    h('small',null,t('输出 ','Outputs ')+Object.keys(tool.outputs).map(p=>n.id+'.'+p).join(' · ')))
}
function Board({api,inputActions,useTabInfo}){
  const {tab}=useTabInfo(), area=React.useRef(null), history=React.useRef([]), future=React.useRef([])
  const state=React.useState
  const [D,data]=state(null),[g,put]=state(null),[sel,select]=state(''),[view,setView]=state(null),[panel,show]=state(''),[pending,proposal]=state(null),[msg,notify]=state(''),[busy,lock]=state(false),[stale,conflict]=state(false),[q,query]=state(''),[request,ask]=state(''),[online,connected]=state(true)
  const [rightTab,setRightTab]=state('assistant'),[libMode,setLibMode]=state('nodes'),[libCat,setLibCat]=state('all'),[dockTab,setDockTab]=state('run'),[dockOpen,setDockOpen]=state(true),[orientation,setOrientation]=state('vertical'),[autoLayout,setAutoLayout]=state(true)
  const [panTool,setPanTool]=state(false)
  const [runs,setRuns]=state([]),[runId,setRunId]=state(''),[result,setResult]=state(null),[profileId,setProfileId]=state(''),[preflight,setPreflight]=state(null),[confirmed,setConfirmed]=state(false),[resumeId,setResumeId]=state('')
  const [tplName,setTplName]=state(''),[tplVersion,setTplVersion]=state('1.0.0'),[tplDesc,setTplDesc]=state(''),[trash,setTrash]=state('')
  const dirty=!!g&&g!==D.graph
  function load(d){const graph=positioned(d.graph);data({...d,graph});put(graph);conflict(false);setView(null);select('');show('');history.current=[];future.current=[];setPreflight(null);setConfirmed(false);setResumeId('');setResult(null);setRightTab('assistant');setOrientation('vertical');setAutoLayout(true);setDockOpen(true);setPanTool(false)}
  async function act(fn){if(busy)return;lock(true);try{await fn()}catch(e){notify(e.message)}finally{lock(false)}}
  const reload=()=>act(async()=>load(await api('init')))
  React.useEffect(()=>{reload()},[])
  React.useEffect(()=>{if(!msg)return;const id=setTimeout(()=>notify(''),5000);return()=>clearTimeout(id)},[msg])
  React.useEffect(()=>{
    if(!D||!tab.visible||busy)return
    let alive=true, timer
    async function poll(){try{
      const r=await api('poll');if(!alive)return
      connected(true);conflict(r.rev!==D.rev);const list=r.runs||[];setRuns(list);proposal(r.proposal)
      const current=runId||list[0]?.id
      if(!runId&&current)setRunId(current)
      if(current){const full=await api('result',{id:current});if(alive)setResult(full)}
    }catch{if(alive)connected(false)}finally{if(alive)timer=setTimeout(poll,2000)}}
    poll();return()=>{alive=false;clearTimeout(timer)}
  },[D,tab.visible,busy,runId])
  React.useEffect(()=>{setPreflight(null);setConfirmed(false)},[D?.rev])
  React.useEffect(()=>{if(!dirty)return;const warn=e=>{e.preventDefault();e.returnValue=true};window.addEventListener('beforeunload',warn);return()=>window.removeEventListener('beforeunload',warn)},[dirty])
  if(!g)return h('div',{style:{padding:20}},busy?h('progress'):h(React.Fragment,null,h('p',null,msg||t('未连接到 HelixFlow','Cannot reach HelixFlow')),button(t('重新连接','Retry'),reload)))
  const n=g.nodes.find(a=>a.id===sel),shown=autoLayout?arrange(g,orientation):g, edges=g.nodes.reduce((s,a)=>s+Object.keys(a.inputs||{}).length,0)
  function change(graph,record=true){if(busy)return;if(record){history.current.push(g);if(history.current.length>50)history.current.shift();future.current=[]}put(graph)}
  function step(a,b){if(!a.current.length||busy)return;b.current.push(g);change(a.current.pop(),false);select('');show('');setRightTab('assistant')}
  const undo=()=>step(history,future),redo=()=>step(future,history)
  const edit=id=>{select(id);show('');setRightTab('properties')}
  const choose=id=>{select(id);if(id)setRightTab('properties')}
  const fit=()=>setView(fitView(shown,area.current.clientWidth,area.current.clientHeight,true))
  function remove(){if(n){change(removeNode(g,sel));select('');show('');setRightTab('assistant');notify(t('已移除节点，可撤销','Removed. Undo to restore.'))}}
  async function save(){if(!dirty)return true;try{const r=await api('save',{graph:g,rev:D.rev});data({...D,graph:g,rev:r.rev});notify(t('已保存到 HelixFlow','Saved to HelixFlow'));return true}catch(e){notify(e.message);return false}}
  function zoom(f){const {clientWidth:w,clientHeight:y}=area.current,v=view||fitView(shown,w,y),z=Math.max(.1,Math.min(2.5,v.z*f));setView({z,x:w/2+(v.x-w/2)*z/v.z,y:y/2+(v.y-y/2)*z/v.z})}
  const runProfile=profileId||Object.keys(D.profiles)[0]||''
  function checkEnv(profile=runProfile,resume=''){
    setDockOpen(true);setDockTab('run')
    setPreflight(null);setConfirmed(false);setResumeId(resume)
    return act(async()=>{
      try{setPreflight({...await api('check',{rev:D.rev,profile}),profile,resumeFrom:resume})}
      catch(e){notify(e.message)}
    })
  }
  function startRun(){
    setDockOpen(true);setDockTab('run')
    if(!preflight||!confirmed||dirty||stale)return
    return act(async()=>{
      try{
        const body={rev:D.rev,profile:preflight.profile,ticket:preflight.ticket,confirm:true}
        if(preflight.resumeFrom)body.resumeFrom=preflight.resumeFrom
        const started=await api('run',body)
        setRunId(started.id);setResult(null);setPreflight(null);setConfirmed(false);setResumeId('');notify(t('已提交到 '+preflight.profile+'，正在运行','Submitted to '+preflight.profile))
      }catch(e){setPreflight(null);setConfirmed(false);notify(e.message)}
    })
  }
  function inspectRun(id){return act(async()=>{setRunId(id);setResult(null);setResult(await api('result',{id}))})}
  function controlRun(action,paused){
    if(!result)return
    return act(async()=>{
      try{
        await api(action,{id:result.id,...(action==='pause'?{paused}: {})})
        setResult(action==='cancel'?{...result,cancelRequested:true}:await api('result',{id:result.id}))
      }catch(e){notify(e.message)}
    })
  }
  function getArtifact(node,port){
    if(!result)return
    return act(async()=>{
      try{
        const f=await api('file',{id:result.id,node,port}),raw=atob(f.data),bytes=Uint8Array.from(raw,c=>c.charCodeAt(0))
        downloadBlob(String(f.name).replace(/[^\w.\-\u4e00-\u9fa5]/g,'_'),bytes,'application/octet-stream')
        notify(t('已取回并校验 '+f.name,'Retrieved and verified '+f.name))
      }catch(e){notify(e.message)}
    })
  }
  function templateSave(){
    return act(async()=>{
      try{
        const pack={schema:'helixflow.template/v1',name:(tplName||g.name).trim(),version:(tplVersion||'1.0.0').trim(),description:tplDesc.trim(),graph:g}
        const r=await api('templateSave',{pack})
        data({...D,library:r.library});setTplName('');setTplDesc('');setTplVersion('1.0.0');notify(t('已保存版本到模板库','Version saved to library'))
      }catch(e){notify(e.message)}
    })
  }
  function templateDelete(id){return act(async()=>{try{const r=await api('templateDelete',{id});data({...D,library:r.library});setTrash('');notify(t('模板版本已删除','Template version deleted'))}catch(e){notify(e.message)}})}
  function templateImport(e){
    const file=e.target.files?.[0];e.target.value='';if(!file)return
    if(file.size>200000)return notify(t('模板文件超过 200 KB','Template file exceeds 200 KB'))
    return act(async()=>{
      try{const pack=JSON.parse(await file.text()),r=await api('templateSave',{pack});data({...D,library:r.library});notify(t('已导入 '+pack.name,'Imported '+pack.name))}
      catch(ex){notify(t('导入失败：','Import failed: ')+(ex instanceof SyntaxError?t('文件不是有效 JSON','Invalid JSON'):ex.message))}
    })
  }
  function loadTemplate(a){change(positioned(a));show('');select('');setView(null);setAutoLayout(true);setRightTab('assistant');setPanTool(false);notify(t('已载入到草稿，保存后才会用于运行','Loaded into draft; save before running'))}
  function add(tool,dataset){
    let i=1;while(shown.nodes.some(a=>a.id===tool+i))i++
    const node={id:tool+i,tool,...(dataset?{dataset}:{})}
    const {clientWidth:w,clientHeight:y}=area.current,v=view||fitView(shown,w,y)
    node.x=Math.round((w/2-v.x)/v.z-92);node.y=Math.round((y/2-v.y)/v.z-47)
    while(shown.nodes.some(a=>Math.abs(node.x-a.x)<204&&Math.abs(node.y-a.y)<110))node.y+=134
    const inputs=Object.entries(D.tools[tool].inputs)
    if(n&&inputs.length===1){const [p,type]=inputs[0],refs=choices(shown,D,node.id,type).filter(r=>r.startsWith(n.id+'.'));if(refs.length===1)node.inputs={[p]:refs[0]}}
    setAutoLayout(false);change({...shown,nodes:[...shown.nodes,node]})
    const z=Math.min(1.1,Math.max(.8,v.z))
    setView({z,x:(w>560?w-320:w)/2-(node.x+92)*z,y:y/2-(node.y+47)*z});edit(node.id)
  }
  function chat(){
    const span=inputActions.captureInsertion()
    act(async()=>{
      if(!await save())return
      const text=`[HelixFlow · ${g.name}${n?' · '+n.id:''}] `+t('请用 helix_canvas 读取已保存的画板，按下面要求用最新 rev 调用 helix_propose 提交完整修改提案供我审核，不运行。','Read helix_canvas and use its rev to stage a full helix_propose edit for review without running. ')+request
      if(!inputActions.insertText(text,span))throw Error(t('输入框已变化，请重试','Draft changed. Try again.'))
      ask('');show('');setRightTab('assistant');notify(t('已填入当前对话，请核对后发送','Review and send in chat'))
    })
  }
  const titles={review:t('审核提案','Review proposal'),menu:t('项目与版本','Project and versions'),run:t('运行工作流','Run workflow'),reload:t('重新载入','Reload')}
  const statusText=s=>({pending:t('等待','Pending'),running:t('运行中','Running'),ok:t('完成','Done'),failed:t('失败','Failed'),cancelled:t('已取消','Cancelled'),blocked:t('阻断','Blocked'),unknown:t('待核对','Unknown')}[s]||s||t('待运行','Not run'))
  const statusClass=s=>['pending','running','ok','failed','cancelled','blocked','unknown'].includes(s)?s:'pending'
  const empty=(text,icon='folder')=>h('div',{className:'hf-empty'},h('span',{className:'hf-empty-icon'},h(Mark,{name:icon,size:25})),h('p',null,text))
  const queryText=q.trim().toLowerCase()
  const items=[...Object.entries(D.datasets).map(([k,x])=>['source',k,x]),...Object.entries(D.tools).filter(([k])=>k!=='source').map(([k,x])=>[k,null,x])]
  const cats=[...new Set(items.map(([, ,x])=>x.cat||x.type))]
  const picker=items.filter(([, ,x])=>libCat==='all'||(x.cat||x.type)===libCat).filter(([k,id,x])=>[k,id,x.title,x.cat,x.desc,x.type].join(' ').toLowerCase().includes(queryText))
  const catCount=Object.fromEntries(cats.map(c=>[c,items.filter(([, ,x])=>(x.cat||x.type)===c).length]))
  const savedVersions=(D.library||[]).filter(a=>[a.name,a.version,a.description].join(' ').toLowerCase().includes(queryText))
  const builtin=(D.templates||[]).filter(a=>a.name.toLowerCase().includes(queryText))
  const search=placeholder=>h('label',{className:'hf-search'},h(Mark,{name:'search',size:13}),h('input',{type:'search',value:q,placeholder,'aria-label':placeholder,onChange:e=>query(e.target.value)}))
  const switchLib=mode=>{setLibMode(mode);query('');setLibCat('all')}

  function library(){
    return h(React.Fragment,null,
      h('div',{className:'hf-pane-head'},h('div',null,h('strong',null,t('科研节点库','Science library')),h('small',null,t('点击即可加入画板','Click to add to canvas')))),
      h('div',{className:'hf-seg hf-lib-tabs',role:'tablist','aria-label':t('科研节点库分类','Library mode')},button(t('节点','Nodes'),()=>switchLib('nodes'),false,libMode==='nodes'?'hf-on':''),button(t('模板','Templates'),()=>switchLib('templates'),false,libMode==='templates'?'hf-on':''),h('span',{className:'hf-count',title:t('匹配项','Matches')},libMode==='nodes'?picker.length:(savedVersions.length+builtin.length))),
      libMode==='nodes'?h(React.Fragment,null,
        search(t('搜索软件、工具或数据…','Search software, tools or data…')),
        h('label',{className:'hf-sr',htmlFor:'hf-lib-category'},t('节点类别','Node category')),
        h('select',{id:'hf-lib-category',className:'hf-lib-cat',value:libCat,'aria-label':t('节点类别','Node category'),onChange:e=>setLibCat(e.target.value)},h('option',{value:'all'},t('全部分类','All categories')+' · '+items.length),cats.map(c=>h('option',{key:c,value:c},c+' · '+catCount[c]))),
        h('div',{className:'hf-lib-scroll'},!picker.length&&empty(t('没有匹配的节点','No matching nodes'),'search'),picker.map(([k,id,x])=>h('button',{key:k+'/'+id,type:'button',className:'hf-lib-item',title:t('添加 ','Add ')+x.title+' · '+(x.desc||x.type||''),disabled:g.nodes.length>=80,onClick:()=>add(k,id)},h(Glyph,{tool:k,type:x.type}),h('span',{className:'hf-lib-text'},h('strong',null,x.title),h('small',null,(x.cat||x.type)+(id?' · '+id:''))),h('span',{className:'hf-lib-plus'},'+'))))
      ):h(React.Fragment,null,
        search(t('搜索工作流模板…','Search workflow templates…')),
        h('div',{className:'hf-lib-scroll'},
          h('div',{className:'hf-lib-group'},t('内置模板','Built in'),h('span',null,builtin.length)),
          builtin.map(a=>h('button',{key:a.name,type:'button',className:'hf-tpl-item',disabled:g.nodes.length>=80,onClick:()=>loadTemplate(a)},h(Glyph,{tool:'design',type:''}),h('span',{className:'hf-lib-text'},h('strong',null,a.name),h('small',null,(a.nodes?.length||0)+t(' 个节点',' nodes'))))),
          h('button',{type:'button',className:'hf-tpl-item hf-tpl-blank',onClick:()=>loadTemplate({name:t('新工作流','New workflow'),nodes:[]})},h('span',{className:'hf-tpl-plus'},'+'),h('span',{className:'hf-lib-text'},h('strong',null,t('空白画板','Empty canvas')),h('small',null,t('从零开始组合','Compose from scratch')))),
          h('div',{className:'hf-lib-group'},t('我的模板版本','My versions'),h('span',null,savedVersions.length)),
          !savedVersions.length&&h('p',{className:'hf-side-note'},t('还没有保存的版本。顶部的项目与版本菜单可以保存、导入或导出模板。','No saved versions yet. Use Project and versions to save, import or export templates.')),
          savedVersions.map(a=>h('button',{key:a.id,type:'button',className:'hf-tpl-item',disabled:g.nodes.length>=80,onClick:()=>loadTemplate(a)},h('span',{className:'hf-version-badge'},'v'+a.version),h('span',{className:'hf-lib-text'},h('strong',null,a.name),h('small',null,a.description||t('已保存的流程定义与参数','Saved graph and parameters')))))
        )
      )
    )
  }

  function inspectorFields(){
    if(!n)return empty(t('在画布中选中一个节点，或从左侧节点库添加节点。','Select a node on the canvas, or add one from the library.'),'edit')
    const tool=D.tools[n.tool]
    return h(React.Fragment,null,
      h('div',{className:'hf-prop-top'},h(Glyph,{tool:n.tool,type:Object.values(tool.outputs).join(' · ')}),h('div',null,h('strong',{title:titleOf(n,D)},titleOf(n,D)),h('small',null,n.id+' · '+tool.cat))),
      h(Inspector,{n,D,g,change:a=>change({...g,nodes:g.nodes.map(x=>x.id===a.id?a:x)})}),
      h('div',{className:'hf-prop-actions'},button(t('删除节点','Delete node'),remove,!n,'hf-delete hf-wide','remove')),
      h('p',{className:'hf-hint'},t('拖动画布空白处平移，滚轮缩放节点；单击输入 / 输出圆点可修改连线。输入变更需重新保存并预检。','Drag empty space to pan and scroll to zoom. Click an input/output port to edit a link. Save and preflight after edits.'))
    )
  }

  function assistantPanel(){
    const suggestions=[n?t('解释这个节点各参数的含义，并说明哪些值需要我确认','Explain this node’s parameters and which values need my confirmation'):t('解释当前工作流每一步的目的和主要风险','Explain each step and the main risks in this workflow'),t('检查上下游输入输出类型是否兼容','Check whether the connected input and output types are compatible'),t('有哪些专业参数不明确、需要先向我确认？','Which professional parameters are uncertain and need confirmation first?')]
    return h(React.Fragment,null,
      h('div',{className:'hf-context-card'},h('span',{className:'hf-eyebrow'},t('当前上下文','Context')),h('strong',{title:g.name},g.name),h('small',null,n?n.id+' · '+titleOf(n,D):t('未选中节点 · 将按整张画布提修改意见','No node selected · the request applies to the graph'))),
      pending&&h('button',{type:'button',className:'hf-pending-card',onClick:()=>setRightTab('review')},h('span',{className:'hf-live-dot'}),h('span',null,h('strong',null,t('有待审核的修改提案','A proposal is waiting')),h('small',null,t('查看差异并决定是否应用','Review the diff and decide')))),
      h('label',{className:'hf-ask'},h('span',{className:'hf-eyebrow'},t('用自然语言描述修改','Describe a change')),h('textarea',{rows:5,value:request,placeholder:t('例如：把上一步换成 MMseqs2，序列一致性设为 0.9','Example: Replace this step with MMseqs2 at 90% identity'),onChange:e=>ask(e.target.value)})),
      h('div',{className:'hf-prompts','aria-label':t('建议的问题','Suggested prompts')},suggestions.map((s,i)=>h('button',{type:'button',key:i,className:'hf-prompt-chip',onClick:()=>ask(s)},s))),
      button(dirty?t('保存并填入对话','Save and insert in chat'):t('填入对话','Insert in chat'),chat,stale||!!pending||!request.trim()||busy,'hf-primary hf-wide','chat'),
      h('div',{className:'hf-hint-box'},h('strong',null,t('人机协作边界','Human in the loop')),h('p',null,t('助手先解释专业参数并给出推荐值，必要时向你确认；只生成修改提案，不直接执行。应用提案也不等于批准运行。','The assistant explains professional parameters, recommends values and asks when needed. It only proposes edits. Applying a proposal never approves execution.')),h('small',null,t('提案从当前会话 → HelixFlow 右侧“审核”返回。','Proposals return from the current conversation to the Review tab here.')))
    )
  }

  function reviewPanel(){
    if(!pending)return empty(t('没有待审核的提案。在“AI 助手”中填入修改要求并发送到当前会话。','No proposal is waiting. Describe a change in AI assistant and send it in the current conversation.'),'review')
    const next=pending.graph,old=D.graph,valid=pending.base===D.rev&&!stale
    const def=a=>{if(!a)return '—';const {x,y,...rest}=a;return JSON.stringify(rest,null,2)}
    const notes=(title,items)=>items?.length?h('details',{className:'hf-review-note',open:true},h('summary',null,title),h('ul',null,...items.map((x,i)=>h('li',{key:i},x)))):null
    return h(React.Fragment,null,
      h('p',{className:'hf-review-reason'},pending.reason),notes(t('拟采用的前提 / 推荐值','Assumptions / proposed values'),pending.assumptions),notes(t('待澄清的问题（应用不等于已确认）','Questions to resolve'),pending.questions),h('strong',{className:'hf-review-name'},next.name),
      h('div',{className:'hf-review-diff'},Array.from(new Set([...old.nodes,...next.nodes].map(a=>a.id))).map(id=>{const a=old.nodes.find(x=>x.id===id),b=next.nodes.find(x=>x.id===id);return def(a)===def(b)?null:h('details',{key:id},h('summary',null,(!a?'+ ':!b?'− ':'~ ')+id),h('pre',null,def(a)+'\n↓\n'+def(b)))})),
      (!valid||dirty)&&h('p',{className:'hf-warning'},!valid?t('版本已变化，请放弃旧提案并重新生成。','The revision changed. Dismiss and regenerate.'):t('有未保存的编辑，请先撤销或保存后重新提案。','Unsaved edits. Undo or save, then regenerate.')),
      h('div',{className:'hf-actions'},button(t('应用并保存','Apply and save'),()=>act(async()=>{const r=await api('accept',{id:pending.id,rev:D.rev});load({...D,...r});proposal(null);setRightTab('assistant');notify(t('已应用，未运行','Applied without running'))}),!valid||dirty||busy,'hf-primary'),button(t('放弃提案','Dismiss'),()=>act(async()=>{await api('dismiss',{id:pending.id});proposal(null);setRightTab('assistant')}),busy))
    )
  }

  function rightPane(){
    return h('aside',{className:'hf-inspector','aria-label':t('配置与 AI 助手','Configuration and AI assistant')},
      h('div',{className:'hf-pane-head'},h('div',null,h('strong',null,t('配置与 AI 助手','Configure & AI')),h('small',null,n?n.id:t('参数解释 · 节点设置 · 提案审核','Explain · configure · review')))),
      h('div',{className:'hf-seg hf-insp-tabs',role:'tablist','aria-label':t('右侧面板','Inspector view')},button(t('AI 助手','Assistant'),()=>{setRightTab('assistant')},false,rightTab==='assistant'?'hf-on':'','chat'),button(t('节点配置','Node'),()=>setRightTab('properties'),false,rightTab==='properties'?'hf-on':'','edit'),pending&&button(t('审核','Review'),()=>setRightTab('review'),false,rightTab==='review'?'hf-on hf-has-dot':'hf-has-dot')),
      h('div',{className:'hf-insp-body'},rightTab==='assistant'?assistantPanel():rightTab==='properties'?inspectorFields():reviewPanel())
    )
  }

  function projectMenu(){
    const templateList=[...D.templates,{name:t('空白画板','Empty canvas'),nodes:[]}]
    return h(React.Fragment,null,
      h('label',null,t('工作流名称','Workflow name'),h('input',{value:g.name,maxLength:90,onChange:e=>change({...g,name:e.target.value})})),
      h('small',{className:'hf-pop-note'},t('切换模板只更改草稿，可撤销；应用后还需保存才用于运行。','Changing a template updates the draft and can be undone. Save before running.')),
      h('div',{className:'hf-menu-list'},templateList.map(a=>button(a.name,()=>{loadTemplate(a);show('')},busy,a.name===g.name?'hf-menu-on':''))),
      h('hr'),h('div',{className:'hf-pop-title'},h('strong',null,t('模板库 · 已保存版本','Saved versions')),h('span',{className:'hf-count'},(D.library||[]).length)),
      !(D.library||[]).length&&h('small',{className:'hf-pop-note'},t('还没有自建版本。模板包保存流程定义和节点参数，不含运行环境、数据、凭据或运行产物。','No saved versions yet. Template packs store the graph and parameters only.')),
      (D.library||[]).map(a=>h('div',{key:a.id,className:'hf-tpl'},h('button',{type:'button',className:'hf-tpl-load',disabled:busy,onClick:()=>{loadTemplate(a);show('')}},h('span',null,a.name),h('small',null,'v'+a.version+(a.description?' · '+a.description:''))),button(trash===a.id?t('确认删除','Confirm'):t('删除','Delete'),()=>trash===a.id?templateDelete(a.id):setTrash(a.id),busy,'hf-delete'))),
      h('hr'),h('strong',null,t('保存新版本到模板库','Save a new version')),
      h('div',{className:'hf-row2'},h('label',null,t('版本名称','Name'),h('input',{value:tplName,placeholder:g.name,maxLength:120,onChange:e=>setTplName(e.target.value)})),h('label',null,t('版本号','Version'),h('input',{value:tplVersion,placeholder:'1.0.0',maxLength:40,onChange:e=>setTplVersion(e.target.value)}))),
      h('label',null,t('说明（可选）','Description (optional)'),h('textarea',{value:tplDesc,rows:2,maxLength:600,placeholder:t('适用范围、数据条件、已知限制','Scope, data assumptions and limitations'),onChange:e=>setTplDesc(e.target.value)})),
      h('div',{className:'hf-actions'},button(t('保存当前草稿为版本','Save draft as version'),templateSave,busy||stale||!g.name.trim(),'hf-primary')),
      h('div',{className:'hf-actions'},button(t('导出模板包','Export template'),()=>downloadBlob((g.name||'workflow').replace(/[^\w.\-\u4e00-\u9fa5]+/g,'-')+'.helixflow.json',JSON.stringify({schema:'helixflow.template/v1',name:(tplName||g.name).trim(),version:(tplVersion||'1.0.0').trim(),description:tplDesc.trim(),graph:g},null,2)),false,'','download'),button(t('导出草稿 JSON','Export draft JSON'),()=>downloadBlob('helixflow.json',JSON.stringify(g,null,2)),false,'','download')),
      h('label',{className:'hf-import'},t('导入模板包（只加入模板库，不切换画板，不运行）','Import template package (adds a library version only)'),h('input',{type:'file',accept:'.json,application/json',disabled:busy,onChange:templateImport}))
    )
  }

  const toggle=k=>{show(panel===k?'':k)}
  function keys(e){if(e.key==='Escape')show('');if(e.target.closest('input,textarea,select'))return
    if(e.ctrlKey||e.metaKey){if(e.key==='s'){e.preventDefault();if(!stale)act(save)}if(e.key==='z'){e.preventDefault();e.shiftKey?redo():undo()}}
    if(e.key==='Delete'&&n)remove()}
  const latestRun=runs[0],statusOf=latestRun?.rev===D.rev&&!dirty?latestRun.steps||{}:{}
  const sid=runId||runs[0]?.id,r=result?.id===sid?result:null,summary=runs.find(x=>x.id===sid)||runs[0],target=r||summary,runState=target?.status
  const running=runState==='running',paused=r?.control?.paused||summary?.paused,cancelling=r?.cancelRequested||summary?.cancelRequested
  const progress=target?runProgress(r||target):null,files=r?runFiles(r):[],logs=target?runLogs(r||target):[]
  const activeSummary=runs.find(s=>s.status==='running'),activeProgress=activeSummary?runProgress(activeSummary):null
  const profileInfo=D.profiles[runProfile]||{},profileShort=(profileInfo.label||runProfile).split(' · ')[0]
  const connectionText=!online?t('离线','Offline'):activeSummary?t('执行中','Running')+' '+activeProgress.percent+'%':profileShort+' '+t('已连接','connected')
  const selectedLibCount=libMode==='nodes'?picker.length:builtin.length+savedVersions.length

  function runTab(){
    const profile=Object.keys(D.profiles).find(key=>key===runProfile)||''
    return h('div',{className:'hf-run-grid'},
      h('section',{className:'hf-run-card'},h('div',{className:'hf-card-title'},h('strong',null,t('执行端与预检','Target & preflight')),preflight&&h('span',{className:'hf-chip hf-chip-ok'},t('预检通过','Checked'))),h('small',null,t('检查软件可用性、输入输出、权限与资源后，由确定性引擎在所选执行端运行；每次运行或续跑都需要重新确认。','Checks software, I/O, permissions and resources. A deterministic engine executes after fresh confirmation.')),
        (dirty||stale)&&h('p',{className:'hf-warning'},dirty?t('草稿有未保存的修改，请先保存。','Save draft changes before running.'):t('已保存版本已变化，请先载入最新版本。','The saved revision changed. Reload first.')),
        h('div',{className:'hf-run-controls'},h('label',null,t('执行端','Target'),h('select',{value:profile,disabled:busy,onChange:e=>{setProfileId(e.target.value);setPreflight(null);setConfirmed(false);setResumeId('')}},Object.entries(D.profiles).map(([id,p])=>h('option',{key:id,value:id},id+(p.label?' · '+p.label:''))))),button(t('检查环境与运行计划','Check target and plan'),()=>checkEnv(profile,resumeId),busy||dirty||stale||!profile,'hf-primary','play')),
        profile&&h('small',{className:'hf-inline-note'},(profileInfo.remote||profileInfo.ssh?t('远程 Linux 执行端','Remote Linux target'):t('本地执行端','Local target'))+(profileInfo.parallel?' · '+t('并发上限 ','parallel ')+profileInfo.parallel:t(''))+(profileInfo.timeout?' · '+t('超时 ','timeout ')+profileInfo.timeout+' s':'')),
        resumeId&&h('div',{className:'hf-note'},h('span',null,t('预检通过后从 '+resumeId+' 复用参数和内容哈希一致的成功产物；上下游输入改变会自动重算。','Reuse successful artifacts from '+resumeId+' only when parameters and input hashes match. Changed inputs are recomputed.')),button(t('不复用','Do not reuse'),()=>{setResumeId('');setPreflight(null);setConfirmed(false)},busy)),
        preflight&&h('div',{className:'hf-plan'},h('small',null,t('根目录 ','Run root ')+preflight.root+' · '+t('可用 ','free ')+preflight.freeGB+' GB'),
          preflight.tools&&Object.keys(preflight.tools).length>0&&h('small',null,t('工具：','Tools: ')+Object.entries(preflight.tools).map(([k,v])=>k+' → '+v).join('； ')),
          (preflight.plan||[]).map(p=>h('details',{key:p.id},h('summary',null,p.id),h('pre',null,(p.command||[]).join(' ')+'\n输出：'+(p.outputs||[]).join(', ')+'\n参数：'+JSON.stringify(p.params||{},null,2)))),
          h('label',{className:'hf-confirm'},h('input',{type:'checkbox',checked:confirmed,disabled:busy,onChange:e=>setConfirmed(e.target.checked)}),t('我已核对执行端、输入输出与参数，确认运行此流程。','I reviewed the target, data connections and parameters and approve this run.')),
          button(t('确认并运行','Confirm and run'),startRun,!confirmed||busy||dirty||stale,'hf-primary','play'))
      ),
      target?h('section',{className:'hf-run-card'},h('div',{className:'hf-card-title'},h('strong',{title:target.name||target.graph?.name},target.name||target.graph?.name||t('运行记录','Run')),h('span',{className:'hf-chip hf-state-'+statusClass(runState)},t('● ','')+statusText(runState))),
        h('small',{className:'hf-run-id',title:target.id+' · '+target.profile},target.id+' · '+target.profile+(target.resumeFrom?' · '+t('续跑自 ','resumed from ')+target.resumeFrom:'')),
        progress&&h('div',{className:'hf-progress-block'},h('div',{className:'hf-progress','aria-label':t('节点完成进度','Node progress')},h('span',{className:'hf-progress-fill hf-state-'+statusClass(runState),style:{width:progress.percent+'%'}})),h('small',null,progress.done+' / '+progress.total+' '+t('个节点已结束','nodes finished')+' · '+progress.percent+'%'+(progress.running?' · '+progress.running+' '+t('个运行中','running'):'')+(progress.failed?' · '+progress.failed+' '+t('个异常','abnormal'):''))),
        running&&h('div',{className:'hf-actions'},button(paused?t('继续执行','Resume execution'):t('暂停调度','Pause scheduling'),()=>controlRun('pause',!paused),busy||cancelling,'','pause'),button(cancelling&&!paused?t('正在取消…','Cancelling…'):t('取消任务','Cancel run'),()=>controlRun('cancel'),busy||cancelling,'hf-danger','stop')),
        running&&h('small',{className:'hf-inline-note'},paused?t('新任务已暂停调度；在飞行任务可能收尾，取消会中止进程。','New jobs are paused; in-flight jobs may finish. Cancel stops the process.'):t('每 2 秒刷新。暂停是协作式的，仅对支持调度的执行器生效。','Refreshes every 2 s. Pause is cooperative and only applies where the executor supports it.')),
        runState==='running'&&h('div',{className:'hf-quick-links'},button(t('查看步骤','Steps'),()=>setDockTab('steps'),false,'','network'),button(t('查看日志','Logs'),()=>setDockTab('logs'),false,'','terminal')),
        !running&&target&&(runState==='failed'||runState==='cancelled'||runState==='unknown'||runState==='ok')&&button(t('保存此版本后复用成功节点续跑','Resume with successful artifacts after saving'),()=>{setProfileId(target.profile);checkEnv(target.profile,target.id)},busy||dirty||stale||!Object.hasOwn(D.profiles,target.profile),'','history'),
        runState==='unknown'&&h('small',{className:'hf-inline-note'},t('服务曾在运行中重启。请先在执行端核对目录与进程，再决定是否续跑。','The service restarted while running. Inspect the target directory/process before resuming.'))
      ):h('section',{className:'hf-run-card'},empty(t('尚无运行记录。先检查环境与运行计划，再确认执行。','No runs yet. Check the target and plan, then confirm execution.'),'play')),
      h('section',{className:'hf-run-card hf-recent-card'},h('details',{className:'hf-recent'},h('summary',null,t('最近运行','Recent runs'),h('span',{className:'hf-count'},runs.length)),!runs.length&&h('small',{className:'hf-inline-note'},t('运行记录会保存在这里，可选择一条查看步骤、日志、文件与资源。','Run history appears here. Select one to inspect steps, logs, files and resources.')),runs.slice(0,12).map(s=>h('button',{key:s.id,type:'button',className:'hf-run-item'+(s.id===sid?' hf-run-active':''),disabled:busy||(s.id===sid&&!!r),onClick:()=>inspectRun(s.id)},h('span',null,s.name||s.id),h('small',null,(s.at||'').replace('T',' ').slice(0,19)+' · '+statusText(s.status)+(s.paused?' · '+t('已暂停','paused'):'')+(s.resumeFrom?' · '+t('续跑','resume'):''))))))
    )
  }

  function stepsTab(){
    if(!target)return empty(t('还没有步骤状态。运行后会按节点显示等待、运行中、完成、失败或阻断。','No step states yet. After start, each node shows pending, running, done, failed or blocked.'),'network')
    const nodes=r?.graph?.nodes||[]
    if(!nodes.length)return empty(target.error||t('正在读取步骤状态…','Loading step states…'),'network')
    return h('div',{className:'hf-step-list'},nodes.map(node=>{
      const v=r.nodes?.[node.id],s=v?.status||'pending',cat=D.tools[node.tool]?.cat||''
      return h('div',{key:node.id,className:'hf-step-row hf-step-'+statusClass(s)},h('span',{className:'hf-step-dot'}),h('div',{className:'hf-step-main'},h('strong',null,titleOf(node,D)),h('small',null,node.id+' · '+cat+(v?.argv?' · '+v.argv[0]:''))),h('div',{className:'hf-step-side'},h('span',{className:'hf-step-status hf-state-'+statusClass(s)},statusText(s)),h('small',null,v?.reused?t('复用缓存','reused'):v?.seconds!=null?v.seconds+' s':''),v?.error&&h('span',{className:'hf-step-err',title:v.error},v.error)))
    }))
  }

  function logsTab(){
    if(!target)return empty(t('尚无日志。运行后这里显示运行级错误、节点失败摘要与工具日志片段。','No logs yet. Run-level errors, failure summaries and captured tool-log tails appear here.'),'terminal')
    if(!logs.length)return empty(running?t('任务正在运行，暂未收到错误或日志片段。外部工具的 stderr 与失败 traceback 会在节点结束时显示。','Run is active; no error or captured log tail yet. External stderr and failure tracebacks appear when nodes finish.'):r?t('本次运行没有上报错误或工具日志片段。','This run reported no errors or captured tool-log tail.'):t('正在读取运行日志…','Loading run logs…'),'terminal')
    return h('div',{className:'hf-log-list'},logs.map((e,i)=>h('details',{key:i,className:'hf-log-item',open:true},h('summary',null,h('span',{className:'hf-state-'+statusClass(e.status),title:statusText(e.status)}),h('strong',null,e.id),h('small',null,statusText(e.status)+' · '+(e.id==='运行'?t('运行级错误','run error'):t('节点日志片段','node log tail')))),h('pre',null,e.text))))
  }

  function filesTab(){
    if(!target)return empty(t('尚无结果文件。成功节点生成的输出会在这里列出，并可校验取回 ≤5 MiB 的文件。','No result files yet. Successful node outputs are listed here and files up to 5 MiB can be verified and retrieved.'),'folder')
    if(!r)return empty(t('正在读取结果文件…','Loading result files…'),'folder')
    if(!files.length)return empty(running?t('还没有成功节点生成的文件。节点完成后会显示在这里。','No finished-node files yet. They appear here when a node completes.'):t('本次运行没有可列出的结果文件。','This run has no result files to list.'),'folder')
    return h('div',{className:'hf-file-grid'},files.map(f=>h('div',{key:f.node+':'+f.port,className:'hf-file-card'},h('span',{className:'hf-file-icon'},h(Mark,{name:'folder',size:16})),h('div',{className:'hf-file-main'},h('strong',{title:f.path},f.name),h('small',null,f.node+'.'+f.port+' · '+formatBytes(f.bytes))),button(t('取回','Retrieve'),()=>getArtifact(f.node,f.port),busy||f.bytes>5*1024*1024,'hf-small', 'download'))))
  }

  function resourcesTab(){
    if(!target)return empty(t('尚无运行资源数据。提交并确认运行后，worker 会采样工作进程树；没有采样支持时也会明确提示。','No resource data yet. After a confirmed run, the worker samples its process tree, or explicitly reports when sampling is unavailable.'),'activity')
    const rp=target.resources,elapsed=rp?.elapsed!=null?rp.elapsed:(target.at?(target.finishedAt?Math.max(0,(Date.parse(target.finishedAt)-Date.parse(target.at))/1000):Math.max(0,(Date.now()-Date.parse(target.at))/1000)):null)
    const metric=(label,value,detail='')=>h('div',{className:'hf-metric'},h('small',null,label),h('strong',null,value),detail&&h('span',null,detail))
    return h('div',{className:'hf-resource-wrap'},h('div',{className:'hf-metrics'},
      metric(t('工作进程树 CPU','Worker-tree CPU'),rp&&rp.available!==false&&rp.cpuPercent!=null?rp.cpuPercent.toFixed(1)+'%':'—',rp?.available!==false&&rp?.systemCpuPercent!=null?t('系统 ','system ')+rp.systemCpuPercent.toFixed(1)+'%':''),
      metric(t('内存 RSS','Memory RSS'),rp&&rp.available!==false&&rp.memoryMB!=null?rp.memoryMB.toFixed(1)+' MB':'—',rp?.peakMemoryMB!=null?t('峰值 ','peak ')+rp.peakMemoryMB.toFixed(1)+' MB':''),
      metric(t('进程数','Processes'),rp&&rp.available!==false&&rp.processes!=null?String(rp.processes):'—'),
      metric(t('已用时间','Elapsed'),elapsed!=null?(elapsed<60?elapsed.toFixed(1)+' s':Math.floor(elapsed/60)+' min '+(elapsed%60).toFixed(0)+' s'):'—'),
      metric(t('节点完成','Nodes finished'),progress.done+' / '+progress.total,progress.running?progress.running+' '+t('个运行中','running'):''),
      metric(t('并发 / 超时','Parallel / timeout'),profileInfo.parallel!=null?String(profileInfo.parallel)+' / '+(profileInfo.timeout??'—')+' s':'—',profileShort)
    ),rp?.available===false?h('p',{className:'hf-inline-note'},t('当前执行环境未提供资源采样：','Resource sampling is unavailable:')+' '+(rp.reason||t('缺少可选依赖 psutil','optional dependency psutil missing'))):rp?h('p',{className:'hf-inline-note'},t('最近采样 ','Last sample ')+(rp.elapsed!=null?rp.elapsed.toFixed(1)+' s':'—')+t(' · 由 worker 约每 0.75 秒采样进程树；SSH 执行端的采样依赖远端 Python 安装 psutil。',' · worker samples the process tree about every 0.75 s; SSH targets require psutil in the remote Python environment.')):h('p',{className:'hf-inline-note'},t('这条运行没有上报资源采样（可能是旧版本任务或执行端不支持）。','This run reported no resource samples (older worker or unsupported target).')))
  }

  const dockTabs=[['run',t('运行','Run'),'play',null],['steps',t('步骤','Steps'),'network',progress?progress.done+'/'+progress.total:''],['logs',t('日志','Logs'),'terminal',logs.length||''],['files',t('结果文件','Files'),'folder',files.length||''],['resources',t('资源','Resources'),'activity','']]
  function dock(){
    return h('footer',{className:'hf-dock'+(dockOpen?' hf-dock-open':'')},h('div',{className:'hf-dock-head'},
      h('div',{className:'hf-dock-title'},h('span',{className:'hf-live-dot '+(running?'hf-blink':'')}),h('strong',null,t('运行面板','Run monitor')),target&&h('span',{className:'hf-chip hf-state-'+statusClass(runState)},statusText(runState))),
      h('div',{className:'hf-dock-tabs',role:'tablist','aria-label':t('运行面板视图','Run monitor view')},dockTabs.map(([key,label,icon,badge])=>button(label,()=>{setDockTab(key);setDockOpen(true)},false,(dockTab===key&&dockOpen?'hf-on':''),icon))),
      target&&progress&&h('span',{className:'hf-dock-mini'},progress.percent+'%'),h('button',{type:'button',className:'hf-dock-toggle'+(dockOpen?'':' hf-closed'),title:dockOpen?t('收起运行面板','Collapse run monitor'):t('展开运行面板','Expand run monitor'),'aria-label':dockOpen?t('收起运行面板','Collapse run monitor'):t('展开运行面板','Expand run monitor'),onClick:()=>setDockOpen(!dockOpen)},h(Mark,{name:'chevron',size:14}))
    ),dockOpen&&h('div',{className:'hf-dock-body'},dockTab==='run'?runTab():dockTab==='steps'?stepsTab():dockTab==='logs'?logsTab():dockTab==='files'?filesTab():resourcesTab()))
  }

  const popup=panel&&(panel==='menu'||panel==='reload')&&h('div',{className:'hf-overlay',onMouseDown:e=>{if(e.target===e.currentTarget)show('')}},h('div',{className:'hf-popover '+(panel==='menu'?'hf-project-menu':'hf-modal'),role:'dialog','aria-label':titles[panel]},h('div',{className:'hf-popover-head'},h('strong',null,titles[panel]),h('button',{type:'button',className:'hf-x',title:t('关闭','Close'),'aria-label':t('关闭','Close'),onClick:()=>show('')},'×')),panel==='menu'?projectMenu():h(React.Fragment,null,h('p',null,t('重新载入会放弃未保存的编辑。','Reloading discards unsaved edits.')),button(t('放弃并载入','Discard and reload'),reload,false,'hf-primary','history'))))

  return h('div',{className:'hf-studio',tabIndex:0,onKeyDown:keys},h('style',null,css),
    h('header',{className:'hf-topbar'},button(g.name,()=>toggle('menu'),false,'hf-brand hf-icon '+(panel==='menu'?'hf-on':''),'helix'),h('div',{className:'hf-workflow'},h('strong',{title:g.name},g.name),h('small',null,h('i',{className:'hf-save-dot '+(dirty?'hf-dirty':'')}),!online?t('离线','Offline'):dirty?t('未保存修改','Unsaved changes'):t('已保存','Saved'),' · ',g.nodes.length+' '+t('节点','nodes'))),h('div',{className:'hf-top-actions'},pending&&button(t('待审核','Review'),()=>setRightTab('review'),false,'hf-pending-chip'),button(t('保存','Save'),()=>act(save),!dirty||busy||stale,'hf-toolbtn hf-icon','save'),button(t('检查连接','Connection'),()=>{setDockOpen(true);setDockTab('run')},false,'hf-connection hf-icon '+(!online?'hf-offline':activeSummary?'hf-busy':''),'network'),button(t('运行工作流','Run workflow'),()=>{setDockTab('run');setDockOpen(true)},false,'hf-run hf-icon','play'))),
    h('div',{className:'hf-workbench'},h('aside',{className:'hf-side','aria-label':t('科研节点库','Science node library')},library()),h('main',{className:'hf-stage-wrap','aria-label':t('中央工作流画板','Workflow canvas')},h('div',{className:'hf-canvas-head'},h('span',{className:'hf-canvas-title'},t('工作流画板','Workflow canvas')),h('small',null,g.nodes.length+' '+t('节点','nodes')+' · '+edges+' '+t('连线','links')),stale&&button(t('有新版本 · 载入','New version · Reload'),()=>dirty?show('reload'):reload(),false,'hf-small')),
      h('div',{className:'hf-area',ref:area},h(Graph,{graph:shown,setGraph:next=>{change(next)},onManualMove:()=>setAutoLayout(false),vertical:orientation==='vertical'&&autoLayout,D,sel,select:choose,edit,notify,view,setView,status:statusOf,panTool,setPanTool}),
        h('div',{className:'hf-bar',role:'toolbar','aria-label':'HelixFlow'},h('button',{type:'button',title:t('移动整个工作流：开启后拖动任意节点或空白处平移画布；按 Esc 退出','Move entire workflow: drag any node or empty space to pan; press Esc to exit'),'aria-label':t('移动整个工作流','Move entire workflow'),'aria-pressed':panTool,className:'hf-icon '+(panTool?'hf-pan-on':''),onClick:()=>setPanTool(!panTool)},h(Mark,{name:'move'})),h('i'),button(t('缩小','Zoom out'),()=>zoom(.8),false,'','zoomOut'),button(t('适应窗口','Fit'),fit,false,'','fit'),button(t('放大','Zoom in'),()=>zoom(1.25),false,'','zoomIn'),h('i'),button(t(orientation==='vertical'?t('切换为横向自动布局','Switch to horizontal auto layout'):t('切换为纵向自动布局','Switch to vertical auto layout')),()=>{setOrientation(orientation==='vertical'?'horizontal':'vertical');setAutoLayout(true);setView(null)},false,'','layout'),button(t('撤销','Undo'),undo,!history.current.length,'','undo'),button(t('重做','Redo'),redo,!future.current.length,'','redo'),h('i'),button(t('删除选中节点','Delete node'),remove,!n,'hf-delete','remove')),
        !shown.nodes.length&&h('div',{className:'hf-canvas-empty'},h(Mark,{name:'helix',size:30}),h('strong',null,t('从左侧科研节点库开始','Start from the science library')),h('small',null,t('添加软件、工具或数据输入；也可以载入模板，或让 AI 助手提出修改方案。','Add software, tools or data inputs, load a template, or ask the AI assistant for a proposed edit.'))),
        msg&&h('div',{role:'status',className:'hf-message'},msg),busy&&h('progress',{className:'hf-busy'})
      )),rightPane()),
    dock(),popup)
}

return {inject:['slots','sidebarRightTabs','sidebarRight','locale','connection'],apply(ctx){
  locale=ctx.locale
  const api=makeApi(ctx),title=()=>t('HelixFlow 科研工作流画板','HelixFlow workflow canvas')
  function Entry(){const [error,set]=React.useState('');return h('button',{type:'button',title:error||title(),'aria-label':title(),style:{display:'grid',placeItems:'center',border:0,borderRadius:8,width:30,height:30,background:'color-mix(in srgb,var(--dsw-alias-brand-primary) 12%,transparent)',color:'var(--dsw-alias-brand-primary)',cursor:'pointer'},onClick:()=>{try{ctx.sidebarRight.openTab(HF);set('')}catch{set(t('请先打开一个会话','Open a conversation first'))}}},error?'!':h(Mark,{size:21}))}
  ctx.effect(()=>ctx.sidebarRightTabs.register({id:ID,kind:HF,keepMounted:true,title:()=> 'HelixFlow',guide:[{id:'canvas',order:20,title,description:()=>t('编辑流程或审核对话提案','Edit workflows or review chat proposals'),icon:Mark}]}))
  for(const [name,opts,render] of [['sidebar.footer.action',{id:HF,label:title,order:4},Entry],['sidebar.right.pane.tab',{key:ID},props=>h(Board,{...props,api})]])ctx.effect(()=>ctx.slots.inject(name,()=>ctx.slots.register({name,...opts},render)))
}}
