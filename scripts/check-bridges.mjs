// Run only with trusted unpacked npm releases. No bridge connections are started.
import {createRequire,registerHooks} from 'node:module'
import {pathToFileURL} from 'node:url'
import {appendFileSync,mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {tmpdir} from 'node:os'
import {execFileSync} from 'node:child_process'
import assert from 'node:assert/strict'
import {adaptFeishu,adaptQQ} from '../lib/feishu-adapter.js'
import {routeFeishu,routeQQ} from '../lib/bridge-routes.js'
import {ContextManager,policy} from '../lib/context.js'
import {MemoryStore} from '../lib/store.js'
import {Archive} from '../lib/periods.js'

const [dsh,qq,feishu]=process.argv.slice(2)
if(!dsh||!qq||!feishu) throw Error('用法 node scripts/check-bridges.mjs <DSH 目录> <QQ 解包目录> <飞书解包目录>')
const require=createRequire(resolve(dsh,'package.json'))
const temp=mkdtempSync(join(tmpdir(),'memory-bridges-'))
const base=pathToFileURL(temp).href+'/'
const hooks=registerHooks({resolve(specifier,context,next){
  if(context.parentURL?.startsWith(base) && (specifier.startsWith('@deepseek-ai/')||specifier==='ws')){
    return {url:pathToFileURL(require.resolve(specifier)).href,shortCircuit:true}
  }
  return next(specifier,context)
}})
const store=new MemoryStore(':memory:')
let registry
try{
  const copy=adaptQQ(qq,join(temp,'qq'))
  const other=adaptFeishu(feishu,join(temp,'feishu'))
  for(const name of ['index','bridge','registry']) execFileSync(process.execPath,['--check',join(copy,'lib',name+'.js')])
  const inbound=join(other,'lib','inbound.js')
  assert.ok(readFileSync(inbound,'utf8').includes(String(routeFeishu)))
  assert.ok(readFileSync(join(copy,'lib','bridge.js'),'utf8').includes(String(routeQQ)))
  // Only the disposable test copy exposes this internal resolver.
  appendFileSync(inbound,'\nexport {resolveAgent}\n')
  const {resolveAgent}=await import(pathToFileURL(inbound))
  const {ChatRegistry}=await import(pathToFileURL(join(copy,'lib','registry.js')))
  const {Context}=await import(pathToFileURL(require.resolve('@deepseek-ai/cordis')))
  const {SessionStore}=await import(pathToFileURL(require.resolve('@deepseek-ai/dsh-session')))
  const ctx=new Context()
  ctx.plugin(SessionStore)
  await new Promise(done=>setImmediate(done))
  const live=new Map()
  const agents={get:id=>live.get(id),async create({sessionId:id,meta}){
    const agent={id,status:'idle',session:ctx.sessions.create(id,{meta}),whenIdle:async()=>{}}
    live.set(id,agent)
    return {agent,dispose:async()=>live.delete(id)}
  }}
  const options={owner:'123456',ownerFeishuChats:['oc_me'],ownerFeishuOpenId:'ou_me',context:policy()}
  const manager=new ContextManager(ctx,{dir:temp,memory:new Archive(store,options.owner),options})
  ctx.on('deepmemory/route',ticket=>manager.route(ticket))
  const config={mediaDir:join(temp,'media'),workspacePath:temp}
  registry=new ChatRegistry({agents,config,dshHome:temp,log(){},onChatRemoved(){}})
  const bridge={registry,chats:registry.chats,activeQuestionFor:()=>null,
    deps:{memoryRoute:ticket=>ctx.emit('deepmemory/route',ticket)},ensureChat:registry.ensureChat.bind(registry)}
  const send=()=>routeQQ(bridge,'private:123456','Example',{kind:'private',senderId:'123456'})
  const old=await send()
  assert.equal(old.agent.session.header.cwd,join(temp,'workspaces','qq'))
  manager.queue(old.agent.id,true)
  old.busy=true
  assert.equal(await send(),old)
  old.busy=false
  const fresh=await send()
  assert.notEqual(fresh.agent.id,old.agent.id)
  assert.equal(registry.chats.get('private:123456'),fresh)
  assert.ok(registry.retiredSessionIds.has(old.agent.id))
  assert.equal(fresh.agent.session.header.cwd,join(temp,'workspaces','qq'))
  assert.notEqual(registry.effectiveCwd('group:123456'),fresh.agent.session.header.cwd)
  const shared={stateByChat:new Map(),chatByAgent:new Map(),relays:new Map(),store:new Map()}
  const scope={get:key=>key==='agents'?agents:undefined,emit:ctx.emit.bind(ctx),logger:{info(){},warn(){},error:console.error}}
  const msg={chatId:'oc_me',senderId:'ou_me',chatType:'p2p',messageId:'om_15'}
  const sendFs=()=>routeFeishu(scope,{},shared,msg,resolveAgent)
  const first=(await sendFs()).agent
  assert.equal(first.session.header.cwd,join(temp,'workspaces','feishu'))
  manager.queue(first.id,true)
  shared.relays.set(first.id,{})
  assert.equal((await sendFs()).agent,first)
  shared.relays.clear()
  const second=(await sendFs()).agent
  assert.notEqual(first.id,second.id)
  assert.equal(shared.store.get(msg.chatId),second.id)
  assert.equal(live.has(first.id),false)
  assert.equal(shared.chatByAgent.has(first.id),false)
  assert.equal(shared.chatByAgent.get(second.id),msg.chatId)
  console.log('PASS: generated packages, real QQ registry, Feishu resolver and DSH session store with simulated agent handles')
}finally{
  await registry?.stop()
  hooks.deregister()
  store.close()
  rmSync(temp,{recursive:true,force:true,maxRetries:3})
}
