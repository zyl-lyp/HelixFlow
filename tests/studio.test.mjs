import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {validate,templates,makePack,parsePack} from '../core.mjs'
import {start} from '../server.mjs'

const sleep=ms=>new Promise(ok=>setTimeout(ok,ms))

test('template versions, approval notes, resume reuse and execution controls',async t=>{
  const home=mkdtempSync(join(tmpdir(),'helix-studio-')),port=19847,token='studio-test-token-local-000000000'
  const root=join(home,'runs'),py=process.env.HELIX_TEST_PYTHON||'python'
  const script=join(home,'slow-seqkit.cmd')
  writeFileSync(script,['@echo off','"'+py+'" -c "import sys,time;time.sleep(1.6);open(sys.argv[1],\'w\').write(\'>a\\nAAA\\n\')" "%~4"'].join('\r\n')+'\r\n')
  const profile={root,python:'python3',parallel:2,timeout:30}
  // A test-only executable exercises cooperative pause and process-tree cancel.
  const slow={...profile,root:join(home,'slow-runs'),executables:{seqkit:script}}
  const srv=start({home,port,token,config:{profiles:{test:profile,slow}},ask:async()=>({reason:'采用登记默认值并保留需确认条件',assumptions:['minPairs=4 是登记默认值，仅拟采用'],questions:['是否需要先做对数转换？'],graph:templates[0]})})
  t.after(()=>{srv.close();rmSync(home,{recursive:true,force:true})})
  async function call(path,data={}){
    const r=await fetch('http://127.0.0.1:'+port+'/api/'+path,{method:'POST',headers:{Authorization:'Bearer '+token},body:JSON.stringify(data)}),out=await r.json()
    if(!r.ok)throw Error(out.error)
    return out
  }
  let {graph,rev,library}=await call('init')
  assert.deepEqual(library,[])
  const initProfiles=(await call('init')).profiles
  assert.equal(initProfiles.test.parallel,2)
  assert.equal(initProfiles.test.timeout,30)
  assert.equal(initProfiles.test.python,'python3')

  // Shareable packages contain declarative graph + version metadata only.
  const pack=makePack(templates[0],{name:'可复用配对分析',version:'1.2.0',description:'测试版本；运行产物和凭据不随包共享'})
  assert.deepEqual(parsePack(pack),{name:pack.name,description:pack.description,version:pack.version,graph:pack.graph})
  assert.throws(()=>parsePack({...pack,schema:'other/v1'}),/schema/)
  assert.throws(()=>parsePack({...pack,unknown:true}))
  assert.throws(()=>parsePack({...pack,version:'bad version'}),/版本号/)
  assert.throws(()=>parsePack({...pack,description:'x'.repeat(601)}),/说明/)
  assert.throws(()=>parsePack({...pack,graph:{name:'x',nodes:[{id:'x',tool:'source',command:'whoami'}]}}))
  const first=await call('templateSave',{pack})
  assert.equal(first.library.length,1);assert.match(first.id,/^tpl_/);assert.equal(first.library[0].version,'1.2.0')
  const second=await call('templateSave',{pack:{...pack,version:'1.3.0',description:'下一版'}})
  assert.equal(second.library.length,2);assert.equal(second.library[0].version,'1.3.0');assert.equal(second.library[1].version,'1.2.0')
  const db=JSON.parse(readFileSync(join(home,'studio.json'),'utf8'))
  assert.equal(db.library.length,2)
  const removed=await call('templateDelete',{id:first.id})
  assert.equal(removed.library.length,1)
  await assert.rejects(call('templateDelete',{id:first.id}),/不存在|已删除/)
  await assert.rejects(call('templateDelete',{id:'../bad'}),/无效/)

  // AI proposals carry explicit assumptions/questions into review; questions alone do not stage a graph.
  const staged=await call('ai',{rev,prompt:'请生成配对分析'})
  assert.equal(staged.staged,true);assert.equal(staged.assumptions[0],'minPairs=4 是登记默认值，仅拟采用');assert.equal(staged.questions[0],'是否需要先做对数转换？')
  let polled=await call('poll')
  assert.deepEqual(polled.proposal.questions,staged.questions);assert.deepEqual(polled.proposal.assumptions,staged.assumptions)
  await call('dismiss',{id:staged.id})
  const asking=await call('paste',{rev,proposal:{reason:'标准化的前提不明确',graph:null,questions:['输入是线性丰度还是对数丰度？']}})
  assert.equal(asking.staged,undefined);assert.deepEqual(asking.questions,['输入是线性丰度还是对数丰度？'])
  assert.equal((await call('poll')).proposal,null)
  await assert.rejects(call('paste',{rev,proposal:{reason:'太多问题',graph:null,questions:Array(9).fill('?')}}),/最多 8 条/)
  await assert.rejects(call('paste',{rev,proposal:{reason:'空问题',questions:[' ']}}),/最多 8 条/)

  async function settled(id){
    for(let j=0;j<350;j++){
      const r=await call('result',{id})
      if(r.status!=='running')return r
      await sleep(40)
    }
    throw Error('run timeout: '+id)
  }
  async function run(profile='test',resumeFrom){
    const checked=await call('check',{rev,profile})
    assert.ok(checked.plan.length);assert.ok(checked.ticket)
    const body={rev,profile,ticket:checked.ticket,confirm:true,...(resumeFrom?{resumeFrom}: {})}
    const {id}=await call('run',body)
    return settled(id)
  }

  // Content-addressed resume: a rename reuses every computed result; a changed parameter
  // invalidates that branch and its descendants while keeping the untouched branch.
  const original=await run()
  assert.equal(original.status,'ok',JSON.stringify(original))
  assert.ok(original.resources?.ts,'resource sample is recorded')
  assert.ok(original.resources.elapsed>=0)
  assert.ok(original.resourceLog.length>=1)
  assert.ok(typeof original.resourceLog[0].ts==='number')
  assert.equal(original.nodes.norm1.reused,undefined)
  assert.match(original.nodes.norm1.program,/^engine:/)
  graph={...structuredClone(graph),name:'复用测试 · 改名'}
  rev=(await call('save',{rev,graph})).rev
  const renamed=await run('test',original.id)
  assert.equal(renamed.status,'ok',JSON.stringify(renamed));assert.equal(renamed.resumeFrom,original.id)
  for(const id of ['norm1','norm2','match','corr','order','out'])assert.equal(renamed.nodes[id].reused,true,id+' should be reused')
  assert.equal(renamed.nodes.rna.reused,undefined)
  const reusedFile=await call('file',{id:renamed.id,node:'norm2',port:'table'})
  assert.ok(Buffer.from(reusedFile.data,'base64').length>0)
  // A cache entry from another trusted profile is not automatically accepted.
  await assert.rejects(run('slow',original.id),/复用|执行端|原有|profile/i)
  // An old artifact that no longer matches its manifest digest must be recomputed.
  const oldNorm=renamed.nodes.norm2.files.find(f=>f.port==='table')
  writeFileSync(oldNorm.path,readFileSync(oldNorm.path,'utf8')+'S99\t999\n')
  const repaired=await run('test',renamed.id)
  assert.equal(repaired.status,'ok',JSON.stringify(repaired));assert.equal(repaired.nodes.norm1.reused,true)
  assert.equal(repaired.nodes.norm2.reused,undefined,'tampered output must not be reused')
  const repairedFile=await call('file',{id:repaired.id,node:'norm2',port:'table'})
  assert.notEqual(Buffer.from(repairedFile.data,'base64').toString('utf8'),readFileSync(oldNorm.path,'utf8'))
  graph=structuredClone(templates[0]);graph.name='复用测试 · 部分重算';graph.nodes.find(n=>n.id==='norm1').params={method:'rank'}
  rev=(await call('save',{rev,graph})).rev
  const partial=await run('test',repaired.id)
  assert.equal(partial.status,'ok',JSON.stringify(partial))
  assert.equal(partial.nodes.norm2.reused,true)
  assert.equal(partial.nodes.norm1.reused,undefined)
  assert.equal(partial.nodes.match.reused,undefined)
  assert.equal(partial.nodes.out.reused,undefined)
  assert.equal(partial.nodes.corr.reused,undefined)
  assert.equal(partial.nodes.order.reused,undefined)

  // Pause prevents new jobs from being scheduled; resume drains the remaining nodes.
  const slowGraph={name:'调度控制测试',nodes:[
    {id:'seq',tool:'source',dataset:'variants',x:100,y:100},
    {id:'dedup',tool:'seqkit',inputs:{fasta:'seq.file'},x:340,y:100},
    {id:'audit',tool:'audit',inputs:{file:'dedup.unique'},x:580,y:100}
  ]}
  validate(slowGraph)
  rev=(await call('save',{rev,graph:slowGraph})).rev
  const checked=await call('check',{rev,profile:'slow'})
  const launched=await call('run',{rev,profile:'slow',ticket:checked.ticket,confirm:true})
  async function runningNode(id){
    for(let j=0;j<100;j++){
      const r=await call('result',{id});if(r.nodes.dedup?.status==='running')return r
      await sleep(20)
    }
    throw Error('slow executable did not start')
  }
  await runningNode(launched.id)
  await call('pause',{id:launched.id,paused:true})
  await sleep(180)
  const parked=await call('result',{id:launched.id})
  assert.equal(parked.control.paused,true);assert.equal(parked.nodes.audit,undefined,'second job must stay pending while paused')
  await call('pause',{id:launched.id,paused:false})
  const finished=await settled(launched.id)
  assert.equal(finished.status,'ok',JSON.stringify(finished));assert.equal(finished.control.paused,false);assert.equal(finished.nodes.audit.status,'ok')
  assert.equal(finished.nodes.dedup.reused,undefined)
  // A tool wrapper's content is part of the reuse key. Changing it must rerun that
  // node even when inputs and declared parameters are identical.
  writeFileSync(script,readFileSync(script,'utf8')+'rem executable-version-change\r\n')
  const newExecutable=await run('slow',finished.id)
  assert.equal(newExecutable.status,'ok',JSON.stringify(newExecutable))
  assert.equal(newExecutable.nodes.dedup.reused,undefined)

  // Cancel kills the active external process tree and marks both active and pending work cancelled.
  const checked2=await call('check',{rev,profile:'slow'})
  const cancelTarget=await call('run',{rev,profile:'slow',ticket:checked2.ticket,confirm:true})
  await runningNode(cancelTarget.id)
  const cancelReply=await call('cancel',{id:cancelTarget.id})
  assert.equal(cancelReply.cancelling,true)
  const cancelled=await settled(cancelTarget.id)
  assert.equal(cancelled.status,'cancelled',JSON.stringify(cancelled));assert.equal(cancelled.cancelRequested,true)
  assert.equal(cancelled.nodes.dedup.status,'cancelled');assert.equal(cancelled.nodes.audit.status,'cancelled')
  assert.equal(cancelled.control.paused,false)
  await assert.rejects(call('pause',{id:cancelTarget.id,paused:true}),/已结束|不在当前执行器/)
  await assert.rejects(call('cancel',{id:'missing'}),/不存在此运行/)
  const summary=(await call('poll')).runs[0]
  assert.equal(summary.id,cancelTarget.id);assert.equal(summary.status,'cancelled');assert.equal(summary.steps.dedup,'cancelled')
})
