import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {Archive,localDate,shift} from '../lib/periods.js'
import {MemoryStore} from '../lib/store.js'
import {ContextManager,policy,estimate,limitRecall} from '../lib/context.js'
import {routeFeishu,routeQQ} from '../lib/bridge-routes.js'

const owner='123456'
const yesterday=shift(localDate(Date.now(),'Asia/Shanghai'),-1)
const before=Date.parse(yesterday+'T03:00Z')
const request=()=>({channel:'qq',chatId:'private:'+owner,senderId:owner,kind:'private'})
const fsRequest=()=>({channel:'feishu',chatId:'oc_me',senderId:'ou_me',chatType:'p2p',messageId:'om_message'})
function agent(id='onebot-private-123456-old'){
  return {id,status:'idle',inbox:{hasPending:false},session:{id,header:{cwd:'/legacy'},deriveMessages:()=>[]}}
}
function fixture(t,patch={}){
  const dir=mkdtempSync(join(tmpdir(),'dsh-context-'))
  const store=new MemoryStore(':memory:')
  const memory=new Archive(store,owner)
  const options={owner,ownerFeishuChats:['oc_me'],ownerFeishuOpenId:'ou_me',context:policy(patch)}
  const ctx={get:name=>name==='sessions'?{flush:async()=>{}}:undefined}
  const manager=new ContextManager(ctx,{dir,memory,options})
  t.after(()=>{store.close();rmSync(dir,{recursive:true,force:true})})
  const a=agent(),b=agent('onebot-private-123456-new')
  const route=(req=request())=>{manager.route(req);return req}
  return {dir,ctx,memory,options,manager,a,b,route}
}

test('routing accepts only private owner scopes, with separate directories and no arbitrary paths',t=>{
  const {route,dir}=fixture(t)
  assert.equal(route().cwd,join(dir,'workspaces','qq'))
  assert.equal(route(fsRequest()).cwd,join(dir,'workspaces','feishu'))
  for(const bad of [{...request(),senderId:'999999'},{...request(),chatId:'group:123456'},
    {...fsRequest(),chatType:'group'},{...fsRequest(),senderId:'ou_other'},{...fsRequest(),messageId:''}]){
    assert.equal(route(bad).open,undefined)
    assert.equal(bad.cwd,undefined)
  }
  for(const bad of [{isolate:1},{historyTokens:-1},{historyTokens:1.5},{daily:'yes'},{cwd:'../'},{factsTokens:10000000}]){
    assert.throws(()=>policy(bad))
  }
})
test('daily switch waits for complete reports, idle state and a drained inbox, then provides bounded handoff once',async t=>{
  const {memory,manager,a,b,route}=fixture(t)
  memory.append(a.id,'user','周六要买茶叶','private:123456:10',null,before,'qq')
  memory.append(a.id,'user','密码 sensitive','private:123456:11',null,before+1,'qq')
  let calls=0
  const open=()=>route().open(a,()=>false,async()=>{calls++;return b})
  await open()
  assert.equal(calls,0)
  assert.equal(manager.view().sessions[0].waiting,true)
  memory.commit({digest:memory.next().digest,summary:'周末计划',changes:[]})
  a.status='running';await open()
  a.status='idle';a.inbox.hasPending=true;await open()
  a.inbox.hasPending=false;await route().open(a,()=>true,async()=>{calls++;return b})
  assert.equal(calls,0)
  await open()
  assert.equal(calls,1)
  assert.match(manager.prompt(b,'qq'),/周六要买茶叶/)
  assert.doesNotMatch(manager.prompt(b,'qq'),/sensitive/)
  assert.equal(manager.view().sessions[0].reason,'daily')
  assert.equal(memory.store.stats().episodes,2)
  await route().open(b,()=>false,async()=>{calls++;return a})
  assert.equal(calls,1)
})
test('history and idle limits roll on the next verified input and never during an active turn',async t=>{
  for(const cause of ['tokens','idle']){
    const {memory,a,b,route,manager}=fixture(t,{daily:false,historyTokens:cause==='tokens'?256:0,idleMinutes:cause==='idle'?1:0})
    memory.append(a.id,'user','hello','private:123456:1',null,Date.now()-120000,'qq')
    if(memory.next()) memory.commit({digest:memory.next().digest,summary:'临近午夜'})
    a.session.deriveMessages=()=>[{role:'user',content:[{type:'text',text:'茶'.repeat(600)}]}]
    let calls=0
    const open=()=>route().open(a,()=>false,async()=>{calls++;return b})
    a.status='running';await open()
    a.status='idle';await open()
    assert.equal(calls,1)
    assert.equal(manager.view().sessions[0].reason,cause)
  }
})
test('prompt and tool budgets cap actual serialized sections and respect pinned priority',t=>{
  const {manager,memory,a}=fixture(t,{factsTokens:256,recentTokens:0,recallTokens:256})
  for(let n=0;n<12;n++)memory.store.saveFact({subject:'topic'+n,scope:'topic'+n,text:'中'.repeat(85)+n})
  memory.db.exec("UPDATE facts SET pinned=1 WHERE subject='topic0'")
  memory.append('feishu-oc_me-ab','user','cross','feishu:oc_me:om_1',null,Date.now(),'feishu')
  const rendered=manager.prompt(a,'qq')
  const data=JSON.parse(rendered.split('\n').at(-1))
  assert.equal(data.facts[0].subject,'topic0')
  assert.ok(estimate(data.facts)<=256)
  assert.equal(data.recent.length,0)
  const result=limitRecall(memory.recall(),256)
  assert.ok(estimate(result)<=256)
  assert.ok(result.facts.length>0)
})
test('manual control rejects stale sessions and mixed channels, retains the request on failure',async t=>{
  const {a,b,route,manager,ctx}=fixture(t,{daily:false})
  await route().open(a,()=>false,async()=>b)
  assert.throws(()=>manager.queue('invalid',true))
  manager.queue(a.id,true)
  let count=0
  await route(fsRequest()).open(a,()=>false,async()=>{count++;return b})
  assert.equal(count,0)
  await assert.rejects(route().open(a,()=>false,async()=>{throw Error('no switch')}))
  assert.equal(manager.view().sessions[0].queued,true)
  manager.queue(a.id,false)
  ctx.get=key=>key==='compaction'?{compactNow:async target=>{assert.equal(target,a);return {shadowedTokenCount:55}}}:undefined
  assert.equal((await manager.compact(a.id)).tokens,55)
  a.status='running'
  await assert.rejects(manager.compact(a.id))
})

test('instructions are scoped, configurable and rejected when too large',t=>{
  const {a,manager,options}=fixture(t,{qqInstructions:'prefer short text',feishuInstructions:'prefer lists'})
  const other=agent('feishu-oc_me-id')
  assert.match(manager.prompt(a,'qq'),/prefer short text/)
  assert.doesNotMatch(manager.prompt(a,'qq'),/prefer lists/)
  assert.match(manager.prompt(other,'feishu'),/prefer lists/)
  assert.doesNotMatch(manager.prompt(other,'feishu'),/prefer short text/)
  options.context.personaTokens=0
  assert.doesNotMatch(manager.prompt(a,'qq'),/prefer short text/)
  assert.throws(()=>policy({personaTokens:256,qqInstructions:'重'.repeat(300)}))
})

test('handoff carries task clues and only single-session summaries, expires and follows source removal',async t=>{
  for(const mixed of [false,true]){
    const {memory,manager,a,b,route}=fixture(t)
    const ref=memory.append(a.id,'user','提醒我去买牛奶','private:123456:1',null,before,'qq')
    for(let n=2;n<=9;n++) memory.append(a.id,'user','对话'+n,'private:123456:'+n,null,before+n,'qq')
    if(mixed) memory.append('onebot-group-444','user','群资料','group:444:123',null,before,'')
    memory.commit({digest:memory.next().digest,summary:'只能带入独立日报'})
    await route().open(a,()=>false,async()=>b)
    const text=manager.prompt(b,'qq')
    assert.equal(text.includes('只能带入独立日报'),!mixed)
    assert.match(text,/提醒我去买牛奶/)
    assert.doesNotMatch(text,/群资料|对话2/)
    memory.db.prepare('DELETE FROM episodes WHERE id=?').run(ref)
    assert.doesNotMatch(manager.prompt(b,'qq'),/提醒我去买牛奶/)
    manager.current(b.id).state.rotatedAt-=86400000
    assert.doesNotMatch(manager.prompt(b,'qq'),/handoff/)
  }
})

test('queue survives reload, failed flush and pending turns arriving while flushing',async t=>{
  const {route,manager,a,b,ctx,dir,memory,options}=fixture(t)
  await route().open(a,()=>false,()=>assert.fail())
  manager.queue(a.id,true)
  const restored=new ContextManager(ctx,{dir,memory,options})
  const req=request()
  restored.route(req)
  const switchNow=()=>req.open(a,()=>false,async()=>b)
  ctx.get=name=>name==='sessions'?{flush:async()=>{throw Error('disk error')}}:undefined
  await switchNow()
  assert.equal(restored.view().sessions[0].checkpointFailed,true)
  assert.equal(restored.current(a.id).state.queued,true)
  ctx.get=name=>name==='sessions'?{flush:async()=>{a.inbox.hasPending=true}}:undefined
  await switchNow()
  assert.equal(restored.current(a.id).state.queued,true)
  ctx.get=name=>name==='sessions'?{flush:async()=>{}}:undefined
  a.inbox.hasPending=false
  await switchNow()
  assert.equal(restored.current(b.id).state.reason,'manual')
})

test('QQ preserves pending questions and group directory, Feishu restores its mapping on failed creation',async t=>{
  const {manager,a,b}=fixture(t)
  const id='private:123456'
  const chat={pendingTurnRoles:[],agent:a}
  const bridge={registry:{resetChat:async()=>{chat.agent=b}},chats:new Map([[id,chat]]),
    deps:{memoryRoute:req=>manager.route(req)},ensureChat:async()=>chat,activeQuestionFor:()=>true}
  const send=()=>routeQQ(bridge,id,'Example',request())
  await send()
  manager.queue(a.id,true)
  assert.equal((await send()).agent,a)
  bridge.activeQuestionFor=()=>false
  assert.equal((await send()).agent,b)
  await routeQQ(bridge,'group:123456','Example',{kind:'group'})
  assert.equal(bridge.registry.memoryWorkspaces.size,1)
  const old=agent('feishu-oc_me-old')
  const msg=fsRequest()
  const state={auto:{agent:old,dispose:()=>assert.fail()}}
  const shared={stateByChat:new Map([[msg.chatId,state]]),relays:new Map(),store:new Map([[msg.chatId,old.id]])}
  const sendFs=()=>routeFeishu({emit:(_,req)=>manager.route(req)}, {},shared,msg,
    async()=>shared.stateByChat.has(msg.chatId)?{ok:true,agent:old}:{ok:false})
  await sendFs()
  manager.queue(old.id,true)
  await assert.rejects(sendFs(),/新会话创建失败/)
  assert.equal(shared.stateByChat.get(msg.chatId),state)
  assert.equal(shared.store.get(msg.chatId),old.id)
  assert.equal(manager.current(old.id).state.queued,true)
})
