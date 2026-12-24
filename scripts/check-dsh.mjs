import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import * as memory from '../lib/host.js'
import {routeQQ,routeFeishu} from '../lib/bridge-routes.js'
import {ContextManager} from '../lib/context.js'
import {MemoryStore} from '../lib/store.js'

if(!process.argv[2]) throw Error('用法 node scripts/check-dsh.mjs <DSH 安装目录>')
delete process.env.DSH_MEMORY_OWNER_QQ
const require=createRequire(resolve(process.argv[2],'package.json'))
const dep=name=>import(pathToFileURL(require.resolve('@deepseek-ai/'+name)))
const {Context}=await dep('cordis')
const {SessionStore}=await dep('dsh-session')
const {SystemPrompt,renderPrompt}=await dep('dsh-system-prompt')
const {createUserMessage}=await dep('dsh-llm')
const {emitAgentEvent,assembleContextFor}=await dep('dsh-agent')
const {BasicCompactionEngine}=await dep('dsh-compaction-basic')
// Keep DSH's native range selection, summary transaction and flush. Only the
// online provider call is replaced with a deterministic summary.
class OfflineCompaction extends BasicCompactionEngine {
  static inject=['sessions','tokenMeter']
  async summarize(){return {summary:[{type:'text',text:'offline tea summary'}],provider:'test',model:'fixture'}}
}
const tools=await dep('dsh-tools')
const temp=mkdtempSync(join(tmpdir(),'dsh-verify-'))
const ctx=new Context()
writeFileSync(join(temp,'config.json'),JSON.stringify({ownerQQ:'123456',ownerFeishuChats:['oc_owner'],ownerFeishuOpenId:'ou_owner',context:{historyTokens:256}}))
let fiber
try{
  ctx.plugin(SessionStore)
  ctx.plugin((await dep('dsh-session-projection')).default)
  ctx.plugin((await dep('dsh-token-meter')).default)
  ctx.plugin(OfflineCompaction,{auto:false})
  ctx.plugin(SystemPrompt)
  ctx.plugin(tools.default)
  ctx.plugin(await dep('dsh-tool-executor-native'))
  fiber=ctx.plugin(memory,{dataDir:temp})
  await new Promise(resolve=>setImmediate(resolve))
  const session=ctx.sessions.create('feishu-oc_owner-abcd1234')
  const agent={id:session.id,session,ctx,options:{}}
  const message=createUserMessage({content:[{type:'text',text:'I like tea'}],source:{kind:'user',feishu:{chatType:'p2p',chatId:'oc_owner',senderId:'ou_owner',messageId:'om_1'}}})
  session.append('turn/start',{turn:1})
  emitAgentEvent(ctx,agent,'agent/inbox/claimed',{turn:1,message})
  const prompt=async a=>renderPrompt(await ctx.systemPrompt.assemble(assembleContextFor(a)))
  const recall=async a=>{
    const tool=ctx.tools.definitions(a).find(t=>t.name==='qq_memory_recall')
    return JSON.parse((await tool.execute({},{agent:a})).result)
  }
  assert.match(await prompt(agent),/qq_memory_recall/)
  session.append('user/message',message,{surfaceOp:'append'})
  session.append('turn/end',{turn:1,reason:{kind:'completed'}})
  assert.equal((await recall(agent)).blocked,true)
  const qq=ctx.sessions.create('onebot-private-123456-abc')
  const dm={id:qq.id,session:qq,ctx,options:{}}
  const input=createUserMessage({content:[{type:'text',text:'[14:23] <user_message qq="123456" nickname="Test" mid="42">\nI like green\n</user_message>'}],source:{kind:'plugin:dsh-onebot'}})
  qq.append('turn/start',{turn:1})
  assert.doesNotMatch(await prompt(dm),/I like tea/)
  emitAgentEvent(ctx,dm,'agent/inbox/claimed',{turn:1,message:input})
  assert.match(await prompt(dm),/I like tea/)
  assert.equal((await recall(dm)).recent[0].text,'I like tea')
  qq.append('user/message',input,{surfaceOp:'append'})
  session.append('turn/start',{turn:2})
  emitAgentEvent(ctx,agent,'agent/inbox/claimed',{turn:2,message})
  assert.match(await prompt(agent),/I like green/)
  emitAgentEvent(ctx,agent,'agent/inbox/claimed',{turn:2,message:createUserMessage({source:{kind:'user'},content:[{type:'text',text:'web'}]})})
  assert.doesNotMatch(await prompt(agent),/I like green/)
  assert.equal((await recall(agent)).blocked,true)
  console.log('PASS: DSH session, inbox, prompt, tool, two-way recent recall and turn isolation')
  assert.ok(ctx.get('tokenMeter',false))
  const chats=new Map()
  const registry={resetChat:async id=>chats.delete(id)}
  let sequence=0
  const bridge={registry,chats,activeQuestionFor:()=>null,deps:{memoryRoute:t=>ctx.emit('deepmemory/route',t)},
    async ensureChat(id){
      if(!chats.has(id)){
        const session=ctx.sessions.create('onebot-private-123456-test'+(++sequence),{meta:{cwd:registry.memoryWorkspaces.get(id)}})
        chats.set(id,{agent:{session,id:session.id,ctx,status:'idle',options:{}},pendingTurnRoles:[]})
      }
      return chats.get(id)
    }}
  const send=()=>routeQQ(bridge,'private:123456','Test',{kind:'private',senderId:'123456'})
  const old=(await send()).agent
  assert.equal(old.session.header.cwd,join(temp,'workspaces','qq'))
  old.session.append('turn/start',{turn:1})
  const long=createUserMessage({source:input.source,content:[{type:'text',text:input.content[0].text.replace('mid="42"','mid="43"').replace('I like green','买茶叶'+'茶'.repeat(2000)+'END_OF_LONG_TEXT')}]})
  emitAgentEvent(ctx,old,'agent/inbox/claimed',{turn:1,message:long})
  old.session.append('user/message',long,{surfaceOp:'append'})
  old.session.append('turn/end',{turn:1,reason:{kind:'completed'}})
  assert.ok(ctx.get('tokenMeter').measure(old.session).totalTokens>256)
  old.status='running'
  assert.equal((await send()).agent,old)
  old.status='idle'
  const fresh=(await send()).agent
  assert.notEqual(fresh.id,old.id)
  assert.deepEqual(fresh.session.deriveMessages(),[])
  assert.doesNotMatch(await prompt(fresh),/买茶叶/)
  fresh.session.append('turn/start',{turn:1})
  emitAgentEvent(ctx,fresh,'agent/inbox/claimed',{turn:1,message:input})
  assert.match(await prompt(fresh),/买茶叶/)
  assert.doesNotMatch(await prompt(fresh),/END_OF_LONG_TEXT/)
  const fs=await routeFeishu(ctx,{}, {stateByChat:new Map()},message.source.feishu,async(_,cfg)=>{
    const session=ctx.sessions.create('feishu-oc_owner-new',{meta:{cwd:cfg.workspace}})
    return {ok:true,agent:{id:session.id,session,ctx,status:'idle',options:{}}}
  })
  assert.equal(fs.agent.session.header.cwd,join(temp,'workspaces','feishu'))
  console.log('PASS: DSH token meter, busy guard, session flush, QQ rotation, bounded handoff and separate QQ / Feishu directories')
  fresh.session.append('user/message',long,{surfaceOp:'append'})
  fresh.session.append('turn/end',{turn:1,reason:{kind:'completed'}})
  fresh.session.append('turn/start',{turn:2})
  fresh.session.append('user/message',input,{surfaceOp:'append'})
  fresh.session.append('turn/end',{turn:2,reason:{kind:'completed'}})
  fresh.runMaintenance=fn=>fn(new AbortController().signal)
  const before=ctx.get('tokenMeter').measure(fresh.session).totalTokens
  const store=new MemoryStore(':memory:')
  try{
    const contexts=new ContextManager(ctx,{dir:temp,memory:{store},options:memory.configAt(temp)})
    contexts.remember(fresh)
    assert.ok((await contexts.compact(fresh.id)).tokens>0)
  }finally{store.close()}
  const after=ctx.get('tokenMeter').measure(fresh.session).totalTokens
  assert.ok(after<before)
  assert.match(JSON.stringify(fresh.session.deriveMessages()),/offline tea summary/)
  assert.doesNotMatch(JSON.stringify(fresh.session.deriveMessages()),/END_OF_LONG_TEXT/)
  console.log('PASS: native DSH manual compaction with offline summarizer, estimated tokens',before,'->',after)
}finally{
  await fiber?.dispose()
  rmSync(temp,{recursive:true,force:true})
}
