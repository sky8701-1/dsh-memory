import {mkdirSync,writeFileSync,existsSync} from 'node:fs'
import {join} from 'node:path'
import {directory,configAt} from './lib/host.js'
import {MemoryStore} from './lib/store.js'
import {Archive} from './lib/periods.js'
const [cmd,arg]=process.argv.slice(2)
const dir=directory()
if(cmd==='init'){
  if(!/^\d{5,20}$/.test(arg||'')) throw Error('用法 node cli.mjs init 本人QQ号')
  mkdirSync(dir,{recursive:true,mode:0o700})
  writeFileSync(join(dir,'config.json'),JSON.stringify({ownerQQ:arg,zone:'Asia/Shanghai',time:'02:00'},null,2)+'\n',{flag:'wx',mode:0o600})
  console.log('配置已创建',dir)
}else if(['status','facts','reports','history','search'].includes(cmd)){
  const {owner,zone,time}=configAt(dir)
  const path=join(dir,'memory.db')
  if(!existsSync(path)) throw Error('尚无记忆库，请检查插件是否已加载以及 DSH_HOME 路径')
  const s=new MemoryStore(path)
  try{
    const a=new Archive(s,owner,zone)
    const rows=sql=>s.db.prepare(sql).all()
    if(cmd==='status'){
      const job=a.next()
      console.log({dir,zone,time,stats:s.stats(),scheduleStatus:s.meta("scheduleStatus"),scheduleConfirmed:s.meta('scheduleConfirmed')?new Date(Number(s.meta('scheduleConfirmed'))).toISOString():null,byRole:rows('SELECT role,count(*) AS n FROM episodes GROUP BY role'),
        reports:rows('SELECT kind,count(*) AS n FROM reports GROUP BY kind'),
        pending:job?{kind:job.kind,start:job.start,part:job.part}:null})
    }
    if(cmd==='facts')console.log(JSON.stringify(rows('SELECT subject,text FROM facts ORDER BY updated_at DESC'),null,2))
    if(cmd==='reports')for(const row of rows('SELECT * FROM reports ORDER BY until_day DESC,kind')) {
      if(!arg||row.start.startsWith(arg)||row.kind===arg)console.log('\n##',row.kind,row.start,'\n'+row.body)
    }
    if(cmd==='history')console.log(JSON.stringify(rows('SELECT * FROM revisions ORDER BY seq DESC'),null,2))
    if(cmd==='search')console.log(JSON.stringify(a.recall(arg),null,2))
  }finally{s.close()}
}else{
  console.log('node cli.mjs init <本人QQ号> | status | facts | reports [day/week/month/日期前缀] | history | search <关键词>')
}
