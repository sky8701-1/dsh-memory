import {createRequire} from 'node:module'
import {pathToFileURL} from 'node:url'
import {join,resolve} from 'node:path'
import {mkdtempSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import assert from 'node:assert/strict'
import * as memory from '../lib/host.js'

if(!process.argv[2]) throw Error('用法 node scripts/check-dsh.mjs <DSH 安装目录>')
delete process.env.DSH_MEMORY_OWNER_QQ
const require=createRequire(resolve(process.argv[2],'package.json'))
const dep=name=>import(pathToFileURL(require.resolve('@deepseek-ai/'+name)))
const {Context}=await dep('cordis')
const {SessionStore}=await dep('dsh-session')
const {SystemPrompt,renderPrompt}=await dep('dsh-system-prompt')
const {createUserMessage}=await dep('dsh-llm')
const {emitAgentEvent,assembleContextFor}=await dep('dsh-agent')
const tools=await dep('dsh-tools')
const temp=mkdtempSync(join(tmpdir(),'dsh-verify-'))
const ctx=new Context()
writeFileSync(join(temp,'config.json'),JSON.stringify({ownerQQ:'123456',ownerFeishuChats:['oc_owner'],ownerFeishuOpenId:'ou_owner'}))
let fiber
try{
  ctx.plugin(SessionStore)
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
}finally{
  await fiber?.dispose()
  rmSync(temp,{recursive:true,force:true})
}
