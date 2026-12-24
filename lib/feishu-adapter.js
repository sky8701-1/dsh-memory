import {lstatSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'
import {routeFeishu,routeQQ} from './bridge-routes.js'

// Adapt a separate unpacked copy of the supported npm release. Never install,
// reload or search for a running bridge. Leave its direct LLM path untouched.
function runtime(dir,target,name,version){
  if(!dir || !target) throw Error('需要解包后的插件目录和新的输出目录')
  const root=resolve(dir)
  const read=name=>{
    const file=join(root,name)
    if(!lstatSync(file).isFile()) throw Error('需要普通文件 '+name)
    return readFileSync(file,'utf8')
  }
  const pkg=JSON.parse(read('package.json'))
  if(pkg.name!==name || pkg.version!==version) throw Error('仅适配 '+name+' '+version+'，未修改文件')
  if(!lstatSync(join(root,'lib')).isDirectory()) throw Error('需要普通的 lib 目录')
  return {pkg,read}
}
function patch(source,site,replacement){
  if(source.split(site).length!==2 || source.includes('deepmemory/route')) throw Error('插件内容与预期不符，未修改文件')
  return source.replace(site,()=>replacement)
}
export function adaptFeishu(dir,target){
  const {pkg,read}=runtime(dir,target,'@zyfgood/dsh-feishu-bot','0.9.0')
  const source=read('lib/inbound.js')
  const plain="source: { kind: 'user' }"
  const enriched="source: { kind: 'user', feishu: { chatId: msg.chatId ?? '', chatType: msg.chatType ?? '', senderId: msg.senderId ?? '', messageId: msg.messageId ?? '' } }"
  const call="createUserMessage({ content: [{ type: 'text', text }], "+plain+" })"
  const sites=['const message = '+call+';', 'agent.steer('+call+');']
  const patched=sites.map(site=>site.replace(plain,enriched))
  const once=site=>source.split(site).length===2
  if(!sites.every(once) || source.includes(enriched)) throw Error('飞书插件内容与预期不符，未修改文件')
  const site='const resolved = await resolveAgent(ctx, config, shared, msg.chatId);'
  const updated=patch(source.replace(sites[0],patched[0]).replace(sites[1],patched[1]),site,
    'const resolved = await ('+routeFeishu+')(ctx,config,shared,msg,resolveAgent);')
  const files=['LICENSE','cordis.patch.yml','lib/index.js','lib/service.js','lib/questions.js','lib/tools.js','lib/persistence.js']
  const entries=files.map(name=>[name,read(name)])
  entries.push(['lib/inbound.js',updated])
  return writeCopy(pkg,'0.9.0-memory.2',entries,target)
}
export function adaptQQ(dir,target){
  const {pkg,read}=runtime(dir,target,'dsh-onebot-qq','0.12.1')
  if(!lstatSync(join(resolve(dir),'lib','t2i')).isDirectory()) throw Error('需要普通的 t2i 目录')
  const files=('ask-foreground ask-tool bridge bystander card-relay chat-tails chat client commands connection cq deferred errors gif-sheet health '+
    'image-shrink inbound-queue inbound index inject interim media napcat-api notices outbound poke prompt-setup prompt qq-faces question-answer '+
    'record ref registry replay settings-remote split stt tools trace t2i/canvas t2i/elements t2i/fonts t2i/index t2i/measure t2i/parser').split(' ')
  const entries=['LICENSE','cordis.patch.yml'].map(name=>[name,read(name)])
  for(const file of files){
    const name='lib/'+file+'.js'
    let source=read(name)
    if(file==='index') source=patch(source,'agents: ctx.agents,',
      "agents: ctx.agents,\n        memoryRoute: ticket => ctx.emit('deepmemory/route', ticket),")
    if(file==='bridge') source=patch(source,'const chat = await this.ensureChat(chatId, nickname ?? fallback);',
      'const chat = await ('+routeQQ+')(this,chatId,nickname ?? fallback,options?.message);')
    if(file==='registry') source=patch(source,'    effectiveCwd(chatId) {',
      '    effectiveCwd(chatId) {\n        const dedicated=this.memoryWorkspaces?.get(chatId);\n        if(dedicated) return dedicated;')
    entries.push([name,source])
  }
  return writeCopy(pkg,'0.12.1-memory.1',entries,target)
}
function writeCopy(pkg,version,entries,target){
  // Ship only the runtime: no local profiles, npm lifecycle scripts or secrets.
  delete pkg.scripts
  delete pkg.devDependencies
  delete pkg.types
  if(pkg.exports?.['.']) delete pkg.exports['.'].types
  pkg.private=true
  pkg.version=version
  const out=resolve(target)
  mkdirSync(out,{mode:0o700})
  mkdirSync(join(out,'lib'))
  if(pkg.name==='dsh-onebot-qq') mkdirSync(join(out,'lib','t2i'))
  for(const [name,content] of entries) writeFileSync(join(out,name),content,{flag:'wx'})
  writeFileSync(join(out,'package.json'),JSON.stringify(pkg,null,2)+'\n',{flag:'wx'})
  return out
}
