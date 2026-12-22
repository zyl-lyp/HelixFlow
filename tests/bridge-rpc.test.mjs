import test from 'node:test'
import assert from 'node:assert/strict'
import {createRequire} from 'node:module'
import {randomUUID} from 'node:crypto'
import {makeApi, registerEditor} from '../bridge.mjs'

// Resolve the installed DSH packages from a profile manifest supplied by the tester.
const manifest = process.env.TEST_DSH_MANIFEST
test('DSH Connection HTTP transport enforces ownership and origin', {skip:!manifest, timeout:10000}, async t => {
  const require = createRequire(manifest)
  const {Context} = require('@deepseek-ai/cordis')
  const {WebServer} = require('@deepseek-ai/dsh-host-webserver')
  const connection = require('@deepseek-ai/dsh-client-connection')
  const {installConnection} = require('@deepseek-ai/dsh-client-connection/client')
  const host = new Context(), client = new Context()
  t.after(async () => {await client.fiber.dispose(); await host.fiber.dispose()})
  await host.plugin(WebServer, {host:'127.0.0.1',port:0}).await()
  await host.plugin(connection).await()
  const origin = host.get('webServer').getOrigin()
  const secret = randomUUID()
  let calls = 0
  const plugin = host.plugin({inject:['connection','connection.authentication','webServer'],apply(ctx){
    const owner = ctx.connection.createPeer({principal:{kind:'owner'}})
    const guest = ctx.connection.createPeer({principal:{kind:'guest'}})
    ctx.connection.authentication.register({authenticate({headers}){
      if (headers.authorization === secret) return owner
      if (headers.authorization === 'guest') return guest
    }})
    registerEditor(ctx, name => {calls++; return {name}})
  }})
  await plugin.await()
  let auth = '', source = origin
  installConnection(client, {transport:{fetch:(url, init) => fetch(new URL(url,origin),{
    ...init,headers:{...init.headers,origin:source,authorization:auth}
  })}})
  const api = makeApi({connection:client.get('connection')})
  await assert.rejects(api('init'), /HTTP 401/)
  auth = 'guest'
  await assert.rejects(api('init'), /所有者/)
  auth = secret
  source = 'https://invalid.example'
  await assert.rejects(api('init'), /HTTP 403/)
  source = origin
  await assert.rejects(api('run'), /不支持/)
  assert.deepEqual(await api('init'), {name:'init'})
  assert.equal(calls, 1)
  await plugin.dispose()
  await assert.rejects(api('init'), /HTTP 404/)
})
