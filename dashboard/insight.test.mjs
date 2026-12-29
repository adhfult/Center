// Exercise the exact frontend calculations on deterministic histories.
import assert from 'node:assert/strict'
import { build } from 'esbuild'
import { createRequire } from 'node:module'
import { runInNewContext } from 'node:vm'

const {outputFiles} = await build({
  stdin:{contents:"export {assemble} from './src/refresh'; export {profiles,forecast} from './src/Insight'; export {api,checkProblems} from './src/core'",
    resolveDir:import.meta.dirname},
  bundle:true,write:false,format:'cjs',platform:'node',packages:'external',loader:{'.css':'empty'},
})
const module = {exports:{}}
let response, sent
runInNewContext(outputFiles[0].text,{module,require:createRequire(import.meta.url), AbortSignal,
  fetch: async (_,opts) => { sent = JSON.parse(opts.body); return {ok:true,json:async()=>response} },
  document:{querySelector:()=>({content:'test'})}})
const {profiles,forecast,checkProblems}=module.exports
const request={op:'request',role:'coding',skill:'review'}
const task={
  history:[{action:request,verdict:'pending'},{action:{op:'approve',id:1},verdict:'allowed'}],
  spec:{routes:{coding:'writer',local:'reader'}},skills:[{name:'review',metadata:{version:'1'}},{name:'unused',metadata:{version:'2'}}],
  verify:{shipment:'shipped',incidents:'0',readiness:'verified',criteria:[],observations:[],objections:[]},
  spent:'8',held:'0',loss:'1',work:{complete:true},
}
assert.equal(profiles([task],'unused').length,0)
const mixed={...task,history:[...task.history,{action:{...request,role:'local'},verdict:'allowed'}]}
assert.equal(profiles([mixed],'review','1').length,0)
assert.equal(profiles([{...task,history:task.history.slice(0,1)}],'review','1').length,0)
const rows=[task,{...task,spent:'18'},{...task,spent:'9999999999999999999'}]
const [group]=profiles(rows,'review','1')
assert.equal(group.median,19n)
assert.equal(group.verified,3)
const active={...task,work:{complete:false},verify:{...task.verify,shipment:'unreported'},held:'2'}
assert.equal(forecast(rows)(active),8n)
assert.equal(profiles(rows,'review','2').length,0)
assert.equal(forecast(rows)({...active,skills:[...active.skills].reverse()}),8n)
for(const version of ['', '2']){
  const skills=[{name:'review',metadata:{version}},active.skills[1]]
  assert.equal(forecast(rows)({...active,skills}),undefined)
  assert.equal(forecast(rows.map(t=>({...t,skills})))({...active,skills}),version ? 8n : undefined)
}
assert.equal(forecast(rows.slice(1))(active),undefined)
assert.equal(forecast(rows)({...active,spent:'30'}),0n)
assert.equal(forecast(rows)({...active,skills:[{name:'other'}]}),undefined)
assert.equal(forecast(rows)({...active,verify:{...active.verify,incidents:'1'}}),undefined)
for(const status of ['stale_source','stale_artifact','legacy_fail','failed']){
  assert.equal(checkProblems([{...active,verify:{...active.verify,criteria:[{status}]}}]).length,1)
}
console.log('Route attribution, precise cent forecast and evidence warnings passed')

const {assemble}=module.exports
const row=id=>({spec:{id}})
const prior={snapshotId:'a',tasks:[row('x'),row('y'),row('z')]}
const delta={snapshotId:'b',deltaFrom:'a',tasks:[row('x'),row('new')],
  taskOrder:['new','y','x'],usage:{tasks:3}}
const next=assemble(prior,delta)
assert.equal(next.tasks[1],prior.tasks[1])
assert.equal(next.tasks[2],delta.tasks[0])
assert.equal(next.tasks[0],delta.tasks[1])
assert.equal(prior.tasks[2].spec.id,'z')
for(const bad of [{deltaFrom:'c'}, {taskOrder:['x','y','y']}, {taskOrder:['x','new','missing']},
  {taskOrder:['x','y','z']}, {tasks:[row('new'),row('new')]}, {usage:{tasks:2}}])
  assert.throws(()=>assemble(prior,{...delta,...bad}))
console.log('Incremental membership, ordering, stale and malformed replies passed')

const authorizations = {spec:{id:'pending',goal:'Test',budget_cents:'20'},version:2,skills:[{}],
  history:[{action:{op:'request',ceiling_cents:'10',target:'test',skill:'test',permission:'write'},unix_seconds:1}],
  work:{ready:false,waiting:[]},verify:{criteria:[],objections:[]},available:'20',held:'0',spent:'0',loss:'0',
  funding:'d'.repeat(64)}
const base={snapshotId:'a'.repeat(64),tasks:[authorizations]}
const requestState={op:'state',incremental:true,ifCurrent:base.snapshotId}
const pending={task:'pending',revision:1,need:'approval',event:1,available_cents:'20',ceiling_cents:'10'}
response={version:1,usage:{tasks:1},skillsHistory:[],planning:{},groups:[],tasks:[],packs:[],
  taskOrder:['pending'],deltaFrom:base.snapshotId,snapshotId:'b'.repeat(64),inbox:{rows:[pending],errors:[]}}
const merged=await module.exports.api(requestState,base)
assert.equal(merged.tasks[0],authorizations)
assert.deepEqual(sent,requestState)
pending.available_cents='19'
await assert.rejects(module.exports.api(requestState,base),/matching version/)
console.log('An unchanged pending approval is checked against the merged balance')
