import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {once} from 'node:events'
import {makeApi, registerEditor} from '../bridge.mjs'
import {start} from '../server.mjs'
import {templates} from '../core.mjs'

function connect(api) {
  const signal = new AbortController().signal
  const owner = {principal:{kind:'owner'}, signal}
  let handler
  registerEditor({connection:{rpc:{handle(channel, fn){
    assert.equal(channel, '/helixflow')
    handler = fn
  }}}}, api)
  const client = makeApi({connection:{rpc:{async call(channel, endpoint, payload){
    assert.equal(channel, '/helixflow')
    return JSON.parse(JSON.stringify(await handler(endpoint, structuredClone(payload), signal, owner)))
  }}}})
  return {handler, owner, signal, client}
}

test('editor refuses non-owners, disposed peers and every non-editor method before dispatch', async () => {
  let calls = 0
  const {handler, owner, signal, client} = connect(() => { calls++ })
  const payload = {name:'init', body:{}, principal:{kind:'owner'}}
  for (const peer of [undefined, {}, {principal:{kind:'guest'}, signal}, {...owner,signal:AbortSignal.abort()}]) {
    assert.equal((await handler('editor', payload, signal, peer)).error.code, 'helixflow/denied')
  }
  assert.equal((await handler('editor', payload, AbortSignal.abort(), owner)).ok, false)
  assert.equal((await handler('run', payload, signal, owner)).ok, false)
  for (const name of ['run','check','file','result','ai','paste','__proto__','constructor',['save']]) {
    await assert.rejects(client(name), /不支持/)
  }
  await assert.rejects(client('save', {graph:'x'.repeat(250000)}), /请求过大/)
  assert.equal(calls, 0)
})

test('poll strips execution paths and logs', async () => {
  const {client} = connect(() => ({rev:'r', proposal:null, runs:[{id:'1',rev:'older',path:'/private',error:'log',steps:{a:'ok'}}]}))
  assert.deepEqual(await client('poll'), {rev:'r',proposal:null,runs:[{id:'1',rev:'older',steps:{a:'ok'}}]})
})

test('editor shares revisions and proposals with isolated studio, without sharing its credential', async t => {
  const home = mkdtempSync(join(tmpdir(), 'helix-bridge-'))
  const token = 'isolated-editor-test-only'
  const studio = start({home, token, port:'0', plugin:true})
  t.after(() => {studio.close(); rmSync(home, {recursive:true,force:true})})
  await once(studio.server, 'listening')
  const {client} = connect(studio.api)
  const initial = await client('init')
  assert.equal(JSON.stringify(initial).includes(token), false)
  assert.equal(initial.rev, studio.current().rev)
  assert.deepEqual((await client('validate',{graph:initial.graph})).errors, [])
  const proposal = {reason:'review',graph:templates[1]}
  const first = studio.propose(proposal, initial.rev)
  assert.equal((await client('poll')).proposal.id, first.id)
  await client('dismiss', {id:first.id})
  assert.equal((await client('poll')).proposal, null)
  const {id} = studio.propose(proposal, initial.rev)
  const accepted = await client('accept', {id, rev:initial.rev})
  assert.equal(accepted.rev, studio.current().rev)
  await assert.rejects(client('save',initial), /版本发生变化/)
  await client('save',{rev:accepted.rev,graph:initial.graph})
  assert.equal((await client('history')).length, 2)
  assert.deepEqual(studio.summary(), [])
})
