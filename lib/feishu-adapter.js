import {lstatSync,readFileSync,mkdirSync,writeFileSync} from 'node:fs'
import {join,resolve} from 'node:path'

// Adapt a separate unpacked copy of the supported npm release. Never install,
// reload or search for a running bridge. Leave its direct LLM path untouched.
export function adaptFeishu(dir,target){
  if(!dir || !target) throw Error('用法 node cli.mjs adapt-feishu <解包后的飞书插件目录> <新目录>')
  const root=resolve(dir)
  const read=name=>{
    const file=join(root,name)
    if(!lstatSync(file).isFile()) throw Error('需要普通文件 '+name)
    return readFileSync(file,'utf8')
  }
  const pkg=JSON.parse(read('package.json'))
  if(pkg.name!=='@zyfgood/dsh-feishu-bot' || pkg.version!=='0.9.0'){
    throw Error('仅适配 @zyfgood/dsh-feishu-bot 0.9.0，未修改文件')
  }
  if(!lstatSync(join(root,'lib')).isDirectory()) throw Error('需要普通的 lib 目录')
  const source=read('lib/inbound.js')
  const plain="source: { kind: 'user' }"
  const enriched="source: { kind: 'user', feishu: { chatId: msg.chatId ?? '', chatType: msg.chatType ?? '', senderId: msg.senderId ?? '', messageId: msg.messageId ?? '' } }"
  const call="createUserMessage({ content: [{ type: 'text', text }], "+plain+" })"
  const sites=['const message = '+call+';', 'agent.steer('+call+');']
  const patched=sites.map(site=>site.replace(plain,enriched))
  const once=site=>source.split(site).length===2
  if(!sites.every(once) || source.includes(enriched)) throw Error('飞书插件内容与预期不符，未修改文件')
  const updated=source.replace(sites[0],patched[0]).replace(sites[1],patched[1])
  const files=['LICENSE','cordis.patch.yml','lib/index.js','lib/service.js','lib/questions.js','lib/tools.js','lib/persistence.js']
  const entries=files.map(name=>[name,read(name)])
  // Ship only the runtime: no local profiles, npm lifecycle scripts or secrets.
  delete pkg.scripts
  delete pkg.devDependencies
  delete pkg.types
  if(pkg.exports?.['.']) delete pkg.exports['.'].types
  pkg.private=true
  pkg.version='0.9.0-memory.1'
  const out=resolve(target)
  mkdirSync(out,{mode:0o700})
  mkdirSync(join(out,'lib'))
  for(const [name,content] of entries) writeFileSync(join(out,name),content,{flag:'wx'})
  writeFileSync(join(out,'lib/inbound.js'),updated,{flag:'wx'})
  writeFileSync(join(out,'package.json'),JSON.stringify(pkg,null,2)+'\n',{flag:'wx'})
  return out
}
