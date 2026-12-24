import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {directory,configAt} from './lib/host.js'
import {MemoryStore} from './lib/store.js'
import {Archive} from './lib/periods.js'
import {adaptFeishu,adaptQQ} from './lib/feishu-adapter.js'
const [cmd,arg,chatId,sender,...rest]=process.argv.slice(2)
const dir=directory()
if(cmd==='init'){
  if(!/^\d{5,20}$/.test(arg||'') || rest.length || (chatId!==undefined &&
      (!/^oc_[A-Za-z0-9]+$/.test(chatId) || !/^ou_[A-Za-z0-9_-]{1,128}$/.test(sender||'')))){
    throw Error('用法 node cli.mjs init 本人QQ号 [飞书私聊ID 本人OpenID]')
  }
  mkdirSync(dir,{recursive:true,mode:0o700})
  const config={ownerQQ:arg,ownerFeishuChats:chatId?[chatId]:[],ownerFeishuOpenId:sender||'',realtime:true,recordGroups:true,zone:'Asia/Shanghai',time:'02:00'}
  writeFileSync(join(dir,'config.json'),JSON.stringify(config,null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('配置已创建',dir)
}else if(cmd==='adapt-qq'){
  console.log('已生成 QQ 桥接插件副本',adaptQQ(arg,chatId))
}else if(cmd==='adapt-feishu'){
  console.log('已生成飞书桥接插件副本',adaptFeishu(arg,chatId))
}else if(['status','facts','reports','history','search','recent'].includes(cmd)){
  const options=configAt(dir)
  const {owner,zone,time,ownerFeishuChats,ownerFeishuOpenId,realtime,recordGroups}=options
  const path=join(dir,'memory.db')
  if(!existsSync(path)) throw Error('尚无记忆库，请检查插件是否已加载以及 DSH_HOME 路径')
  const s=new MemoryStore(path)
  try{
    const a=new Archive(s,owner,zone,options)
    const rows=sql=>s.db.prepare(sql).all()
    if(cmd==='status'){
      const job=a.next()
      const feishu=ownerFeishuChats.length===0?'disabled':ownerFeishuOpenId?'configured':'missing-open-id'
      console.log({dir,zone,time,realtime,recordGroups,feishu,stats:s.stats(),
        verifiedFeishuInputs:s.db.prepare("SELECT count(*) n FROM qq_log WHERE source LIKE 'feishu:%'").get().n,
        scheduleStatus:s.meta("scheduleStatus"),scheduleConfirmed:s.meta('scheduleConfirmed')?new Date(Number(s.meta('scheduleConfirmed'))).toISOString():null,byRole:rows('SELECT role,count(*) AS n FROM episodes GROUP BY role'),
        reports:rows('SELECT kind,count(*) AS n FROM reports GROUP BY kind'),
        pending:job?{kind:job.kind,start:job.start,part:job.part}:null})
    }
    if(cmd==='facts'){
      const facts=rows('SELECT subject,text,category,pinned FROM facts ORDER BY pinned DESC,updated_at DESC')
      console.log(JSON.stringify(facts.map(f=>({...f,pinned:!!f.pinned})),null,2))
    }
    if(cmd==='reports')for(const row of rows('SELECT * FROM reports ORDER BY until_day DESC,kind')) {
      if(!arg||row.start.startsWith(arg)||row.kind===arg)console.log('\n##',row.kind,row.start,'\n'+row.body)
    }
    if(cmd==='history')console.log(JSON.stringify(rows('SELECT * FROM revisions ORDER BY seq DESC'),null,2))
    if(cmd==='search')console.log(JSON.stringify(a.recall(arg),null,2))
    if(cmd==='recent')console.log(JSON.stringify(a.recent(arg),null,2))
  }finally{s.close()}
}else{
  console.log('node cli.mjs init <本人QQ号> [飞书私聊ID 本人OpenID] | adapt-qq / adapt-feishu <原目录> <新目录> | status | recent [关键词] | facts | reports [day/week/month/日期前缀] | history | search <关键词>')
  if(cmd && cmd!=='--help') process.exitCode=1
}
