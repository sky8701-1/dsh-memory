import test from 'node:test'
import assert from 'node:assert/strict'
import {chmodSync,copyFileSync,mkdirSync,mkdtempSync,readFileSync,readdirSync,rmSync,statSync,writeFileSync} from 'node:fs'
import {spawnSync} from 'node:child_process'
import {tmpdir} from 'node:os'
import {dirname,join,relative,resolve,sep} from 'node:path'
import {fileURLToPath} from 'node:url'
import {SCHEMA_VERSION} from '../lib/store.js'

const root=fileURLToPath(new URL('../',import.meta.url))
const read=path=>readFileSync(join(root,path),'utf8')
const pages=()=>readdirSync(join(root,'docs'),{recursive:true})
  .filter(name=>name.endsWith('.md')).map(name=>'docs/'+name.split(sep).join('/'))
const prose=path=>read(path).replace(/^```[^\n]*\n[\s\S]*?^```\s*$/gm,'')

test('the knowledge base indexes each topic and all local links, images and heading anchors resolve',()=>{
  const index=prose('docs/README.md')
  for(const file of ['README.md','CHANGELOG.md','AGENTS.md',...pages()]){
    if(file.startsWith('docs/') && file!=='docs/README.md'){
      assert.ok(index.includes(']('+file.slice(5)+')'),file+' missing from docs/README.md')
    }
    for(const [,url] of prose(file).matchAll(/!?\[[^\]\n]*\]\(([^)\s]+)\)/g)){
      if(/^https?:\/\//.test(url)) continue
      const [path,part]=decodeURIComponent(url).split('#')
      const target=path?relative(root,resolve(root,dirname(file),path)):file
      const message=file+' → '+url
      assert.ok(!target.startsWith('..') && statSync(join(root,target),{throwIfNoEntry:false})?.isFile(),message)
      if(part){
        const anchors=Array.from(prose(target).matchAll(/^#{1,6} (.+)$/gm),
          m=>m[1].trim().toLowerCase().replace(/[^\p{L}\p{N}_ -]/gu,'').replaceAll(' ','-'))
        assert.ok(anchors.includes(part),message)
      }
    }
  }
})

test('release, storage version and JSON examples in the knowledge base match the project',()=>{
  const {version}=JSON.parse(read('package.json'))
  assert.ok(read('README.md').includes('v'+version))
  assert.ok(read('docs/deploy-prompt.md').includes('v'+version))
  assert.ok(read('docs/memory.md').includes('`schemaVersion` 为 '+SCHEMA_VERSION))
  for(const file of pages()){
    for(const [,json] of read(file).matchAll(/```json\s+([\s\S]*?)```/g)) JSON.parse(json)
  }
})

test('the installed pre-commit hook checks staged knowledge, including partial commits, renames and deletions',t=>{
  const dir=mkdtempSync(join(tmpdir(),'dsh-kb-'))
  t.after(()=>rmSync(dir,{recursive:true,force:true}))
  // Never inherit the caller's index, worktree, hook path or credentials.
  const env=Object.fromEntries(Object.entries(process.env).filter(([k])=>!/^GIT_/i.test(k)))
  Object.assign(env,{GIT_CONFIG_NOSYSTEM:'1',GIT_CONFIG_GLOBAL:join(dir,'empty-config')})
  function git(...args){
    const result=spawnSync('git',args,{cwd:dir,env,encoding:'utf8',windowsHide:true})
    if(result.error) throw result.error
    return result
  }
  function ok(...args){
    const result=git(...args)
    assert.equal(result.status,0,result.stderr)
    return result.stdout
  }
  const write=(path,body)=>writeFileSync(join(dir,path),body+'\n')
  const commit=['commit','--quiet','-m','fixture']
  function blocked(...paths){
    const result=git(...commit,...paths)
    assert.notEqual(result.status,0)
    assert.match(result.stderr,/docs\/README\.md/)
  }
  ok('init','-q')
  ok('config','user.name','Test')
  ok('config','user.email','test@example.invalid')
  for(const name of ['docs','lib','.githooks']) mkdirSync(join(dir,name))
  const hook='.githooks/pre-commit'
  copyFileSync(join(root,hook),join(dir,hook))
  chmodSync(join(dir,hook),0o755)
  ok('config','core.hooksPath','.githooks')
  write('lib/example.js','export const limit = 1')
  write('docs/README.md','# 检索')
  write('docs/topic.md','最多 1 条')
  ok('add','.')
  ok(...commit)
  write('lib/example.js','export const limit = 2')
  ok('add','lib/example.js')
  write('CHANGELOG.md','# 新增限制')
  ok('add','CHANGELOG.md')
  blocked()
  write('docs/topic.md','最多 2 条')
  blocked()
  write('docs/topic.md','最多   1 条  \n')
  ok('add','docs/topic.md')
  blocked()
  write('docs/topic.md','最多 2 条')
  ok('add','docs/topic.md')
  blocked('--','lib/example.js')
  ok(...commit)
  ok('mv','lib/example.js','lib/renamed.js')
  ok('mv','docs/topic.md','docs/renamed.md')
  blocked()
  write('docs/renamed.md','检索入口改为 renamed.js')
  ok('add','docs/renamed.md')
  ok(...commit)
  ok('rm','lib/renamed.js')
  ok('rm','docs/renamed.md')
  blocked()
  write('docs/README.md','# 检索已移除')
  ok('add','docs/README.md')
  ok(...commit)
  write('README.md','# 项目说明')
  ok('add','README.md')
  ok(...commit)
})
