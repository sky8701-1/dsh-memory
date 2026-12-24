import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,writeFileSync,readFileSync,rmSync,mkdirSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {fileURLToPath,pathToFileURL} from 'node:url'
import {spawnSync} from 'node:child_process'
import {MemoryStore} from '../lib/store.js'
import {Archive} from '../lib/periods.js'
import {configAt} from '../lib/host.js'
import {recorder} from '../lib/qq.js'

function fixture(t){
  const home=mkdtempSync(join(tmpdir(),'dsh-memory-cli-'))
  t.after(()=>rmSync(home,{recursive:true,force:true}))
  const dir=join(home,'deepmemory-qq')
  const config=join(dir,'config.json')
  const env={...process.env,DSH_HOME:home,DSH_MEMORY_OWNER_QQ:''}
  const cli=(...args)=>spawnSync(process.execPath,[fileURLToPath(new URL('../cli.mjs',import.meta.url)),...args],{env,encoding:'utf8'})
  return {home,dir,config,cli}
}

test('CLI initializes a complete private binding, refuses partial configuration and preserves existing files',t=>{
  const {cli,config,dir}=fixture(t)
  assert.notEqual(cli('init','123456','oc_owner').status,0)
  assert.notEqual(cli('init','123456','oc_owner','bad').status,0)
  assert.equal(cli('init','123456','oc_owner','ou_owner').status,0)
  const before=readFileSync(config,'utf8')
  assert.equal(configAt(dir).ownerFeishuOpenId,'ou_owner')
  assert.deepEqual(configAt(dir).ownerFeishuChats,['oc_owner'])
  assert.equal(configAt(dir).realtime,true)
  assert.notEqual(cli('init','654321').status,0)
  assert.equal(readFileSync(config,'utf8'),before)
})

test('CLI status reports integration readiness without personal identifiers or raw content, recent honors config',t=>{
  const {cli,config,dir}=fixture(t)
  assert.equal(cli('init','123456').status,0)
  const store=new MemoryStore(join(dir,'memory.db'))
  try{
    const a=new Archive(store,'123456')
    a.append('onebot-private-123456','user','明天学吉他','private:123456:1',null,Date.now(),'qq')
    store.saveFact({subject:'乐器',text:'吉他'})
    store.db.exec("UPDATE facts SET category='兴趣偏好',pinned=1")
  }finally{store.close()}
  const update={ownerQQ:'123456',ownerFeishuChats:['oc_hidden']}
  writeFileSync(config,JSON.stringify(update))
  const status=cli('status')
  assert.equal(status.status,0)
  assert.match(status.stdout,/missing-open-id/)
  assert.match(status.stdout,/recordGroups: true/)
  assert.doesNotMatch(status.stdout,/oc_hidden|吉他/)
  assert.deepEqual(JSON.parse(cli('facts').stdout),[{subject:'乐器',text:'吉他',category:'兴趣偏好',pinned:true}])
  assert.equal(JSON.parse(cli('recent').stdout)[0].text,'明天学吉他')
  assert.equal(JSON.parse(cli('search','吉他').stdout).recent.length,1)
  writeFileSync(config,JSON.stringify({...update,ownerFeishuOpenId:'ou_hidden',realtime:false}))
  const configured=cli('status').stdout
  assert.match(configured,/configured/)
  assert.doesNotMatch(configured,/ou_hidden|oc_hidden/)
  assert.deepEqual(JSON.parse(cli('recent').stdout),[])
  assert.deepEqual(JSON.parse(cli('search','吉他').stdout).recent,[])
})

// Run both agent delivery paths after adaptation. The stand-in for the DSH
// message factory keeps its structured input, as createUserMessage does.
const bridgeFixture=`const createUserMessage=payload=>payload
async function resolveAgent(){return {ok:false}}
export async function agentReply(ctx, service, config, shared, msg, text) {
    const resolved = await resolveAgent(ctx, config, shared, msg.chatId);
    const message = createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } });
    return message
}
export async function trySteerRunning(ctx, service, config, shared, msg, text) {
    const agent=ctx
    agent.steer(createUserMessage({ content: [{ type: 'text', text }], source: { kind: 'user' } }));
}`
function bridge(t,source=bridgeFixture,version='0.9.0'){
  const {home,cli}=fixture(t)
  mkdirSync(join(home,'lib'))
  writeFileSync(join(home,'package.json'),JSON.stringify({name:'@zyfgood/dsh-feishu-bot',version,type:'module'}))
  const file=join(home,'lib','inbound.js')
  writeFileSync(file,source)
  for(const name of ['LICENSE','cordis.patch.yml','lib/index.js','lib/service.js','lib/questions.js','lib/tools.js','lib/persistence.js','config.json']){
    writeFileSync(join(home,name),'')
  }
  const output=join(home,'adapted')
  return {adapt:()=>cli('adapt-feishu',home,output),file,output}
}
test('Feishu adapter creates a separate package with only identity metadata on both delivery paths',async t=>{
  const {adapt,file,output}=bridge(t)
  const result=adapt()
  assert.equal(result.status,0,result.stderr)
  assert.equal(readFileSync(file,'utf8'),bridgeFixture)
  assert.equal(existsSync(join(output,'config.json')),false)
  assert.equal(existsSync(join(output,'cordis.patch.yml')),true)
  assert.notEqual(adapt().status,0)
  const {agentReply,trySteerRunning}=await import(pathToFileURL(join(output,'lib','inbound.js')))
  const id={chatId:'oc_owner',chatType:'p2p',senderId:'ou_owner',messageId:'om_1'}
  const msg={...id,rawContentType:'text',raw:{secret:'not for DSH'}}
  const m=await agentReply({emit(){}},null,{}, {stateByChat:new Map()},msg,'test')
  assert.deepEqual(m.source,{kind:'user',feishu:id})
  let steer
  await trySteerRunning({steer:x=>{steer=x}},null,null,null,msg,'test')
  assert.deepEqual(steer,m)
  const a=new Archive(new MemoryStore(':memory:'),'123456')
  t.after(()=>a.store.close())
  const record=recorder(a,'123456',{ownerFeishuOpenId:'ou_owner',ownerFeishuChats:['oc_owner']})
  for(const data of [m,steer])record({id:'feishu-oc_owner-123abcde'},{type:'user/message',data})
  assert.deepEqual(a.recent().map(x=>x.text),['test'])
})
test('Feishu adapter refuses different versions and partial matches without writing',t=>{
  for(const {adapt,file,output} of [bridge(t,bridgeFixture,'1.0.0'),bridge(t,bridgeFixture.split('export async function trySteer')[0])]){
    const original=readFileSync(file,'utf8')
    assert.notEqual(adapt().status,0)
    assert.equal(readFileSync(file,'utf8'),original)
    assert.equal(existsSync(output),false)
  }
})
