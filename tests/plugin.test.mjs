import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {templates} from '../core.mjs'
test('Cordis defined tool calls and staging',{skip:!process.env.TEST_DSH},async t=>{
 process.env.HELIX_HOME=mkdtempSync(join(tmpdir(),'hf-plugin-'))
 process.env.HELIX_PORT='19868';process.env.HELIX_TOKEN='isolated-test-only-xxxxxx'
 const {apply}=await import('../plugin.mjs')
 const bag={}
  let editor
  const connection={rpc:{handle(channel,handler){assert.equal(channel,'/helixflow');editor=handler}}}
  apply({connection,tools:{register(tool){bag[tool.name]=tool}},effect(fn){t.after(fn())}})
 const data=JSON.parse(await bag.helix_canvas.execute({}))
 assert.equal(data.current.name,templates[0].name)
 const reply=JSON.parse(await bag.helix_propose.execute({revision:data.rev,proposal:JSON.stringify({reason:'test',graph:templates[1]})}))
  assert.equal(reply.staged,true)
  const signal=new AbortController().signal
  const poll=await editor('editor',{name:'poll',body:{}},signal,{principal:{kind:'owner'},signal})
  assert.equal(poll.value.proposal.id,reply.id)
 assert.equal(JSON.parse(await bag.helix_canvas.execute({})).rev,data.rev)
 assert.equal(await bag.helix_status.execute({}),'[]')
 rmSync(process.env.HELIX_HOME,{recursive:true,force:true})
})
