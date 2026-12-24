// Optional browser smoke test. Only operates on a fresh temporary profile.
import {createRequire} from 'node:module'
import {spawn,spawnSync} from 'node:child_process'
import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {fileURLToPath} from 'node:url'
import {join,resolve} from 'node:path'
import {once} from 'node:events'
import assert from 'node:assert/strict'
import {MemoryStore} from '../lib/store.js'
import {Archive,localDate,shift} from '../lib/periods.js'

if(!process.argv[2]) throw Error('用法 node scripts/check-web.mjs <DSH 安装目录>')
const {chromium}=createRequire(import.meta.url)('playwright')
const repo=fileURLToPath(new URL('../',import.meta.url))
const bin=resolve(process.argv[2],'lib/bin.js')
const home=mkdtempSync(join(tmpdir(),'memory-web-test-'))
const env={...process.env,DSH_HOME:home,DSH_TELEMETRY_DISABLED:'1',DSH_MEMORY_OWNER_QQ:'',PNPM_HOME:join(home,'pnpm'),npm_config_store_dir:join(home,'store')}
delete env.NODE_PATH
const dir=join(home,'deepmemory-qq')
const dest=process.env.MEMORY_TEST_SCREENSHOTS
const args={env,cwd:repo,windowsHide:true}
let server,browser,page
const shot=async name=>{if(dest) await page.screenshot({path:join(dest,name+'.png'),animations:'disabled'})}
try{
  const install=spawnSync(process.execPath,[bin,'plugin','--profile','web','add','--offline','link:'+resolve(repo)],{...args,encoding:'utf8',timeout:60000})
  if(install.status!==0) throw Error('Offline link failed: '+install.stderr.slice(-350))
  mkdirSync(dir,{recursive:true})
  writeFileSync(join(dir,'config.json'),JSON.stringify({ownerQQ:'123456',ownerFeishuChats:['oc_example'],ownerFeishuOpenId:'ou_example'}))
  const store=new MemoryStore(join(dir,'memory.db'))
  const memory=new Archive(store,'123456')
  const today=localDate(Date.now(),memory.zone)
  const topics=[['常用饮品','喜欢茉莉花茶，下午会换成温水'],['周末计划','周六去公园散步，顺路借两本书'],['阅读习惯','喜欢在睡前读纸质书'],['学习目标','每周练习三次吉他']]
  for(let n=13;n>=0;n--){
    const day=shift(today,-n)
    const ts=Date.parse(day+'T00:00Z')
    for(let i=0;i<3+(n*13)%17;i++){
      const qq=i%3===0||n%4===0
      const session=qq?'onebot-private-123456':'feishu-oc_example-abc'
      const text=i===0?topics[n%4][1]:'帮我整理今天的阅读笔记，第 '+i+' 段。'
      const id=memory.append(session,'user',text,(qq?'private:':'feishu:')+day+i,null,ts+i*1000,qq?'qq':'feishu')
      memory.append(session,'assistant','好的。',null,id,ts+i*1000+1)
    }
  }
  for(let job=memory.next();job;job=memory.next()){
    const index=Array.from({length:14},(_,n)=>shift(today,-n)).indexOf(job.start)
    const [subject,value]=topics[index%4]||topics[0]
    memory.commit({digest:job.digest,summary:job.kind==='day'?value:'这段时间保持阅读和练习吉他的习惯。',changes:job.kind==='day'?[{subject,value,day:job.start,quote:value}]:[]})
  }
  store.db.exec("UPDATE facts SET category='兴趣偏好', pinned=1 WHERE subject='常用饮品'")
  store.close()
  console.log('DSH Web: isolated profile ready')
  server=spawn(process.execPath,[bin,'--profile','web','--no-open','--host','127.0.0.1','--port','0'],{...args,stdio:['ignore','pipe','pipe']})
  const url=await new Promise((done,fail)=>{
    const timer=setTimeout(()=>fail(Error('DSH startup timed out')),150000)
    const parse=buffer=>{
      const line=buffer.toString()
      const match=line.match(/http:\/\/127\.0\.0\.1:\d+\/\?token=[^\s\u001b]+/)
      if(match){clearTimeout(timer);done(match[0])}
      else if(/deepmemory|Error|error:/.test(line)) console.log(line.replace(/http\S+/g,'').replace(/token=\S+/g,'').slice(0,330))
    }
    server.stdout.on('data',parse)
    server.stderr.on('data',parse)
    server.once('exit',()=>{clearTimeout(timer);fail(Error('DSH exited'))})
  })
  browser=await chromium.launch({executablePath:process.env.MEMORY_TEST_BROWSER,headless:true})
  page=await browser.newPage({viewport:{width:1440,height:1070},locale:'zh-CN'})
  const anonymous=await page.request.post(new URL('/api/deepmemory-qq/panel',url).href,{
    headers:{'x-dsh-memory':'panel'},data:{action:'overview'},maxRedirects:0})
  assert.ok([401,403].includes(anonymous.status()),'anonymous request status '+anonymous.status())
  page.setDefaultTimeout(10000)
  const errors=[]
  page.on('pageerror',e=>{errors.push(e.message);console.log(e.message.slice(0,160))})
  page.on('console',m=>{if(m.type()==='error'||/deepmemory/.test(m.text())) console.log(m.text().replace(/http\S+/g,'').slice(0,240))})
  await page.goto(url)
  const intro=page.getByText('继续',{exact:true}).first()
  if(await intro.isVisible() || await intro.waitFor({timeout:5000}).then(()=>true,()=>false)) await intro.click()
  const login=page.getByText('开始使用',{exact:true}).first()
  if(await login.waitFor({timeout:5000}).then(()=>true,()=>false)){
    await page.keyboard.press('Escape')
    await login.waitFor({state:'hidden'})
  }
  await page.getByText('记忆管理',{exact:true}).first().click()
  const root=page.locator('.m4')
  const click=name=>root.getByRole('button',{name,exact:true}).first().click()
  const see=text=>root.getByText(text,{exact:true}).first().waitFor()
  await root.getByText('近 14 天对话量').waitFor()
  await see('已启用')
  await page.mouse.move(0,0)
  await shot('overview')
  await root.locator('button.col').nth(12).click()
  await see(shift(today,-1))
  await see(topics[1][1])
  await shot('calendar')
  await click('查看当天对话')
  await root.getByText('本人',{exact:true}).first().waitFor()
  await click('周期报告')
  await root.getByLabel('报告类型').selectOption('week')
  await root.locator('summary').first().click()
  await see('这段时间保持阅读和练习吉他的习惯。')
  await root.getByLabel('报告类型').selectOption('day')
  await root.locator('summary').first().getByText('日报').waitFor()
  await root.locator('summary').first().click()
  await shot('reports')
  await click('长期记忆')
  await click('来源与历史')
  await see('引用原话')
  await root.locator('dialog summary').first().click()
  await shot('history')
  await click('关闭')
  await click('新建记忆')
  await root.getByLabel('主题',{exact:true}).fill('测试主题')
  await root.getByLabel('内容',{exact:true}).fill('临时文字')
  await click('保存记忆')
  await see('测试主题')
  const line=root.locator('.line').filter({hasText:'测试主题'})
  await line.getByRole('button',{name:'置顶',exact:true}).click()
  await line.getByText('已置顶').waitFor()
  await line.getByRole('button',{name:'编辑'}).click()
  await root.getByLabel('内容',{exact:true}).fill('修订文字')
  await click('保存记忆')
  await see('修订文字')
  await click('设置与备份')
  await click('创建备份')
  await see('恢复')
  await shot('settings')
  await click('长期记忆')
  await root.getByPlaceholder('搜索长期记忆').fill('修订文字')
  await see('共 1 条')
  await click('删除')
  await click('确认删除')
  await see('共 0 条')
  await click('设置与备份')
  await click('恢复')
  await click('确认恢复')
  await see('恢复完成，已保留恢复前的数据库快照')
  await root.getByLabel('实时共享已验证的私聊片段').uncheck()
  await click('保存设置')
  await root.getByRole('status').waitFor()
  assert.ok((await root.getByRole('status').innerText()).includes('配置已'))
  await click('长期记忆')
  await see('修订文字')
  await page.setViewportSize({width:390,height:850})
  await page.keyboard.press('Escape')
  await page.getByLabel('收起侧边栏',{exact:true}).first().waitFor({state:'hidden'})
  await shot('compact-list')
  await click('总览')
  await root.locator('button.col').first().hover({trial:true})
  await page.mouse.move(0,0)
  await shot('compact')
  assert.equal(await root.evaluate(node=>node.scrollWidth>node.clientWidth+1),false)
  await click('记忆日历')
  await see(today)
  await root.locator('.week').waitFor()
  await shot('compact-calendar')
  assert.equal(await root.evaluate(node=>node.scrollWidth>node.clientWidth+1),false)
  assert.equal(errors.length,0)
  console.log('PASS: DSH browser')
}catch(e){
  if(page){await shot('diagnostic');console.log((await page.locator('body').innerText()).slice(0,510))}
  throw e
}finally{
  await browser?.close()
  if(server && server.exitCode===null){
    const exited=once(server,'exit')
    server.kill()
    await exited
  }
  rmSync(home,{recursive:true,force:true,maxRetries:3})
}
