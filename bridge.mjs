// The client build embeds this function verbatim, without any Host imports.
export function makeApi(ctx) {
  return async (name, body = {}) => {
    const result = await ctx.connection.rpc.call('/helixflow', 'editor', {name, body})
    if (!result.ok) throw new Error(result.error.message)
    return result.value
  }
}

const allowed = new Set(['init', 'save', 'poll', 'accept', 'dismiss', 'validate', 'history', 'templateSave', 'templateDelete', 'check', 'run', 'result', 'file', 'pause', 'cancel'])
const fail = (code, message) => ({ok:false, error:{code, message, details:{}}})

// Connection owns the authenticated route and withdraws it with the plugin.
export function registerEditor(ctx, api) {
  return ctx.connection.rpc.handle('/helixflow', async (endpoint, payload, signal, peer) => {
    if (peer?.principal?.kind !== 'owner' || peer.signal?.aborted !== false || signal.aborted)
      return fail('helixflow/denied', '仅限已授权的工作区所有者访问画板')
    const {name, body} = payload ?? {}
    if (endpoint !== 'editor' || !allowed.has(name) || !body || typeof body !== 'object' || Array.isArray(body))
      return fail('helixflow/invalid', '不支持的画板请求')
    try {
      if (JSON.stringify(body).length > 250000) return fail('helixflow/invalid', '请求过大')
      const value = await api(name, body)
      if (name === 'poll') {
        const runs = value.runs.map(({id, status, at, finishedAt, profile, name, rev, steps, paused, cancelRequested}) => {
          const out={id,status,at,profile,name,rev,steps}
          if(finishedAt!==undefined)out.finishedAt=finishedAt
          if(paused!==undefined)out.paused=paused
          if(cancelRequested!==undefined)out.cancelRequested=cancelRequested
          return out
        })
        return {ok:true, value:{rev:value.rev, proposal:value.proposal, runs}}
      }
      if (name === 'init') {
        const {graph, rev, profiles, tools, datasets, templates, library} = value
        return {ok:true, value:{graph, rev, profiles, tools, datasets, templates, library:library||[], ai:value.ai, plugin:value.plugin, url:value.url}}
      }
      return {ok:true, value}
    } catch (error) {
      // Filesystem errors may contain private Host paths.
      return fail('helixflow/editor', error.code ? '画板存储操作失败' : error.message)
    }
  })
}
