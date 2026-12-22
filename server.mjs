import http from 'node:http'
import {readFileSync as read,writeFileSync as write,renameSync,mkdirSync,existsSync} from 'node:fs'
import {randomBytes,randomUUID} from 'node:crypto'
import {homedir} from 'node:os'
import {join,resolve} from 'node:path'
import {pathToFileURL} from 'node:url'
import {spawn} from 'node:child_process'
import {createInterface} from 'node:readline'
import {readJson,validate,jobFor,catalog,templates,digest,context} from './core.mjs'
const worker=read(new URL('./worker.py',import.meta.url),'utf8')
const enc=x=>Buffer.from(x).toString('base64')
const assert=(b,msg)=>{if(!b)throw Error(msg)}
const env=process.env
export function launch(profile,data,src=worker){
  const py=profile.python||'python3'
  assert(/^[a-zA-Z0-9_./+-]+$/.test(py)&&!py.startsWith('-'),'Python 路径非法')
  let args=['-I','-u','-c',src],exe=py
  if(profile.ssh){
    assert(/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(profile.ssh),'仅允许 SSH Host 别名')
    args=['-T','-o','BatchMode=yes','-o','StrictHostKeyChecking=yes','-o','ConnectTimeout=12','-o','ClearAllForwardings=yes',profile.ssh,py+' -I -u -c "import base64;exec(base64.b64decode(\''+enc(src)+'\'))"']
    exe='ssh'
  }
  const kept=['PATH','HOME','USER','LANG','SSH_AUTH_SOCK','TMPDIR','SYSTEMROOT','SystemRoot','USERPROFILE','LD_LIBRARY_PATH','CUDA_VISIBLE_DEVICES']
  const p=spawn(exe,args,{env:Object.fromEntries(kept.filter(k=>env[k]).map(k=>[k,env[k]]))})
  p.stdin.on('error',()=>{});p.stdin.end(JSON.stringify(data));return p
}
function execute(profile,data,notify){
  return new Promise((resolve,reject)=>{
    let p=launch(profile,data),err='',seen=false
    p.on('error',reject)
    p.stderr.on('data',x=>err=(err+x).slice(-1800))
    createInterface({input:p.stdout}).on('line',line=>{
      try{let e=JSON.parse(line);if(e.event==='done'||(data.mode==='check'&&e.event==='preflight'))seen=true;notify(e)}
      catch(ex){err=String(ex)}
    })
    p.on('close',code=>code===0&&seen?resolve():reject(Error(err||'任务未完成，请检查节点与执行环境')))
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
  const persist=()=>{write(db+'.tmp',JSON.stringify(state),{mode:0o600});renameSync(db+'.tmp',db)}
  for(const r of state.runs)if(r.status==='running'){r.status='unknown';r.error='服务曾重启，先检查计算端目录再决定是否重跑'}
  const rev=()=>digest(state.graph)
  const authrev=b=>assert(b.rev===rev(),'已保存版本发生变化，请先导出本地编辑，再刷新页面')
  const current=()=>({rev:rev(),...context(state.graph)})
  function propose(v,base){
    assert(base===rev(),'提案基于旧版，请重新读取画板')
    assert(typeof v.reason==='string'&&v.reason.trim()&&v.reason.length<=4000,'请给出改动说明')
    if(!v.graph)return {reason:v.reason}
    validate(v.graph);assert(!state.proposal,'画板已有待审提案，请先处理')
    state.proposal={id:randomUUID(),base,graph:v.graph,reason:v.reason};persist()
    return {id:state.proposal.id,reason:v.reason,staged:true}
  }
  const summary=()=>state.runs.slice(0,15).map(({id,status,at,profile,graph,path,error,nodes,rev})=>({id,status,at,profile,name:graph.name,path,error,rev,steps:Object.fromEntries(Object.entries(nodes).map(([k,v])=>[k,v.status]))}))
  const profiles=Object.fromEntries(Object.entries(config.profiles).map(([id,p])=>[id,{label:p.label,remote:!!p.ssh,has:Object.keys(p.files||{})}]))
  const profile=id=>{assert(Object.hasOwn(profiles,id),'未知执行端');return config.profiles[id]}
  const tickets=new Map()
  const save=g=>{validate(g,true);if(digest(g)!==rev()){state.history.unshift({at:new Date().toISOString(),graph:state.graph});state.history.length=Math.min(30,state.history.length);state.graph=g}persist();return {rev:rev()}}
  async function api(path,b){
    switch(path){
    case 'init':return {graph:state.graph,rev:rev(),profiles,...catalog(),templates,ai:!!env.HELIX_API_KEY,plugin:!!options.plugin}
    case 'poll':return {rev:rev(),proposal:state.proposal,runs:summary()}
    case 'validate':return validate(b.graph,true)
    case 'history':return state.history
    case 'save':authrev(b);return save(b.graph)
    case 'ai':authrev(b);assert(typeof b.prompt==='string'&&b.prompt.trim()&&b.prompt.length<6001,'需求为 1–6000 字');return propose(await (options.ask||ask)(b.prompt,state.graph),b.rev)
    case 'paste':authrev(b);return propose(b.proposal,b.rev)
    case 'dismiss':assert(state.proposal?.id===b.id,'提案已更新');state.proposal=null;persist();return {}
    case 'accept':{
      authrev(b);let v=state.proposal;assert(v&&v.id===b.id&&v.base===rev(),'提案已过期，请重新生成')
      validate(v.graph);state.proposal=null;return {...save(v.graph),graph:v.graph}
    }
    case 'check':{
      authrev(b);let p=profile(b.profile),job=jobFor(state.graph,p,'check','preview'),info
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
      const p=profile(b.profile),id='run_'+Date.now()+'_'+randomBytes(3).toString('hex')
      const job=jobFor(state.graph,p,'run',id)
      const r={id,graph:state.graph,rev:rev(),at:new Date().toISOString(),profile:b.profile,nodes:{},status:'running'}
      state.runs.unshift(r);state.runs=state.runs.slice(0,50);persist()
      execute(p,job,e=>{
        if(e.event==='start')r.path=e.path
        if(e.event==='node')r.nodes[e.id]=e
        if(e.event==='preflight')r.preflight=e
        if(e.event==='error')r.error=e.error
        persist()
      }).then(()=>{r.status='ok'}).catch(err=>{r.status='failed';r.error=r.error||r.preflight?.errors?.join('；')||err.message}).finally(persist)
      return {id}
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
