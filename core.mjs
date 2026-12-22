import {readFileSync} from 'node:fs'
import {createHash} from 'node:crypto'
export const readJson=f=>JSON.parse(readFileSync(new URL(f,import.meta.url),'utf8'))
export const {tools,datasets}=readJson('registry.json')
export const templates=readJson('templates.json')
export const digest=data=>createHash('sha256').update(JSON.stringify(data)).digest('hex')
export const PACK_SCHEMA='helixflow.template/v1'
const safe=/^[A-Za-z][A-Za-z0-9_]{0,39}$/
const check=(x,m)=>{if(!x)throw Error(m)}
const obj=x=>x&&typeof x==='object'&&!Array.isArray(x)
const keys=(x,allowed)=>check(obj(x)&&Object.keys(x).every(k=>allowed.includes(k)),'未知字段，仅允许 '+allowed.join(', '))
for(const [id,d] of Object.entries(datasets))check(safe.test(id)&&safe.test(d.type)&&typeof d.title==='string','数据登记错误 '+id)
for(const [id,t] of Object.entries(tools)){
  check(safe.test(id)&&[...Object.keys(t.inputs),...Object.keys(t.outputs),...Object.keys(t.params||{})].every(k=>safe.test(k)),id+' 登记名有误')
  check(t.builtin||Array.isArray(t.argv)&&t.argv.length&&t.argv.every(v=>typeof v==='string'),id+' 无执行方式')
  check(!t.stdout||Object.hasOwn(t.outputs,t.stdout),'stdout 端口不存在')
  if(t.argv){
    check(!/[{}]/.test(t.argv[0]),'程序路径必须固定')
    for(let s of t.argv){
      const cleaned=s.replace(/\{(param|in|out)\.(\w+)\}/g,(_,kind,k)=>{
        let fields={param:t.params||{},in:t.inputs,out:t.outputs}
        check(Object.hasOwn(fields[kind],k),id+' 占位符错误 '+k);return ''
      })
      check(!/[{}]/.test(cleaned),'参数模板无效 '+id)
    }
  }
  for(const v of Object.values(t.outputs))check(safe.test(v),'输出类型无效')
}
export function validate(g,loose=false){
  keys(g,['name','nodes'])
  check(typeof g.name==='string'&&g.name.trim()&&g.name.length<=90,'流程名称长度 1–90')
  check(Array.isArray(g.nodes)&&g.nodes.length<=80&&(loose||g.nodes.length),'需要 1–80 个节点')
  const nodes=new Map(),errors=[],order=[],levels={},active=new Set()
  for(const n of g.nodes){
    keys(n,['id','tool','title','x','y','dataset','inputs','params'])
    check(typeof n.id==='string'&&safe.test(n.id)&&!Object.hasOwn(Object.prototype,n.id)&&!nodes.has(n.id),'ID 不合规或重复 '+n.id)
    check(typeof n.tool==='string'&&Object.hasOwn(tools,n.tool),'未登记工具 '+n.tool)
    check(n.title===undefined||typeof n.title==='string'&&n.title.length<=64,'标题过长')
    for(const k of ['x','y']) check(n[k]===undefined||Number.isFinite(n[k])&&Math.abs(n[k])<=50000,'坐标越界')
    if(n.tool==='source')check(typeof n.dataset==='string'&&Object.hasOwn(datasets,n.dataset),'未登记数据 '+n.dataset)
    else check(!n.dataset,'仅输入节点可选数据')
    let t=tools[n.tool]
    keys(n.inputs===undefined?{}:n.inputs,Object.keys(t.inputs));keys(n.params===undefined?{}:n.params,Object.keys(t.params||{}))
    for(let [k,s] of Object.entries(t.params||{})){
      const v=Object.hasOwn(n.params||{},k)?n.params[k]:s.default
      if(s.choices)check(s.choices.includes(v),n.id+' 参数选项无效 '+k)
      else if(s.kind)check(typeof v==='string'&&v.length>=(s.minLength||1)&&v.length<=(s.maxLength||400)&&!/[\0\r\n]/.test(v)&&(!s.kind.includes('path')||!v.startsWith('-'))&&(!s.kind.includes('command')||/^[A-Za-z0-9_./+-]+$/.test(v)),n.id+' 参数字符串无效 '+k)
      else if(s.checkbox)check(typeof v==='boolean',n.id+' 参数须为布尔值 '+k)
      else check((s.decimal?Number.isFinite(v):Number.isSafeInteger(v))&&v>=s.min&&v<=s.max,n.id+' 参数超范围 '+k)
    }
    nodes.set(n.id,n)
  }
  function visit(n){
    if(Object.hasOwn(levels,n.id))return levels[n.id]
    check(!active.has(n.id),'有环路，涉及 '+n.id);active.add(n.id)
    let level=0
    for(let [port,typ] of Object.entries(tools[n.tool].inputs)){
      let link=n.inputs?.[port]
      if(link===undefined){errors.push(n.id+' 缺少输入 '+port);continue}
      check(typeof link==='string'&&link.split('.').length===2,'连接格式需为 id.port')
      let [id,p]=link.split('.'),a=nodes.get(id)
      check(a&&Object.hasOwn(tools[a.tool].outputs,p),'无效上游 '+link)
      let out=a.tool==='source'?datasets[a.dataset].type:tools[a.tool].outputs[p]
      check(typ==='*'||out===typ,n.id+'.'+port+' 需要 '+typ+'，收到 '+out)
      level=Math.max(level,visit(a)+1)
    }
    active.delete(n.id);levels[n.id]=level;order.push(n.id);return level
  }
  g.nodes.forEach(visit)
  if(!loose)check(!errors.length,errors.join('；'))
  return {order,levels,errors}
}
export function catalog(){
  return {tools:Object.fromEntries(Object.entries(tools).map(([id,{title,inputs,outputs,params,desc,cat}])=>[id,{title,desc,cat,inputs,outputs,params}])),datasets:Object.fromEntries(Object.entries(datasets).map(([id,{title,type}])=>[id,{title,type,example:datasets[id].sample!==undefined}]))}
}
export const brief='你是科学工作流编辑助手。只能用登记的工具和数据 ID，返回一个 json 对象 {"reason":"中文改动说明与局限","assumptions":["采用的推荐值及依据"],"questions":["需要用户确认的问题"],"graph":{"name":"流程名","nodes":[{"id":"a","tool":"source","dataset":"rna"},{"id":"b","tool":"scale","inputs":{"table":"a.file"},"params":{"method":"rank"}}]}}。每个输入端口必须绑定到上游 id.输出端口。source 输出 file 类型由 dataset 给定。* 可接任意文件。图必须无环，ID 用字母开头的 ASCII 字母数字下划线，最多40字符。保留未要求修改的逻辑和 ID，返回完整图，省略坐标，禁止生成命令、脚本、路径。仅给出建议，不声称已执行。参数或数据条件不明确时先解释含义、推荐值与理由；会实质改变分析结论、输入格式或资源规模的未知条件不要自行假设，返回 graph:null、空 assumptions 和 questions（最多8条）等待用户回答。其余可安全采用登记默认值的设置只列入 assumptions，不得声称已验证或已运行。工具不足则返回 {"reason":"需登记的工具或数据","graph":null}。'
export function context(g){
  return {instructions:brief,...catalog(),current:{name:g.name,nodes:g.nodes.map(({x,y,...n})=>n)}}
}
const packMeta=(v,base={})=>{
  const out={name:v.name??base.name,description:v.description??base.description??'',version:v.version??base.version??'1.0.0'}
  check(typeof out.name==='string'&&out.name.trim()&&out.name.length<=90,'模板名称长度 1–90')
  check(typeof out.description==='string'&&out.description.length<=600,'模板说明最多 600 字')
  check(typeof out.version==='string'&&/^[A-Za-z0-9][A-Za-z0-9._+-]{0,39}$/.test(out.version),'版本号需为 1–40 位字母、数字或 . _ + -')
  out.name=out.name.trim()
  return out
}
// A shareable pack contains the declarative graph only; datasets, review records and run outputs stay local.
export function makePack(graph,meta={}){
  keys(meta,['name','description','version']);validate(graph)
  return {schema:PACK_SCHEMA,...packMeta(meta,{name:graph.name}),graph:structuredClone(graph)}
}
export function parsePack(value){
  keys(value,['schema','name','description','version','graph'])
  check(value.schema===PACK_SCHEMA,'不是 HelixFlow 模板包（需要 schema '+PACK_SCHEMA+'）')
  const meta=packMeta(value);validate(value.graph)
  return {...meta,graph:structuredClone(value.graph)}
}
export function jobFor(graph,profile,mode,id){
  const {order}=validate(graph)
  const jobs=order.map(nid=>{
    let n=graph.nodes.find(x=>x.id===nid),t=tools[n.tool],data=datasets[n.dataset]
    let params=Object.fromEntries(Object.entries(t.params||{}).map(([k,s])=>[k,n.params?.[k]??s.default]))
    let outputs=Object.fromEntries(Object.entries(t.outputs).map(([k,v])=>[k,k+'.'+({table:'tsv',pairs:'tsv',hits:'tsv',text:'txt'}[v==='dynamic'?data.type:v]||(v==='dynamic'?data.type:v))]))
    for(const file of Object.values(outputs))check(/^[A-Za-z0-9_]+\.[A-Za-z0-9_]+$/.test(file),'无效文件扩展')
    let argv=t.argv?.slice()
    if(argv&&profile.executables?.[n.tool])argv[0]=profile.executables[n.tool]
    if(argv)argv=argv.map(s=>s.replace(/\{param\.(\w+)\}/g,(_,k)=>{check(Object.hasOwn(params,k),'未知参数');return String(params[k])}))
    return {id:n.id,tool:n.tool,builtin:t.builtin,inputs:n.inputs||{},params,outputs,argv,stdout:t.stdout,allowEmpty:t.allowEmpty||[],source:n.tool==='source'?{path:profile.files?.[n.dataset],sample:data.sample}:undefined}
  })
  return {mode,id,root:profile.root,parallel:profile.parallel||1,timeout:profile.timeout||3600,jobs}
}
