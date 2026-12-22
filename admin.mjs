import {readFileSync, writeFileSync, renameSync, copyFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
import {dirname} from 'node:path'
import {validate,templates} from './core.mjs'
process.chdir(dirname(fileURLToPath(import.meta.url)))
const load=f=>JSON.parse(readFileSync(f,'utf8'))
const config=load('config.json'),reg=load('registry.json')
const [op,p,id,path,kind,title]=process.argv.slice(2)
const ok=(v,s)=>{if(!v)throw Error(s)}
function save(f,o){
  copyFileSync(f,f+'.bak-'+Date.now())
  writeFileSync(f+'.new',JSON.stringify(o,null,2)+'\n',{mode:0o600})
  renameSync(f+'.new',f)
}
function valid(k){return /^[A-Za-z][A-Za-z0-9_]{0,39}$/.test(k)&&!Object.hasOwn(Object.prototype,k)}
if(op==='check'){
 for(const [key,v] of Object.entries(config.profiles)){
   ok(valid(key)&&v.root&&Number.isInteger(v.parallel)&&v.parallel>0&&v.parallel<=64&&v.timeout>0,key+' 执行配置有误')
   console.log(key,v.label,v.ssh||'local',v.root)
 }
 templates.forEach(g=>console.log(g.name,validate(g).order.join(' → ')))
 console.log(Object.keys(reg.tools).length+' 个工具，'+Object.keys(reg.datasets).length+' 个数据入口。这里只做定义检查，计算端预检请在画板中进行。')
}else if(op==='ssh'){
 ok(valid(p)&&!Object.hasOwn(config.profiles,p)&&/^[a-zA-Z0-9_][a-zA-Z0-9_.-]*$/.test(id)&&path?.startsWith('/'),'主机 ID 重复或参数错误')
 config.profiles[p]={label:p+' · SSH',ssh:id,root:path,python:'python3',parallel:2,timeout:3600,files:{},executables:{}}
 save('config.json',config)
}else if(op==='bind'||op==='exec'){
 ok(Object.hasOwn(config.profiles,p)&&valid(id)&&path?.startsWith('/'),'主机、ID 或绝对路径有误')
 const prof=config.profiles[p]
 if(op==='bind'){
  if(!Object.hasOwn(reg.datasets,id)){
    ok(valid(kind)&&title,'新数据请指定类型和标题')
    reg.datasets[id]={type:kind,title};save('registry.json',reg)
  }
  ;(prof.files??={})[id]=path
 }else{
   ok(reg.tools[id]?.argv,'只可绑定外部工具');(prof.executables??={})[id]=path
 }
 save('config.json',config)
}else{
 console.log('node admin.mjs check | ssh PROFILE SSH_ALIAS /run/root | bind PROFILE DATA_ID /file [TYPE TITLE] | exec PROFILE TOOL_ID /executable')
}
if(['ssh','bind','exec'].includes(op))console.log('已更新。请用 node admin.mjs check 检查并重启服务。')
