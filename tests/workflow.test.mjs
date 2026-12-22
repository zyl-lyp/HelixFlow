import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {validate,templates} from '../core.mjs'
import {start} from '../server.mjs'
test('templates, typed connections, cycles, injection, parameters',()=>{
 for(let g of templates)assert.equal(validate(g).order.length,g.nodes.length)
 for(let [k,v] of [['tool','not_registered'],['shell','forbidden'],['id','../bad'],['params',{foo:1}]]){
 let g=structuredClone(templates[0]);g.nodes[1][k]=v;assert.throws(()=>validate(g))}
 let g=structuredClone(templates[0]);g.nodes[2].inputs.table='norm1.table';assert.throws(()=>validate(g),/环路/)
 g.nodes[2].inputs.table='match.pairs';assert.throws(()=>validate(g),/需要 table/)
 g.nodes[2].inputs={};assert.throws(()=>validate(g),/缺少输入/)
})
test('end-to-end preflight, run, graph change, rejection, failures, export and history',async t=>{
 const home=mkdtempSync(join(tmpdir(),'helix-test-')),port=19834,token='isolated-test-token-local-00000'
 const profile={root:join(home,'runs'),python:'python3',parallel:2,timeout:30}
 if(process.env.TEST_SSH)profile.ssh=process.env.TEST_SSH
 const srv=start({home,port,token,config:{profiles:{test:profile}},ask:async()=>({reason:'mock proposal',graph:templates[1]})})
 t.after(()=>{srv.close();rmSync(home,{recursive:true,force:true})})
 const raw=(path,data={},bearer=token)=>fetch('http://127.0.0.1:'+port+'/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+bearer},body:JSON.stringify(data)})
 async function call(path,data={}){const r=await raw(path,data),out=await r.json();if(!r.ok)throw Error(out.error);return out}
 assert.equal((await raw('init',{},'bad')).status,403)
 let {graph,rev}=await call('init')
 assert.deepEqual(graph,templates[0])
 await assert.rejects(call('run',{rev,profile:'test',confirm:true}))
 async function run(){
   let a={rev,profile:'test'}
   let check=await call('check',a)
   const b={...a,ticket:check.ticket,confirm:true}
   let {id}=await call('run',b)
   await assert.rejects(call('run',b))
   for(let j=0;j<200;j++){
    let r=await call('result',{id});if(r.status!=='running')return r
    await new Promise(ok=>setTimeout(ok,80))
   }
   throw Error('timeout')
 }
 let r=await run()
 assert.equal(r.status,'ok',JSON.stringify(r))
 assert.equal(Object.keys(r.nodes).length,8)
 let file=await call('file',{id:r.id,node:'out',port:'report'})
 let report=Buffer.from(file.data,'base64').toString()
 console.log(report.slice(0,100))
 assert.match(report,/n = 5/)
 assert.match(report,/仅右侧 1/)
 await assert.rejects(call('file',{id:r.id,node:'rna',port:'file'}))
 const prop=await call('ai',{rev,prompt:'test'})
 assert.equal((await call('init')).rev,rev)
 await assert.rejects(call('accept',{rev:'stale',id:prop.id}))
 rev=(await call('accept',{rev,id:prop.id})).rev
 let r2=await run()
 assert.equal(r2.status,'ok',JSON.stringify(r2));assert.match(readFileSync(r2.nodes.review.files[0].path,'utf8'),/^>v1/)
 graph.nodes.find(n=>n.id==='match').params={minPairs:50}
 rev=(await call('save',{rev,graph})).rev
 let bad=await run();assert.equal(bad.nodes.match.status,'failed');assert.equal(bad.nodes.out.status,'blocked')
 assert.match(bad.nodes.match.error,/共有样本/)
 assert.equal((await call('history')).length,2)
 rev=(await call('save',{rev,graph:templates[3]})).rev
 await assert.rejects(call('check',{rev,profile:'test'}),/登记/)
})
