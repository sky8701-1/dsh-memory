import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {MemoryStore} from '../lib/store.js'
import {Archive,periods,localDate} from '../lib/periods.js'
import {recorder,parse} from '../lib/qq.js'
import {apply,preset} from '../lib/host.js'
import {ensureTask} from '../lib/task.js'

const owner='123456',other='999999'
const dm={id:'onebot-private-'+owner+'-abc'},group={id:'onebot-group-99444'}
const raw=(id=owner,mid=1)=>'[14:23] <user_message qq="'+id+'" nickname="我" mid="'+mid+'">\n我喝茶\n</user_message>'
const plain=(id=owner)=>'12:12 小王（QQ '+id+'，成员）在群里@了你，这条编号 3：\n　　我喝咖啡'
const user=(text,kind='plugin:dsh-onebot')=>({type:'user/message',data:{source:{kind},content:[{type:'text',text}]}})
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
  const a=create(),r=recorder(a,owner,{feishuChats:['oc_owner']})
  const fs={id:'feishu-oc_owner-2fad5220'}
  r(fs,user('我在飞书说喜欢喝茶','user'))
  for(const kind of ['time-context','runtime-context','agent-instructions']) r(fs,user('meta',kind))
  r(fs,answer)
  r({id:'feishu-oc_other-2fad5220'},user('别人说的话','user'))
  r({id:'feishu-oc_other-2fad5220'},answer)
  r(fs,user('/new','user'))
  assert.deepEqual(a.db.prepare('SELECT text FROM episodes ORDER BY rowid').all().map(x=>x.text),['我在飞书说喜欢喝茶','知道了'])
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
    writeFileSync(join(dir,'config.json'),JSON.stringify({ownerQQ:owner,ownerFeishuChats:['oc_owner']}))
    const {memory}=apply(ctx,{dataDir:dir})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(tasks.length,1);assert.equal(memory.store.meta('scheduleStatus'),'active')
    assert.equal(tasks[0].target.create.agentPreset,preset)
    await ensureTask(schedule,{cwd:join(dir,'writer'),agentPreset:preset})
    assert.equal(tasks.length,1);assert.equal(memory.store.meta('scheduleStatus'),'active')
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
    assert.ok(ctx.prompt.text({agent:dm2}).includes('饮品'))
    assert.equal((await call('qq_memory_recall',{},dm2)).facts.length,1)
    // Feishu owner chat shares the long-term memory; other Feishu chats stay private.
    const fmd={id:'feishu-oc_owner-2fad5220'}
    listeners['session/event'](fmd,user('我在飞书说也喜欢喝茶','user'))
    assert.ok(ctx.prompt.text({agent:fmd}).includes('饮品'))
    assert.equal((await call('qq_memory_recall',{},fmd)).facts.length,1)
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
