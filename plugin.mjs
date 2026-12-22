import { defineTool } from '@deepseek-ai/dsh-tools'
import { start } from './server.mjs?v=0.4.1'
import { registerEditor } from './bridge.mjs'
export const name='helixflow'
export const inject=['tools','connection','webServer']
// 0.4.1: five-region studio UI plus whole-workflow hand panning; clearer DAG editing and observable DAG runs.
export function apply(ctx){
  const studio=start({plugin:true})
  ctx.effect(()=>()=>studio.close())
  registerEditor(ctx,studio.api)
  const register=(name,description,parameters,fn)=>ctx.tools.register(defineTool({
    name,description,parameters,
    output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
    async execute(args){try{return JSON.stringify(fn(args))}catch(e){return JSON.stringify({error:e.message})}}
  }))
  register('helix_canvas','Read the saved HelixFlow scientific DAG, its revision and allowed tool catalog. Never reads raw sample data. Use before proposing edits.',{},()=>({url:studio.url,...studio.current()}))
  register('helix_propose','Stage a complete valid DAG edit for human review in HelixFlow. No execution. Use helix_canvas first.',{
    revision:{type:'string',required:true,description:'Exact rev returned by helix_canvas'},
    proposal:{type:'string',required:true,description:'JSON string containing reason and full graph per helix_canvas instructions'}
  },a=>studio.propose(JSON.parse(a.proposal),a.revision))
  register('helix_status','Read recent HelixFlow run identifiers and node status only.',{},()=>studio.summary().map(({id,status,steps})=>({id,status,steps})))
  console.log('[HelixFlow] registered helix_canvas / helix_propose / helix_status')
}
