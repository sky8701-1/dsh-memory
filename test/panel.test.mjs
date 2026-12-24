import test from 'node:test'
import assert from 'node:assert/strict'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {mkdtempSync,rmSync,writeFileSync,readFileSync} from 'node:fs'
import {DatabaseSync} from 'node:sqlite'
import {apply,preset} from '../lib/host.js'
import {Archive,localDate,shift} from '../lib/periods.js'
import {MemoryStore} from '../lib/store.js'
import {TASK_TITLE} from '../lib/task.js'

delete process.env.DSH_MEMORY_OWNER_QQ
const today=localDate(Date.now(),'Asia/Shanghai')
const yesterday=shift(today,-1)
const qq='onebot-private-123456-abc'
const dayMs=d=>Date.parse(d+'T05:00:00Z')
const headers={'content-type':'application/json','x-dsh-memory':'panel'}

async function fixture(t){
  const dir=mkdtempSync(join(tmpdir(),'dsh-panel-'))
  const config=join(dir,'config.json')
  writeFileSync(config,JSON.stringify({ownerQQ:'123456',futureOption:7}))
  const disposers=[],events={},routes=[],calls=[]
  const task={id:'task',title:TASK_TITLE,status:'active',time:'02:00:00',kind:'daily',timeZone:'Asia/Shanghai',
    prompt:'QQ-Memory-v2',target:{kind:'new',create:{agentPreset:preset,cwd:join(dir,'writer')}}}
  const ctx={
    connection:{fetch:{register(route){routes.push(route);return ()=>routes.pop()}}},
    effect(fn){disposers.push(fn())},inject(keys,fn){fn(ctx)},
    on(key,fn){events[key]=fn;return ()=>{}},
    systemPrompt:{getSectionOrder:()=>3,section(s){ctx.section=s}},
    tools:{register(){}},agentPresets:{register:async()=>()=>{}},
    schedule:{catalog:async()=>[task],edit:async input=>{task.time=input.patch.timing.daily.time;return task},
      run:async input=>{calls.push(input);return {id:input.id}}}
  }
  t.after(()=>{for(const stop of disposers.reverse())stop?.();rmSync(dir,{recursive:true,force:true})})
  const {memory}=apply(ctx,{dataDir:dir})
  await new Promise(resolve=>setImmediate(resolve))
  const route=routes.find(r=>r.path==='/api/deepmemory-qq/panel')
  assert.ok(route,'panel registered on the DSH owner connection')
  const request=(body,extra={})=>route.fetch(new Request('http://dsh.internal'+route.path,{method:'POST',headers,body:JSON.stringify(body),...extra}))
  const api=async(action,body={},expected=200)=>{
    const res=await request({...body,action})
    const value=await res.json()
    assert.equal(res.status,expected,JSON.stringify(value).slice(0,220))
    return value
  }
  return {dir,config,api,request,memory,task,calls,events,ctx,route}
}
test('context controls enforce identity, version, route ownership and availability of host services',async t=>{
  const {ctx,api,events,config,memory}=await fixture(t)
  const first=await api('context')
  assert.equal(first.policy.historyTokens,6000)
  assert.deepEqual(first.sessions,[])
  await api('configureContext',{version:first.version,policy:{historyTokens:-9}},400)
  await api('configureContext',{version:first.version,policy:{...first.policy,idleMinutes:20,recallTokens:0}})
  await api('configureContext',{version:first.version,policy:first.policy},409)
  const saved=JSON.parse(readFileSync(config,'utf8'))
  assert.equal(saved.context.recallTokens,0)
  assert.equal(saved.futureOption,7)
  const session={id:qq,header:{cwd:'/old'},deriveMessages:()=>[]}
  const agent={session,id:qq,status:'idle'}
  const payload={source:{kind:'plugin:dsh-onebot'},content:[{type:'text',text:'[12:00] <user_message qq="123456" nickname="User" mid="50">\n今天去散步\n</user_message>'}]}
  events['agent/inbox/claimed']({agent,message:payload})
  events['session/event'](session,{type:'user/message',data:payload})
  await api('rotate',{id:qq,queued:true},409)
  const ticket={channel:'qq',senderId:'123456',kind:'private',chatId:'private:123456'}
  events['deepmemory/route'](ticket)
  await ticket.open(agent,()=>false,()=>assert.fail('no rule is due'))
  memory.store.saveFact({subject:'户外',scope:'户外',text:'喜欢徒步'})
  ctx.section.text({agent})
  events['session/event'](session,{type:'assistant/message',data:{usage:{inputTokens:34,cacheReadTokens:41,outputTokens:3}}})
  events['session/event'](session,{type:'assistant/attempt',data:{stream:[{type:'chunk',chunk:{type:'usage',usage:{inputTokens:2,outputTokens:1}}}]}})
  const view=await api('context')
  assert.equal(view.sessions[0].managed,true)
  assert.equal(view.sessions[0].isolated,false)
  assert.deepEqual(view.sessions[0].injected.entries[0].topics,['户外'])
  assert.equal(view.trend.length,14)
  assert.deepEqual(view.trend.at(-1),{day:today,input:36,output:4,cache:41,requests:2})
  assert.doesNotMatch(JSON.stringify(view),/今天去散步|喜欢徒步/)
  await api('rotate',{id:qq,queued:true})
  assert.equal((await api('context')).sessions[0].due,'manual')
  await api('rotate',{id:qq,queued:false})
  await api('compact',{id:qq},409)
  ctx.get=name=>name==='compaction'?{compactNow:async()=>({shadowedTokenCount:125})}:null
  assert.equal((await api('compact',{id:qq})).tokens,125)
  events['session/event'](session,{type:'session/closed'})
  await api('rotate',{id:qq,queued:true},409)
})
function collect(a){
  const id=a.append(qq,'user','常喝茉莉花茶','private:123456:1',null,dayMs(yesterday),'qq')
  a.append(qq,'assistant','收到',null,id,dayMs(yesterday)+1)
  const job=a.next()
  a.commit({digest:job.digest,summary:'饮品是茉莉花茶',changes:[{subject:'饮品',value:'茉莉花茶',day:yesterday,quote:'常喝茉莉花茶'}]})
  a.append('feishu-oc_owner-abc','user','去杭州','feishu:oc_owner:om_2',null,Date.now(),'feishu')
}

test('a version 2 database upgrades once and keeps its earlier facts, reports, evidence and indexes',t=>{
  const dir=mkdtempSync(join(tmpdir(),'memory-migrate-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  const path=join(dir,'memory.db')
  let store=new MemoryStore(path)
  try{
    collect(new Archive(store,'123456'))
    store.db.exec(`
      DROP INDEX facts_pin;
      ALTER TABLE facts DROP COLUMN pinned;
      ALTER TABLE facts DROP COLUMN category;
      ALTER TABLE revisions DROP COLUMN source_id;
      ALTER TABLE revisions DROP COLUMN subject_label;
      DROP TABLE memory_blocks;
      UPDATE meta SET value='2' WHERE key='schemaVersion';
    `)
  }finally{store.close()}
  for(let i=0;i<2;i++){
    store=new MemoryStore(path)
    try{
      const a=new Archive(store,'123456')
      assert.equal(store.meta('schemaVersion'),'3')
      const fact=a.db.prepare('SELECT * FROM facts').get()
      assert.equal(fact.pinned,0)
      assert.equal(fact.category,'未分类')
      assert.equal(a.db.prepare('SELECT subject_label FROM revisions').get().subject_label,'饮品')
      assert.equal(a.recall('茉莉').reports.length,1)
      assert.equal(a.db.prepare("SELECT count(*) n FROM facts_fts WHERE facts_fts MATCH '茉莉花'").get().n,1)
      assert.equal(a.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
    }finally{store.close()}
  }
})

test('owner route accepts only panel JSON, limits payloads and never caches private results',async t=>{
  const {request,api,route}=await fixture(t)
  assert.deepEqual(route.methods,['POST'])
  assert.equal((await request({action:'overview'},{headers:{'content-type':'application/json'}})).status,403)
  assert.equal((await request({action:'overview'},{headers:{...headers,'sec-fetch-site':'cross-site'}})).status,403)
  assert.equal((await request({action:'overview'},{headers:{...headers,'content-type':'text/plain'}})).status,415)
  assert.equal((await request(null,{body:'{'})).status,400)
  assert.equal((await request({action:'facts',q:'x'.repeat(70000)})).status,413)
  assert.match((await request({action:'overview'})).headers.get('cache-control'),/no-store/)
  await api('constructor',{},400)
  await api('calendar',{month:'2026-13'},400)
  await api('episodes',{day:'2025-02-29'},400)
  await api('facts',{page:-1},400)
})
test('statistics, calendar, channel and date filters and searchable reports agree with recorded input',async t=>{
  const {api,memory}=await fixture(t)
  collect(memory)
  const data=await api('overview')
  assert.equal(data.episodes,3)
  assert.equal(data.facts,1)
  assert.equal(data.reports,1)
  assert.equal(data.channels.qq.count,2)
  assert.equal(data.channels.feishu.count,1)
  assert.equal(data.trend.length,14)
  assert.equal(data.trend.at(-1).feishu,1)
  const calendar=await api('calendar',{month:yesterday.slice(0,7)})
  const day=calendar.days.find(x=>x.day===yesterday)
  assert.equal(day.count,2)
  assert.equal(day.report,'饮品是茉莉花茶')
  assert.equal((await api('episodes',{day:yesterday,channel:'qq',q:'茉莉'})).total,1)
  assert.equal((await api('episodes',{channel:'feishu'})).items[0].text,'去杭州')
  assert.equal((await api('reports',{kind:'day',q:'花茶'})).items[0].start,yesterday)
  assert.equal((await api('reports',{kind:'month'})).total,0)
  assert.equal((await api('facts',{q:"' OR 1=1"})).total,0)
  assert.equal((await api('facts',{q:'%'})).total,0)
})
test('create, classify, edit, pin, trace revisions and reject conflicting or stale writes',async t=>{
  const {api,memory}=await fixture(t)
  collect(memory)
  const old=(await api('facts')).items[0]
  const history=await api('history',{id:old.id})
  assert.equal(history.items[0].evidence,'常喝茉莉花茶')
  assert.equal(history.items[0].sources[0].channel,'qq')
  const changed=await api('save',{...old,subject:'喝茶',text:'改喝白茶',category:'兴趣偏好',pinned:true})
  await api('save',{...old,text:'过期修改'},409)
  await api('save',{subject:'喝茶',text:'重复'},409)
  await api('save',{subject:'空白',text:'  '},400)
  await api('save',{subject:'太长',text:'a'.repeat(401)},400)
  for(let i=0;i<13;i++) await api('save',{subject:'话题'+i,text:'内容'+i})
  assert.equal((await api('facts',{category:'兴趣偏好'})).items[0].text,'改喝白茶')
  assert.equal((await api('facts',{page:2})).total,14)
  assert.ok((await api('facts',{page:2})).items.length>0)
  assert.equal(memory.recall().facts[0].text,'改喝白茶')
  assert.match(memory.prompt('feishu'),/改喝白茶/)
  const rows=(await api('history',{id:changed.id})).items
  assert.deepEqual(rows.map(x=>x.body),['改喝白茶','茉莉花茶'])
  assert.deepEqual(rows.map(x=>x.subject_label),['喝茶','饮品'])
  assert.equal(rows[0].report,'manual')
  await api('save',{...changed,pinned:false})
  assert.equal((await api('facts',{pinned:true})).total,0)
})
test('confirmed removal clears evidence, linked replies, affected summaries and FTS without losing another day',async t=>{
  const {api,memory:a}=await fixture(t)
  collect(a)
  const fact=(await api('facts')).items[0]
  const preview=await api('previewDelete',fact)
  assert.equal(preview.messages,2)
  assert.equal(preview.reports,1)
  await api('delete',{...fact,withSources:true},400)
  await api('delete',{...fact,withSources:true,confirm:preview.confirm})
  assert.equal(a.store.stats().episodes,1)
  assert.equal(a.store.stats().facts,0)
  assert.equal(a.store.stats().diary,0)
  assert.equal(a.recall('茉莉').reports.length,0)
  assert.equal(a.recent()[0].text,'去杭州')
  for(const table of ['facts_fts','episodes_fts','diary_fts','revisions']){
    assert.equal(a.db.prepare('SELECT count(*) n FROM '+table+" WHERE "+(table==='revisions'?'evidence':'text')+" LIKE '%茉莉%'").get().n,0)
  }
  assert.equal(a.append(qq,'user','常喝茉莉花茶','private:123456:1',null,Date.now(),'qq'),undefined)
})
test('fact-only deletion retains raw history and prevents older reports re-creating the same subject',async t=>{
  const {api,memory:a}=await fixture(t)
  const f=await api('save',{subject:'饮品',text:'白茶'})
  const {confirm}=await api('previewDelete',f)
  await api('delete',{...f,confirm,withSources:false})
  a.append(qq,'user','喝白茶',null,null,dayMs(yesterday))
  a.commit({digest:a.next().digest,summary:'饮品',changes:[{subject:'饮品',value:'白茶',quote:'喝白茶',day:yesterday}]})
  assert.equal(a.store.stats().facts,0)
  assert.equal(a.store.stats().episodes,1)
})
test('a repeated quote across platforms cannot silently select a message for removal',async t=>{
  const {api,memory:a}=await fixture(t)
  a.append(qq,'user','常喝白茶',null,null,dayMs(yesterday))
  a.append('feishu-oc_test-abc','user','也常喝白茶',null,null,dayMs(yesterday)+1)
  a.commit({digest:a.next().digest,summary:'白茶',changes:[{day:yesterday,subject:'饮品',value:'白茶',quote:'常喝白茶'}]})
  const f=(await api('facts')).items[0]
  const preview=await api('previewDelete',f)
  assert.equal(preview.ambiguous,true)
  assert.equal((await api('history',f)).items[0].sources.length,2)
  await api('delete',{...f,confirm:preview.confirm,withSources:true},409)
  assert.equal(a.store.stats().episodes,2)
})
test('shared or legacy evidence cannot be removed with another fact or a stale confirmation',async t=>{
  const {api,memory:a}=await fixture(t)
  const id=a.append(qq,'user','周末读书喝茶',null,null,dayMs(yesterday))
  const changes=['读书','喝茶'].map(value=>({value,day:yesterday,subject:value,quote:value}))
  a.commit({digest:a.next().digest,summary:'爱好',changes})
  a.db.exec('UPDATE revisions SET source_id=NULL')
  const [first,second]=(await api('facts')).items
  const preview=await api('previewDelete',first)
  assert.equal(preview.shared,true)
  await api('delete',{...first,confirm:preview.confirm,withSources:true},409)
  const other=await api('previewDelete',second)
  await api('delete',{...second,confirm:other.confirm,withSources:false})
  const current=await api('previewDelete',first)
  assert.equal(current.shared,false)
  assert.equal(current.messages,1)
  a.append(qq,'assistant','好的',null,id,dayMs(yesterday)+1)
  await api('delete',{...first,confirm:current.confirm,withSources:true},409)
  assert.equal(a.store.stats().episodes,2)
})
test('linked removal invalidates an entire day, its week and month, keeping all other sources',async t=>{
  const {api,memory:a}=await fixture(t)
  const day=shift(today,-65)
  a.append(qq,'user','喜欢摄影',null,null,dayMs(day))
  a.append(qq,'user','练吉他',null,null,dayMs(day)+1)
  for(let job=a.next();job;job=a.next()){
    a.commit({digest:job.digest,summary:'摄影与吉他',changes:job.kind==='day'?[{day,subject:'兴趣',value:'摄影',quote:'摄影'}]:[]})
  }
  assert.equal((await api('reports',{day})).total,3)
  const f=(await api('facts')).items[0]
  const preview=await api('previewDelete',f)
  assert.equal(preview.reports,3)
  await api('delete',{...f,confirm:preview.confirm,withSources:true})
  assert.equal((await api('reports',{day})).total,0)
  assert.deepEqual(a.next().items.map(x=>x.text),['练吉他'])
})
test('an external settings edit cannot be overwritten from stale runtime values after refreshing the panel',async t=>{
  const {api,config}=await fixture(t)
  writeFileSync(config,JSON.stringify({ownerQQ:'123456',recordGroups:false}))
  const state=(await api('settings')).config
  assert.equal(state.changedExternally,true)
  await api('configure',state,409)
  assert.equal(JSON.parse(readFileSync(config,'utf8')).recordGroups,false)
})
test('manual execution dispatches only the active memory writer, once, with pending work',async t=>{
  const {api,memory,task,calls}=await fixture(t)
  await api('run',{},409)
  memory.append(qq,'user','old',null,null,dayMs(yesterday))
  task.status='paused'
  await api('run',{},409)
  task.status='active';task.executionActive=true
  await api('run',{},409)
  task.executionActive=false
  task.target.create.agentPreset='other'
  await api('run',{},409)
  task.target.create.agentPreset=preset
  await api('run')
  await api('run',{},409)
  assert.deepEqual(calls,[{id:'task'}])
})
test('validated configuration persists unknown fields and refreshes capture, recall and schedule',async t=>{
  const {api,config,memory,events,task}=await fixture(t)
  const initial=(await api('settings')).config
  const settings={...initial,realtime:false,time:'05:15',ownerFeishuChats:['oc_test'],ownerFeishuOpenId:'ou_test',recordGroups:false}
  await api('configure',{...settings,time:'28:00'},400)
  await api('configure',{...settings,ownerFeishuOpenId:''},400)
  await api('configure',{...settings,ownerFeishuChats:['invalid']},400)
  await api('configure',settings)
  await api('configure',initial,409)
  const saved=JSON.parse(readFileSync(config,'utf8'))
  assert.equal(saved.futureOption,7)
  assert.equal(saved.ownerQQ,'123456')
  assert.equal(saved.time,'05:15')
  assert.equal(task.time,'05:15:00')
  assert.equal(memory.realtime,false)
  const fs={id:'feishu-oc_test-abcd'}
  events['session/event'](fs,{type:'user/message',data:{content:[{type:'text',text:'新消息'}],source:{kind:'user',feishu:{chatId:'oc_test',senderId:'ou_test',chatType:'p2p',messageId:'om_new'}}}})
  events['session/event']({id:'onebot-group-11111'},{type:'user/message',data:{content:[{type:'text',text:'12:12 小王（QQ 123456，成员）在群里@了你，这条编号 3：\n　　跳过'}],source:{kind:'plugin:dsh-onebot'}}})
  assert.equal(memory.store.stats().episodes,1)
  assert.equal(memory.recent().length,0)
})
test('SQLite snapshots restore atomically, include a rollback copy, reject unknown paths and foreign identities',async t=>{
  const {api,memory,dir,task}=await fixture(t)
  collect(memory)
  const {name}=await api('backup')
  assert.equal((await api('settings')).backups[0].name,name)
  await api('save',{subject:'临时',text:'新增'})
  await api('restore',{name},400)
  await api('restore',{name:'../memory.db',confirm:'../memory.db'},400)
  task.executionActive=true
  await api('restore',{name,confirm:name},409)
  task.executionActive=false
  const result=await api('restore',{name,confirm:name})
  assert.equal(memory.store.stats().facts,1)
  assert.equal(memory.recall('茉莉').facts.length,1)
  assert.equal(memory.db.prepare("SELECT count(*) n FROM facts_fts WHERE facts_fts MATCH '茉莉花'").get().n,1)
  assert.equal((await api('settings')).backups.length,2)
  await api('restore',{name:result.rollback,confirm:result.rollback})
  assert.equal(memory.store.stats().facts,2)
  const other=new DatabaseSync(join(dir,'backups',name))
  other.exec("UPDATE meta SET value='other' WHERE key='identity'")
  other.close()
  await api('restore',{name,confirm:name},409)
  assert.equal(memory.store.stats().facts,2)
})
test('a mid-restore failure rolls back earlier table replacements and preserves the current index',async t=>{
  const {api,memory}=await fixture(t)
  collect(memory)
  const {name}=await api('backup')
  await api('save',{subject:'新事实',text:'今日读书'})
  memory.db.exec("CREATE TEMP TRIGGER fail_restore BEFORE INSERT ON main.reports BEGIN SELECT RAISE(ABORT,'test rollback'); END")
  await api('restore',{name,confirm:name},500)
  assert.equal(memory.store.stats().facts,2)
  assert.equal(memory.db.prepare("SELECT count(*) n FROM facts_fts WHERE facts_fts MATCH '今日读'").get().n,1)
  assert.equal(memory.db.prepare('PRAGMA integrity_check').get().integrity_check,'ok')
  assert.equal((await api('settings')).backups.length,2)
})
