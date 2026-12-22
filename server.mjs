import http from 'node:http'
import {readFileSync as read,writeFileSync as write,renameSync,mkdirSync,existsSync} from 'node:fs'
import {createHash,randomBytes,randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readJson,validate,jobFor,catalog,templates,digest,context,parsePack,makePack} from './core.mjs?v=0.4.0'
// Scientific built-ins are shipped with the worker source so remote profiles
// execute the same reviewed code without relying on a Python import path.
const worker=read(new URL('./complex_qc.py',import.meta.url),'utf8')+'\n'+read(new URL('./worker.py',import.meta.url),'utf8')
// A cached node is valid only for this runner and the exact registered tool schema.
// External executable bytes are fingerprinted separately by the worker per node.
const engine=createHash('sha256').update(worker).update(read(new URL('./core.mjs',import.meta.url),'utf8')).update(read(new URL('./registry.json',import.meta.url),'utf8')).digest('hex')
const enc=x=>Buffer.from(x).toString('base64')
const assert=(b,msg)=>{if(!b)throw Error(msg)}
const env=process.env
export function launch(profile,data,src=worker,keepStdin=false){
  // On Windows the python3.exe app alias is commonly a non-executable Store stub.
  const py=profile.python==='python3'&&process.platform==='win32'&&!profile.ssh?'python':profile.python||'python3'
  // Local Windows profiles may use an explicit drive path (e.g. the bundled
  // scientific venv); remote profiles stay on the strict shell-safe charset.
  const localWin=process.platform==='win32'&&!profile.ssh
  assert((localWin?/^[A-Za-z]:[\\/][^"\r\n\0]*$/.test(py)||/^[a-zA-Z0-9_./+-]+$/.test(py):/^[a-zA-Z0-9_./+-]+$/.test(py))&&!py.startsWith('-'),'Python 路径非法')
  // Send the worker source over stdin instead of -c / SSH argv. With the
  // scientific built-ins included, Windows rejects the command line as too
  // long. The tiny bootstrap decodes line 1; the worker then reads config from
  // line 2 and any subsequent control messages from the same pipe.
  const bootstrap='import sys,base64;exec(base64.b64decode(sys.stdin.readline()))'
  let args=['-I','-u','-X','utf8','-c',bootstrap],exe=py
  if(profile.ssh){
    assert(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(profile.ssh),'仅允许 SSH Host 别名')
    args=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=12','-o','ClearAllForwardings=yes',profile.ssh,py+' -I -u -X utf8 -c "'+bootstrap+'"']
    exe='ssh'
  }
  const kept=['PATH','HOME','USER','LANG','SSH_AUTH_SOCK','TMPDIR','SYSTEMROOT','SystemRoot','USERPROFILE','LD_LIBRARY_PATH','CUDA_VISIBLE_DEVICES']
  const p=spawn(exe,args,{env:Object.fromEntries(kept.filter(k=>env[k]).map(k=>[k,env[k]]))})
  p.stdin.on('error',()=>{});p.stdin.write(enc(src)+'\n'+JSON.stringify(data)+'\n');if(!keepStdin)p.stdin.end();return p
}
function execute(profile,data,notify,onProcess){
  return new Promise((resolve,reject)=>{
    let p=launch(profile,data,worker,true),err='',seen=false,settled=false
    onProcess?.(p)
    p.on('error',reject)
    p.stderr.on('data',x=>err=(err+x).slice(-1800))
    createInterface({input:p.stdout}).on('line',line=>{
      try{let e=JSON.parse(line);if(e.event==='done'||(data.mode==='check'&&e.event==='preflight'))seen=true;notify(e)}
      catch(ex){err=String(ex)}
    })
    p.on('close',(code,signal)=>{
      if(settled)return;settled=true
      // A run that emits a terminal done event has a recorded outcome even when a node failed or was cancelled.
      if(seen&&(code===0||data.mode==='run'))resolve()
      else reject(Error(err||'任务未完成'+(signal?'（'+signal+'）':'')+'，请检查节点与执行环境'))
    })
  })
}
async function ask(prompt,g){
  assert(env.HELIX_API_KEY,'未设置 HELIX_API_KEY，可在 Harness 对话中调用 helix_propose')
  let r=await fetch('https://api.deepseek.com/chat/completions',{method:'POST',redirect:'error',signal:AbortSignal.timeout(120000),
    headers:{Authorization:'Bearer '+env.HELIX_API_KEY,'Content-Type':'application/json'},
    body:JSON.stringify({model:env.HELIX_MODEL||'deepseek-flash',response_format:{type:'json_object'},max_tokens:6000,
      messages:[{role:'system',content:JSON.stringify(context(g))},{role:'user',content:prompt}]})})
  assert(r.ok,'模型接口返回 HTTP '+r.status+'，请核对模型、余额与密钥')
  let txt=(await r.json()).choices?.[0]?.message?.content?.trim()
  assert(txt,'模型返回空内容，请缩短需求后重试')
  return JSON.parse(txt)
}
export function start(options={}){
  const config=options.config||readJson('config.json')
  const port=Number(options.port||env.HELIX_PORT||config.port)
  const home=options.home||env.HELIX_HOME||join(homedir(),'.helixflow')
  const privateFile=options.plugin && process.platform==='win32' && env.LOCALAPPDATA && join(env.LOCALAPPDATA,'HelixFlowPrivate','token.txt')
  const token=options.token||env.HELIX_TOKEN||(privateFile ? read(privateFile,'utf8').trim() : randomBytes(24).toString('hex'))
  assert(token.length>=20,'HELIX_TOKEN 最少 20 字符')
  mkdirSync(home,{recursive:true,mode:0o700})
  const db=join(home,'studio.json')
  let state=existsSync(db)?JSON.parse(read(db,'utf8')):{graph:templates[0],history:[],runs:[],proposal:null}
  if(!Array.isArray(state.library))state.library=[]
  const persist=()=>{write(db+'.tmp',JSON.stringify(state),{mode:0o600});renameSync(db+'.tmp',db)}
  for(const r of state.runs)if(r.status==='running'){r.status='unknown';r.error='服务曾重启，先检查计算端目录再决定是否重跑'}
  persist()
  const rev=()=>digest(state.graph)
  const authrev=b=>assert(b.rev===rev(),'已保存版本发生变化，请先导出本地编辑，再刷新页面')
  const current=()=>({rev:rev(),...context(state.graph)})
  const checklist=(v,name)=>{assert(v===undefined||Array.isArray(v)&&v.length<=8&&v.every(x=>typeof x==='string'&&x.trim()&&x.length<=600),'提案的 '+name+' 最多 8 条且每条不超过 600 字');return v?v.map(x=>x.trim()):[]}
  function propose(v,base){
    assert(base===rev(),'提案基于旧版，请重新读取画板')
    assert(typeof v.reason==='string'&&v.reason.trim()&&v.reason.length<=4000,'请给出改动说明')
    const assumptions=checklist(v.assumptions,'assumptions'),questions=checklist(v.questions,'questions')
    let result={reason:v.reason.trim(),assumptions,questions}
    if(v.graph==null||!questions.length&&v.graph===undefined)return result
    if(!v.graph)return result
    validate(v.graph);assert(!state.proposal,'画板已有待审提案，请先处理')
    state.proposal={id:randomUUID(),base,graph:v.graph,...result};persist()
    return {id:state.proposal.id,...result,staged:true}
  }
  const summary=()=>state.runs.slice(0,15).map(({id,status,at,profile,graph,path,error,nodes,rev,cancelRequested,control,finishedAt})=>({id,status,at,finishedAt,profile,name:graph.name,path,error,rev,cancelRequested,paused:!!control?.paused,steps:Object.fromEntries(Object.entries(nodes).map(([k,v])=>[k,v.status]))}))
  const profiles=Object.fromEntries(Object.entries(config.profiles).map(([id,p])=>[id,{label:p.label,remote:!!p.ssh,has:Object.keys(p.files||{}),parallel:p.parallel||1,timeout:p.timeout||3600,python:p.python||'python3'}]))
  const profile=id=>{assert(Object.hasOwn(profiles,id),'未知执行端');return config.profiles[id]}
  const tickets=new Map()
  const live=new Map()
  const save=g=>{validate(g,true);if(digest(g)!==rev()){state.history.unshift({at:new Date().toISOString(),graph:state.graph});state.history.length=Math.min(30,state.history.length);state.graph=g}persist();return {rev:rev()}}
  const send=(id,command)=>{
    const child=live.get(id)?.proc
    assert(child&&child.stdout&&child.exitCode===null&&child.signalCode===null&&child.stdin?.writable,'任务已结束或不在当前执行器进程中')
    child.stdin.write(JSON.stringify(command)+'\n')
    return {id}
  }
  async function api(path,b){
    switch(path){
    case 'init':return {graph:state.graph,rev:rev(),profiles,...catalog(),templates,library:state.library,ai:!!env.HELIX_API_KEY,plugin:!!options.plugin}
    case 'poll':return {rev:rev(),proposal:state.proposal,runs:summary()}
    case 'validate':return validate(b.graph,true)
    case 'history':return state.history
    case 'save':authrev(b);return save(b.graph)
    case 'templateSave':{
      assert(state.library.length<100,'模板库已满（最多 100 个），请先删除不用的版本')
      const pack=parsePack(b.pack),at=new Date().toISOString()
      const entry={id:'tpl_'+randomUUID(),...pack,createdAt:at,updatedAt:at}
      state.library.unshift(entry);persist();return {id:entry.id,library:state.library}
    }
    case 'templateDelete':{
      assert(typeof b.id==='string'&&/^tpl_[a-f0-9-]{36}$/.test(b.id),'模板 ID 无效')
      const n=state.library.length;state.library=state.library.filter(v=>v.id!==b.id)
      assert(state.library.length<n,'模板不存在或已删除');persist();return {library:state.library}
    }
    case 'ai':authrev(b);assert(typeof b.prompt==='string'&&b.prompt.trim()&&b.prompt.length<6001,'需求为 1–6000 字');return propose(await (options.ask||ask)(b.prompt,state.graph),b.rev)
    case 'paste':authrev(b);return propose(b.proposal,b.rev)
    case 'dismiss':assert(state.proposal?.id===b.id,'提案已更新');state.proposal=null;persist();return {}
    case 'accept':{
      authrev(b);let v=state.proposal;assert(v&&v.id===b.id&&v.base===rev(),'提案已过期，请重新生成')
      validate(v.graph);state.proposal=null;return {...save(v.graph),graph:v.graph}
    }
    case 'check':{
      authrev(b);let p=profile(b.profile),job={...jobFor(state.graph,p,'check','preview'),engine},info
      await execute(p,job,e=>{info=e}).catch(err=>{throw Error(info?.errors?.join('；')||info?.error||err.message)})
      authrev(b)
      const ticket=randomUUID();tickets.set(ticket,{rev:b.rev,profile:b.profile,until:Date.now()+180000})
      for(let [k,v] of tickets)if(v.until<Date.now())tickets.delete(k)
      return {ticket,...info,parallel:p.parallel,plan:job.jobs.map(j=>({id:j.id,command:j.argv||['内置',j.builtin],inputs:j.inputs,outputs:j.outputs,params:j.params,dataset:j.source?.path||(j.source?'内置示例':undefined)}))}
    }
    case 'run':{
      authrev(b);const t=tickets.get(b.ticket);tickets.delete(b.ticket)
      assert(t&&t.profile===b.profile&&t.rev===rev()&&t.until>Date.now()&&b.confirm===true,'请重新预检并确认运行')
      assert(!state.runs.some(r=>r.status==='running'),'已有任务在运行')
      let source
      if(b.resumeFrom!==undefined){
        source=state.runs.find(x=>x.id===b.resumeFrom)
        assert(source&&source.profile===b.profile&&source.path,'只能从同一执行端的已有运行记录恢复；节点是否复用由输入内容哈希决定')
      }
      const p=profile(b.profile),id='run_'+Date.now()+'_'+randomBytes(3).toString('hex')
      const job={...jobFor(state.graph,p,'run',id),engine}
      if(source)job.resume=source.path
      const r={id,graph:state.graph,rev:rev(),at:new Date().toISOString(),profile:b.profile,nodes:{},status:'running',control:{paused:false},resumeFrom:source?.id}
      state.runs.unshift(r);state.runs=state.runs.slice(0,50);persist()
      execute(p,job,e=>{
        if(e.event==='start')r.path=e.path
        if(e.event==='resources'){
          r.resources=e
          r.resourceLog=[...(r.resourceLog||[]),{ts:e.ts,elapsed:e.elapsed,cpuPercent:e.cpuPercent,memoryPercent:e.memoryPercent,workerRSSMB:e.workerRSSMB,workerCPUPercent:e.workerCPUPercent,diskFreeGB:e.diskFreeGB}].slice(-180)
        }
        if(e.event==='node')r.nodes[e.id]={...(r.nodes[e.id]||{}),...e}
        if(e.event==='preflight')r.preflight=e
        if(e.event==='error'){r.error=e.error;r.failed=e}
        if(e.event==='control')r.control.paused=!!e.paused
        if(e.event==='done')r.outcome=e.state
        persist()
      },proc=>live.set(id,{proc,r})).then(()=>{
        const steps=Object.entries(r.nodes)
        const bad=steps.find(([,v])=>v.status!=='ok')
        r.status=bad?(r.cancelRequested?'cancelled':'failed'):'ok'
        if(bad&&!r.error)r.error=bad[1].error||'节点 '+bad[0]+' 未完成'
      }).catch(err=>{
        r.status=r.cancelRequested?'cancelled':'failed'
        r.error=r.error||r.preflight?.errors?.join('；')||err.message
      }).finally(()=>{r.finishedAt=new Date().toISOString();r.control.paused=false;live.delete(id);persist()})
      return {id}
    }
    case 'pause':{
      assert(typeof b.id==='string'&&typeof b.paused==='boolean','缺少暂停状态')
      const r=state.runs.find(x=>x.id===b.id);assert(r,'不存在此运行')
      send(b.id,{pause:b.paused});r.control.paused=b.paused;persist();return {id:b.id,paused:r.control.paused}
    }
    case 'cancel':{
      const r=state.runs.find(x=>x.id===b.id);assert(r,'不存在此运行')
      if(r.cancelRequested)return {id:b.id,cancelling:true}
      send(b.id,{cancel:true});r.cancelRequested=true;persist();return {id:b.id,cancelling:true}
    }
    case 'result':{
      const r=state.runs.find(x=>x.id===b.id);assert(r,'不存在此运行');return r
    }
    case 'file':{
      const r=state.runs.find(x=>x.id===b.id)
      const file=r?.nodes[b.node]?.files?.find(x=>x.port===b.port)
      assert(file&&file.bytes<=5*1024*1024&&r.graph.nodes.find(n=>n.id===b.node)?.tool!=='source','只能取回 ≤5 MiB 的节点产物，不含原始输入')
      let p=launch(profile(r.profile),file,`import sys,json,base64,hashlib,os
f=json.load(sys.stdin)
if os.path.islink(f['path']):sys.exit(2)
with open(f['path'],'rb') as h:data=h.read(5242881)
if hashlib.sha256(data).hexdigest()!=f['sha256']:sys.exit(2)
print(base64.b64encode(data).decode())`)
      let data='';p.stdout.on('data',x=>data+=x);p.stderr.resume()
      await new Promise((ok,no)=>{p.on('error',no);p.on('close',c=>c?no(Error('文件不可读或校验不符')):ok())})
      return {data:data.trim(),name:file.path.split('/').at(-1)}
    }
    default:throw Error('未知请求')
    }
  }
  const server=http.createServer(async(req,res)=>{
    res.setHeader('Cache-Control','no-store');res.setHeader('X-Content-Type-Options','nosniff')
    res.setHeader('Referrer-Policy','no-referrer')
    res.setHeader('Content-Security-Policy',"default-src 'self';style-src 'self' 'unsafe-inline';img-src 'self' data:;object-src 'none';base-uri 'none';frame-ancestors 'none'")
    try{
      assert(['127.0.0.1:'+port,'localhost:'+port].includes(req.headers.host),'Host 不匹配')
      if(req.method==='GET'&&['/','/app.js','/style.css'].includes(req.url)){
        let f=req.url==='/'?'/index.html':req.url
        res.setHeader('Content-Type',(f.endsWith('css')?'text/css':f.endsWith('js')?'text/javascript':'text/html')+'; charset=utf-8')
        return res.end(read(new URL('./web'+f,import.meta.url)))
      }
      res.setHeader('Content-Type','application/json')
      if(req.method!=='POST'||!req.url.startsWith('/api/')||req.headers.authorization!=='Bearer '+token||(req.headers.origin&&req.headers.origin!=='http://'+req.headers.host)){
        res.statusCode=403;return res.end(JSON.stringify({error:'访问码不匹配，请使用启动终端的画板链接'}))
      }
      let text='';req.setEncoding('utf8')
      for await(let c of req){text+=c;assert(text.length<=250000,'请求过大')}
      res.end(JSON.stringify(await api(req.url.slice(5),JSON.parse(text))))
    }catch(e){res.statusCode=400;res.end(JSON.stringify({error:e.message}))}
  })
  server.on('error',e=>console.error('[HelixFlow] '+e.message))
  const url='http://127.0.0.1:'+port+'/'
  server.listen(port,'127.0.0.1',()=>console.log(privateFile ? '[HelixFlow] '+url : '[HelixFlow] 私人画板链接，请勿分享 '+url+'#'+encodeURIComponent(token)))
  return {server,current,propose,summary,url,api,close:()=>server.close()}
}
if(process.argv[1]&&pathToFileURL(resolve(process.argv[1])).href===import.meta.url)start()
