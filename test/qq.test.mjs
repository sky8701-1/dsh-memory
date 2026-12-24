import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {MemoryStore} from '../lib/store.js'
import {Archive,periods,localDate} from '../lib/periods.js'
import {recorder,parse} from '../lib/qq.js'
import {apply,preset} from '../lib/host.js'
import {ensureTask,TASK_TITLE} from '../lib/task.js'

delete process.env.DSH_MEMORY_OWNER_QQ
const owner='123456',other='999999'
const dm={id:'onebot-private-'+owner+'-abc'},group={id:'onebot-group-99444'}
const raw=(id=owner,mid=1)=>'[14:23] <user_message qq="'+id+'" nickname="我" mid="'+mid+'">\n我喝茶\n</user_message>'
const plain=(id=owner)=>'12:12 小王（QQ '+id+'，成员）在群里@了你，这条编号 3：\n　　我喝咖啡'
const user=(text,kind='plugin:dsh-onebot')=>({type:'user/message',data:{source:{kind},content:[{type:'text',text}]}})
const feishuConfig={ownerFeishuChats:['oc_owner'],ownerFeishuOpenId:'ou_owner'}
function feishu(text,fields={}){
  const e=user(text,'user')
  e.data.source.feishu={chatType:'p2p',chatId:'oc_owner',senderId:'ou_owner',messageId:'om_1',...fields}
  return e
}
const answer={type:'assistant/message',data:{message:{content:[{type:'text',text:'知道了'}]}}}
const create=()=>new Archive(new MemoryStore(':memory:'),owner)
const ts=day=>Date.parse(day+'T03:00Z')
const at=ts('2027-02-01')
test('sender checks, child, unrelated sources, duplicate, reply pairing, silence, group interleaving',()=>{
  const a=create(),r=recorder(a,owner)
  r(dm,user(raw(),'user'))
  r({...dm,header:{parentSession:'x'}},user(raw()))
  r(group,user(raw()))
  r(dm,user(raw(other)))
  r(dm,answer)
  r(dm,user(raw()))
  r(dm,answer)
  r(dm,{type:'turn/end'})
  r(dm,answer)
  r(dm,user(raw()))
  r(dm,answer)
  r(group,user(plain()))
  r(group,answer)
  r(group,user(plain(other)+'\n　　'+plain()))
  r(group,answer)
  r(group,user(plain().replace('编号 3','编号 5').replace('我喝咖啡','[引用]B:秘密\n　　谢谢')))
  r(group,{type:'assistant/message',data:{message:{content:[{type:'text',text:'[[不回]]'}]}}})
  assert.deepEqual(a.db.prepare('SELECT text FROM episodes ORDER BY rowid').all().map(x=>x.text),['我喝茶','知道了','我喝咖啡','知道了','谢谢'])
})
test('DSH metadata user messages do not break reply pairing',()=>{
  const a=create(),r=recorder(a,owner)
  r(dm,user(raw()))
  for(const kind of ['time-context','runtime-context','agent-instructions','skill-catalog']) r(dm,user('meta',kind))
  r(dm,answer)
  r(dm,user(raw(owner,2)))
  r(dm,user('typed in the Web UI','user'))
  r(dm,answer)
  // The QQ input itself is recorded; only the reply to the Web input must
  // not be paired with it.
  assert.deepEqual(a.db.prepare('SELECT text FROM episodes ORDER BY rowid').all().map(x=>x.text),['我喝茶','知道了','我喝茶'])
})
test('Feishu owner chat records but other chats stay excluded',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig)
  const fs={id:'feishu-oc_owner-2fad5220'}
  r(fs,feishu('我在飞书说喜欢喝茶'))
  for(const kind of ['time-context','runtime-context','agent-instructions']) r(fs,user('meta',kind))
  r(fs,answer)
  r({id:'feishu-oc_other-2fad5220'},feishu('别人说的话',{chatId:'oc_other',messageId:'om_2'}))
  r({id:'feishu-oc_other-2fad5220'},answer)
  r(fs,feishu('/new',{messageId:'om_3'}))
  assert.deepEqual(a.db.prepare('SELECT text FROM episodes ORDER BY rowid').all().map(x=>x.text),['我在飞书说喜欢喝茶','知道了'])
})
test('Feishu rejects missing identity, groups and mismatched metadata even on a listed chat',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig)
  const fs={id:'feishu-oc_owner-2fad5220'}
  r(fs,user('plain Web input ou_owner p2p','user'))
  for(const fields of [{chatType:'group'},{chatId:'oc_other'},{senderId:'ou_other'},
    {senderId:undefined},{chatType:undefined},{messageId:undefined},{messageId:''}]){
    r(fs,feishu('wrong',fields))
    r(fs,answer)
  }
  recorder(a,owner,{ownerFeishuChats:['oc_owner']})(fs,feishu('missing configured sender'))
  r({...fs,header:{parentSession:'x'}},feishu('child'))
  assert.equal(a.store.stats().episodes,0)
})
test('Feishu message ID survives session rotation and reload, without merging identical new messages',()=>{
  const a=create(),config=feishuConfig
  const fs={id:'feishu-oc_owner-aaa'},rotated={id:'feishu-oc_owner-bbb'}
  const r=recorder(a,owner,config)
  r(fs,feishu('同一句'));r(fs,answer)
  const again=recorder(new Archive(a.store,owner),owner,config)
  again(rotated,feishu('同一句'));again(rotated,answer)
  again(rotated,feishu('同一句',{messageId:'om_2'}));again(rotated,answer)
  assert.deepEqual(a.db.prepare('SELECT text FROM episodes ORDER BY rowid').all().map(x=>x.text),['同一句','知道了','同一句','知道了'])
})
test('a rejected Feishu input cancels the previous reply link',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig)
  const fs={id:'feishu-oc_owner-abc'}
  r(fs,feishu('本人'))
  r(fs,feishu('另一人',{senderId:'ou_other',messageId:'om_2'}))
  r(fs,answer)
  assert.deepEqual(a.db.prepare('SELECT text FROM episodes').all().map(x=>x.text),['本人'])
})
test('redelivery before the first response keeps the link and duplicate DSH assistant IDs are ignored',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig)
  const fs={id:'feishu-oc_owner-abc'}
  const reply={type:'assistant/message',data:{message:{...answer.data.message,id:'dsh-message-1'}}}
  r(fs,feishu('周末看电影'))
  r(fs,feishu('周末看电影'))
  r(fs,reply)
  r(fs,reply)
  const rows=a.db.prepare('SELECT e.text,q.id,q.reply_to FROM episodes e JOIN qq_log q ON e.id=q.id ORDER BY e.rowid').all()
  assert.deepEqual(rows.map(x=>x.text),['周末看电影','知道了'])
  assert.equal(rows[1].reply_to,rows[0].id)
})
test('a different QQ target cannot receive a private grant through mixed-case session names',()=>{
  const a=create(),r=recorder(a,owner)
  r({id:'onebot-PRIVATE-999999'},user(raw()))
  assert.equal(a.store.stats().episodes,0)
})
test('dates remain usable but labelled credentials and standalone verification codes stay out of recent',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig)
  const fs={id:'feishu-oc_owner-abc'}
  for(const [i,text] of ['2026 年要学吉他','432198','密码 123','token: abc','API key: abc'].entries()){
    r(fs,feishu(text,{messageId:'om_'+i}),at)
  }
  assert.deepEqual(a.recent('',at).map(x=>x.text),['2026 年要学吉他'])
})
test('live recall is immediate, private, timestamped, searchable and separate from durable facts',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig),fs={id:'feishu-oc_owner-aaa'}
  const t=ts('2026-12-22')
  r(fs,feishu('刚买了蓝色笔记本'),t)
  r(fs,answer,t+1)
  r(group,user(plain()),t+2)
  r(dm,user(raw()),t+3)
  r(dm,user(raw(owner,2).replace('我喝茶','验证码是 123456')),t+4)
  r(fs,feishu('api_key = private',{messageId:'om_2'}),t+5)
  a.append(fs.id,'user','旧版未验证',null,null,t+6)
  const result=new Archive(a.store,owner).recall('',t+7)
  assert.deepEqual(result.facts,[])
  assert.deepEqual(result.reports,[])
  assert.deepEqual(result.recent,[
    {channel:'qq',at:t+3,text:'我喝茶'},
    {channel:'feishu',at:t,text:'刚买了蓝色笔记本'}
  ])
  assert.deepEqual(a.recall('笔记本',t+7).recent,[result.recent[1]])
  assert.deepEqual(a.recall('咖啡',t+7).recent,[])
  assert.deepEqual(a.recall('',t+49*3600000).recent,[])
})
test('recent private input crosses midnight, then retires atomically on the final daily report',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig)
  const t=Date.parse('2026-12-22T15:59:00Z'),later=t+120000
  r(dm,user(raw()),t)
  r({id:'feishu-oc_owner-aaa'},feishu('新一天'),later)
  const job=a.next(later)
  const changes=[{subject:'饮品',value:'茶',quote:'我喝茶',day:'2026-12-22'}]
  assert.throws(()=>a.commit({digest:job.digest,summary:'茶',changes:[{...changes[0],quote:'虚构'}]},later),/引用/)
  assert.equal(a.recall('',later).recent?.length,2)
  a.commit({digest:job.digest,summary:'我喝茶',changes},later)
  const result=a.recall('',later)
  assert.equal(result.facts[0].text,'茶')
  assert.deepEqual(result.recent.map(x=>x.text),['新一天'])
})
test('recent context is bounded and can be turned off without disabling daily collection',()=>{
  const a=create(),r=recorder(a,owner,feishuConfig),fs={id:'feishu-oc_owner-aaa'}
  for(let i=0;i<12;i++)r(fs,feishu(i+'文'.repeat(500)+'末尾',{messageId:'om_'+i}),at+i)
  const result=a.recall('',at+12)
  assert.equal(result.recent?.length,8)
  assert.ok(result.recent[0].text.startsWith('11文'))
  assert.ok(result.recent.every(x=>x.text.length<=240))
  assert.ok(a.recall('末尾',at+12).recent[0].text.includes('末尾'))
  const off=new Archive(a.store,owner,'Asia/Shanghai',{realtime:false})
  assert.deepEqual(off.recall('',at+12).recent,[])
  recorder(off,owner)(dm,user(raw()),at+13)
  assert.equal(off.store.stats().episodes,13)
  assert.deepEqual(a.recall('喝茶',at+14).recent,[])
})
test('tag, plain, goal, uncertain envelopes',()=>{
  assert.equal(parse('【当前目标】学习\n'+raw()).sender,owner)
  assert.equal(parse('[12:10 王(123456)·成员][@我] '+raw().slice(8)).group,true)
  assert.equal(parse('[12:10 王(999999)·成员][@我] '+raw().slice(8)),undefined)
  assert.equal(parse('14:12 我（QQ 123456）私聊你：\n　　你好').group,false)
  assert.equal(parse(raw()+'\n'+raw()),undefined)
  assert.equal(parse(plain()+'\n'+plain()),undefined)
})
test('Shanghai timezone, leap year and week crossing calendar year',()=>{
  assert.equal(localDate(Date.parse('2026-12-31T16:01Z'),'Asia/Shanghai'),'2027-01-01')
  assert.deepEqual(periods('2024-02-23')[2],['month','2024-02-01','2024-03-01'])
  assert.deepEqual(periods('2027-01-01')[1],['week','2026-12-28','2027-01-04'])
})
test('past due periods, cross-month, fact correction, idempotence and rollback',()=>{
  const a=create()
  for(const [d,t] of [['2026-12-31','我喝茶'],['2027-01-01','我改喝水']])a.append(dm.id,'user',t,null,null,ts(d))
  assert.equal(a.next(ts('2026-12-31')),null)
  const first=a.next(at)
  const bad={digest:first.digest,summary:'记录',changes:[{subject:'饮品',value:'茶',quote:'我喝茶',day:first.start},{subject:'虚构',value:'X',quote:'编造',day:first.start}]}
  assert.throws(()=>a.commit(bad,at),/引用/)
  assert.equal(a.store.stats().facts,0)
  assert.equal(a.store.stats().diary,0)
  const jobs=[]
  for(let j=a.next(at);j;j=a.next(at)){
    const summary=j.items.map(x=>x.text).join(',')
    jobs.push([j.kind,summary])
    a.commit({digest:j.digest,summary,changes:j.kind==='day'?[{subject:'饮品',value:summary,day:j.start,quote:summary}]:[]},at)
    assert.throws(()=>a.commit({digest:j.digest,summary},at),/已完成/)
  }
  assert.deepEqual(jobs,[['day','我喝茶'],['month','我喝茶'],['day','我改喝水'],['week','我喝茶,我改喝水'],['month','我改喝水']])
  assert.equal(a.recall().facts[0].text,'我改喝水')
  assert.equal(a.store.stats().facts,1)
  assert.equal(a.db.prepare('SELECT count(*) n FROM revisions').get().n,2)
})
test('500+ messages and long inputs, no silent truncation, resumable reduction',()=>{
  const a=create()
  for(let i=0;i<505;i++) a.append(dm.id,'user','文字'.repeat(15)+i,null,null,ts('2027-01-04'))
  a.append(dm.id,'user','x'.repeat(66000),null,null,ts('2027-01-04'))
  let chars=0,n=0
  const time=ts('2027-01-05')
  for(let job=a.next(time);job;job=a.next(time)){
    if(!job.level) chars+=job.items.reduce((s,x)=>s+x.text.length,0)
    a.commit({digest:job.digest,summary:'y'.repeat(2950)},time)
    assert.ok(++n<40)
  }
  assert.ok(n>6)
  assert.equal(chars,a.db.prepare('SELECT sum(length(text)) AS n FROM episodes').get().n)
  assert.equal(a.store.stats().diary,1)
})
test('an old active task is updated once in place, and a paused task stays paused',async()=>{
  const task={id:'before',title:TASK_TITLE,prompt:'QQ-Memory-v1',time:'02:00:00',kind:'daily',timeZone:'Asia/Shanghai',active:false}
  const changes=[]
  const schedule={catalog:async()=>[task],edit:async({id,patch})=>{
    changes.push(id)
    return Object.assign(task,patch)
  }}
  const options={agentPreset:preset,cwd:'writer'}
  await ensureTask(schedule,options)
  assert.equal(changes.length,0)
  task.active=true
  await ensureTask(schedule,options)
  await ensureTask(schedule,options)
  assert.deepEqual(changes,['before'])
})
test('DSH mock: schedule, scoped writer, chat isolation, private lookup and reload',async()=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-qq-test-'))
  const listeners={},tools={},teardown=[],tasks=[]
  const schedule={catalog:async()=>tasks,create:async t=>{
    tasks.push({id:'one',...t,kind:'daily',time:'02:00:00.000',timeZone:'Asia/Shanghai'});return tasks[0]}}
  const ctx={
    logger:{warn:console.warn},tools:{restrict({allow}){assert.deepEqual(allow,[]);return ()=>{}},register(t){tools[t.name]=t;return ()=>delete tools[t.name]}},
    effect(fn){teardown.push(fn())},inject(keys,fn){if(keys.includes('schedule'))assert.ok(keys.includes('sessionController'));fn(ctx)},on(key,fn){listeners[key]=fn;return ()=>{}},
    agentPresets:{register:async p=>{assert.equal(p.id,preset);return ()=>{}},composedPreset:()=>preset},
    schedule,get:k=>k==='tools'?ctx.tools:undefined,
    systemPrompt:{getSectionOrder:()=>10,section:s=>{ctx.prompt=s;return ()=>{}}}}
  try{
    writeFileSync(join(dir,'config.json'),JSON.stringify({ownerQQ:owner,...feishuConfig}))
    const {memory}=apply(ctx,{dataDir:dir})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(tasks.length,1);assert.equal(memory.store.meta('scheduleStatus'),'active')
    assert.equal(tasks[0].target.create.agentPreset,preset)
    await ensureTask(schedule,{cwd:join(dir,'writer'),agentPreset:preset})
    assert.equal(tasks.length,1);assert.equal(memory.store.meta('scheduleStatus'),'active')
    const claim=(session,event)=>listeners['agent/inbox/claimed']({agent:{session},message:event.data,turn:1})
    claim(dm,user(raw()))
    listeners['session/event'](dm,user(raw()))
    const day='2025-03-01'
    memory.append(dm.id,'user','我喝茶',null,null,ts(day))
    const writer={id:'job',session:{id:'job',header:{cwd:join(dir,'writer')}},ctx}
    listeners['agent/created']({agent:writer})
    const call=async(name,args,agent)=>JSON.parse((await tools[name].execute(args,{agent})).result)
    assert.ok((await call('qq_memory_next',{},group)).blocked)
    const {digest}=await call('qq_memory_next',{},writer)
    assert.ok(digest)
    assert.ok((await call('qq_memory_commit',{digest,summary:'我喝茶',changes:JSON.stringify([{subject:'饮品',value:'茶',day,quote:'我喝茶'}])},writer)).saved)
    assert.equal(ctx.prompt.text({agent:group}),'')
    assert.ok(ctx.prompt.text({agent:dm}).includes('饮品'))
    assert.ok((await call('qq_memory_recall',{},group)).blocked)
    assert.equal((await call('qq_memory_recall',{},dm)).facts.length,1)
    // A new private session for the same owner reads the same global memory;
    // a Web/other session still cannot read it.
    const dm2={id:'onebot-private-'+owner+'-new'}
    claim(dm2,user(raw(owner,2)))
    assert.ok(ctx.prompt.text({agent:dm2}).includes('饮品'))
    assert.equal((await call('qq_memory_recall',{},dm2)).facts.length,1)
    // Feishu owner chat shares the long-term memory; other Feishu chats stay private.
    const fmd={id:'feishu-oc_owner-2fad5220'}
    assert.equal(ctx.prompt.text({agent:fmd}),'')
    assert.ok((await call('qq_memory_recall',{},fmd)).blocked)
    const fsMessage=feishu('我在飞书说也喜欢喝茶')
    claim(fmd,fsMessage)
    assert.ok(ctx.prompt.text({agent:fmd}).includes('饮品'))
    assert.ok(ctx.prompt.text({agent:fmd}).includes('我喝茶'))
    listeners['session/event'](fmd,fsMessage)
    assert.ok(ctx.prompt.text({agent:dm2}).includes('我在飞书说也喜欢喝茶'))
    assert.ok(!ctx.prompt.text({agent:fmd}).includes('我在飞书说也喜欢喝茶'))
    const live=await call('qq_memory_recall',{query:'飞书'},dm2)
    assert.deepEqual(live.recent.map(x=>x.text),['我在飞书说也喜欢喝茶'])
    assert.equal((await call('qq_memory_recall',{},fmd)).facts.length,1)
    for(const session of [dm,fmd]){
      const child={...session,header:{parentSession:'parent'}}
      claim(child,session===dm?user(raw()):fsMessage)
      assert.equal(ctx.prompt.text({agent:{session:child}}),'')
      assert.equal(ctx.prompt.text({scope:child}),'')
      assert.ok((await call('qq_memory_recall',{},{session:child})).blocked)
      assert.ok((await call('qq_memory_recall',{},child)).blocked)
      assert.ok(ctx.prompt.text({agent:{session}}).includes('饮品'))
    }
    listeners['session/event'](fmd,{type:'turn/end'})
    assert.equal(ctx.prompt.text({agent:fmd}),'')
    assert.ok((await call('qq_memory_recall',{},fmd)).blocked)
    for(const bad of [feishu('群消息',{chatType:'group'}),feishu('他人',{senderId:'ou_other'}),user('Web','user')]){
      listeners['session/event'](fmd,{type:'turn/start'})
      claim(fmd,bad)
      assert.equal(ctx.prompt.text({agent:fmd}),'')
      listeners['session/event'](fmd,bad)
      assert.ok((await call('qq_memory_recall',{},fmd)).blocked)
    }
    const fmdOther={id:'feishu-oc_other-2fad5220'}
    assert.equal(ctx.prompt.text({agent:fmdOther}),'')
    assert.ok((await call('qq_memory_recall',{},fmdOther)).blocked)
    const web={id:'session-other'}
    assert.equal(ctx.prompt.text({agent:web}),'')
    assert.ok((await call('qq_memory_recall',{},web)).blocked)
    for(const stop of teardown.reverse())stop?.()
    teardown.length=0
    const restored=new MemoryStore(join(dir,'memory.db'))
    assert.equal(new Archive(restored,owner).recall().facts.length,1)
    assert.throws(()=>new Archive(restored,other),/不匹配/)
    restored.close()
  }finally{for(const stop of teardown.reverse())stop?.();rmSync(dir,{recursive:true,force:true})}
})
