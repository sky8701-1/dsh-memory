import {hash,localDate,periods,shift,subjectKey} from './periods.js'

export class PanelError extends Error {
  constructor(message,status=400){super(message);this.status=status}
}
export function requireInput(ok,message='请求参数不正确',status=400){
  if(!ok) throw new PanelError(message,status)
}
export function field(value,max,optional=false){
  requireInput(typeof value==='string' && value.trim().length<=max && !value.includes('\0') && (optional || value.trim()))
  return value.trim()
}
function date(value){
  requireInput(/^\d{4}-\d\d-\d\d$/.test(value) && Number.isFinite(Date.parse(value)) && shift(value,0)===value,'日期无效')
  return value
}
const channel="CASE WHEN session_id LIKE 'feishu-%' THEN 'feishu' ELSE 'qq' END"
const factFields='id,subject,text,category,pinned,updated_at AS updated,created_at AS created'
const order='pinned DESC,updated_at DESC,id'
const PAGE=12
const toFact=row=>({...row,pinned:!!row.pinned})

export function overview(memory,options){
  const {db,store,zone}=memory
  const today=localDate(Date.now(),zone)
  const start=shift(today,-13)
  const counts=db.prepare(`SELECT day,${channel} AS platform,count(*) AS n FROM episodes
    WHERE day BETWEEN ? AND ? GROUP BY day,platform`).all(start,today)
  const trend=Array.from({length:14},(_,i)=>({day:shift(start,i),qq:0,feishu:0}))
  for(const row of counts) trend.find(x=>x.day===row.day)[row.platform]=row.n
  const channels={qq:{count:0,enabled:true},feishu:{count:0,enabled:!!(options.ownerFeishuOpenId && options.ownerFeishuChats.length)}}
  for(const row of db.prepare(`SELECT ${channel} AS platform,count(*) AS n,max(created_at) AS last FROM episodes GROUP BY platform`).all()){
    Object.assign(channels[row.platform],{count:row.n,last:row.last})
  }
  channels.feishu.verified=db.prepare("SELECT count(*) n FROM qq_log WHERE source LIKE 'feishu:%'").get().n
  const reports=db.prepare('SELECT count(*) n FROM reports').get().n
  const job=memory.next()
  return {...store.stats(),zone,today,reports,trend,channels,realtime:memory.realtime,
    lastCommit:Number(store.meta('lastCommit'))||null,
    pending:job?{kind:job.kind,start:job.start,part:job.part,parts:job.parts}:null,
    highlights:db.prepare(`SELECT ${factFields} FROM facts ORDER BY ${order} LIMIT 4`).all().map(toFact)}
}

export function calendar(db,{month}){
  const start=date(field(month,7)+'-01')
  const end=periods(start)[2][2]
  const counts=db.prepare('SELECT day,count(*) AS n FROM episodes WHERE day>=? AND day<? GROUP BY day').all(start,end)
  const reports=db.prepare("SELECT start,body FROM reports WHERE kind='day' AND start>=? AND start<?").all(start,end)
  const days=[]
  for(let day=start;day<end;day=shift(day,1)){
    days.push({day,count:counts.find(x=>x.day===day)?.n??0,report:reports.find(x=>x.start===day)?.body??null})
  }
  return {days}
}

// SQL identifiers and predicates are selected locally. Only values are bound.
export function listing(db,input){
  const {action,page=1}=input
  requireInput(Number.isSafeInteger(page) && page>=1 && page<=1000000)
  const q=field(input.q??'',120,true)
  const filters=[],params=[]
  function where(test,v){filters.push(test);params.push(v)}
  let columns,table,sort
  if(action==='facts'){
    columns=factFields;table='facts';sort=order
    if(q) where("instr(lower(subject||' '||text||' '||category),lower(?))>0",q)
    if(input.category) where('category=?',field(input.category,24))
    if(input.pinned) where('pinned=?',1)
  }else if(action==='reports'){
    columns='kind,start,until_day AS end,body,updated';table='reports';sort='start DESC,updated DESC'
    if(input.kind){
      requireInput(['day','week','month'].includes(input.kind))
      where('kind=?',input.kind)
    }
    if(q) where("instr(lower(start||' '||body),lower(?))>0",q)
    if(input.day){
      where('start<=?',date(input.day))
      where('until_day>?',input.day)
    }
  }else{
    columns=`id,role,day,created_at AS at,text,${channel} AS channel,session_id LIKE 'onebot-group-%' AS isGroup`
    table='episodes';sort='created_at DESC,rowid DESC'
    if(input.day) where('day=?',date(input.day))
    if(input.channel){
      requireInput(['qq','feishu'].includes(input.channel))
      where(`${channel}=?`,input.channel)
    }
    if(q) where('instr(lower(text),lower(?))>0',q)
  }
  const from=' FROM '+table+(filters.length?' WHERE '+filters.join(' AND '):'')
  const total=db.prepare('SELECT count(*) n'+from).get(...params).n
  const items=db.prepare(`SELECT ${columns}${from} ORDER BY ${sort} LIMIT ? OFFSET ?`).all(...params,PAGE,(page-1)*PAGE)
  const result={total,page,pages:Math.ceil(total/PAGE),items}
  if(action==='facts'){
    result.items=items.map(toFact)
    result.categories=db.prepare('SELECT DISTINCT category FROM facts ORDER BY category').all().map(x=>x.category)
  }
  return result
}

function current(db,input,editing=true){
  const old=db.prepare('SELECT * FROM facts WHERE id=?').get(field(input.id,64))
  requireInput(old,'该记忆已不存在，请刷新',404)
  if(editing) requireInput(input.updated===old.updated_at,'该记忆已更新，请刷新后重试',409)
  return old
}
function block(db,type,value,through){
  db.prepare('INSERT OR REPLACE INTO memory_blocks VALUES (?,?)').run(hash([type,value]),through)
}
export function saveFact(memory,input){
  const {store,db,zone}=memory
  const subject=field(input.subject,70),key=subjectKey(subject)
  const text=field(input.text,400),category=field(input.category??'未分类',24)
  requireInput(key.length<=70 && (input.pinned===undefined || typeof input.pinned==='boolean'))
  return memory.atomic(()=>{
    const old=input.id===undefined?null:current(db,input)
    const conflict=db.prepare('SELECT id FROM facts WHERE scope=?').get(key)
    requireInput(!conflict || conflict.id===old?.id,'主题已存在，请编辑已有记忆',409)
    const now=Math.max(Date.now(),(old?.updated_at??0)+1)
    const day=localDate(now,zone)
    const id=old?.id??store.saveFact({scope:key,subject,text}).id
    if(old){
      store.updateFact({id,subject,text})
      if(old.scope!==key){
        block(db,'subject',old.scope,day)
        db.prepare('UPDATE revisions SET subject=? WHERE subject=?').run(key,old.scope)
      }
    }
    db.prepare('UPDATE facts SET scope=?,category=?,pinned=?,updated_at=? WHERE id=?')
      .run(key,category,input.pinned?1:0,now,id)
    if(!old || old.text!==text || old.subject!==subject){
      db.prepare("INSERT INTO revisions(subject,body,observed,report,evidence,created,subject_label) VALUES(?,?,?,'manual','',?,?)")
        .run(key,text,day,now,subject)
    }
    return toFact(db.prepare(`SELECT ${factFields} FROM facts WHERE id=?`).get(id))
  })
}

function revisions(db,subject){
  const rows=db.prepare('SELECT * FROM revisions WHERE subject=? ORDER BY seq DESC').all(subject)
  const sources=db.prepare(`SELECT id,${channel} AS channel,created_at AS at,substr(text,1,500) AS text
    FROM episodes WHERE day=? AND role='user' AND instr(text,?)>0 AND (? IS NULL OR id=?) ORDER BY created_at LIMIT 5`)
  return rows.map(r=>({...r,sources:r.evidence?sources.all(r.observed,r.evidence,r.source_id,r.source_id):[]}))
}
export function history(db,input){
  const f=current(db,input,false)
  return {items:revisions(db,f.scope)}
}

// 0.3 records lack source IDs. Only an unambiguous match is safe to remove.
// Never cascade into a source used by a different fact without telling the owner.
function removalPlan(db,fact){
  const rows=revisions(db,fact.scope)
  const links=new Map(),dates=new Set(),reports=new Set()
  let ambiguous=false,shared=false
  const message=db.prepare('SELECT id,source,day FROM qq_log WHERE id=? OR reply_to=? ORDER BY id')
  const referenced=db.prepare(`SELECT 1 FROM revisions r JOIN episodes e ON e.id=?
    WHERE r.subject<>? AND (r.source_id=e.id OR (r.source_id IS NULL AND r.observed=e.day
      AND r.evidence<>'' AND instr(e.text,r.evidence)>0)) LIMIT 1`)
  for(const row of rows){
    if(!row.evidence) continue
    if(row.sources.length!==1){ambiguous=true;continue}
    const {id}=row.sources[0]
    if(referenced.get(id,fact.scope)) shared=true
    for(const link of message.all(id,id)){
      links.set(link.id,link)
      dates.add(link.day)
    }
  }
  const affected=db.prepare('SELECT kind,start FROM reports WHERE start<=? AND until_day>?')
  for(const day of dates) for(const r of affected.all(day,day)) reports.add(r.kind+':'+r.start)
  const messages=[...links.values()]
  const confirm=hash([fact.id,fact.updated_at,rows.map(x=>x.seq),messages,[...reports],ambiguous,shared])
  return {messages,dates,summary:{messages:messages.length,reports:reports.size,ambiguous,shared,confirm}}
}
export function removeFact(memory,input){
  const {db,store,zone}=memory
  return memory.atomic(()=>{
    const fact=current(db,input)
    const {messages,dates,summary}=removalPlan(db,fact)
    if(input.action==='previewDelete') return summary
    requireInput(input.confirm && typeof input.withSources==='boolean','请先确认删除范围')
    requireInput(input.confirm===summary.confirm,'删除范围已变化，请再次确认',409)
    const today=localDate(Date.now(),zone)
    if(input.withSources){
      requireInput(!summary.ambiguous && !summary.shared,'原话存在歧义或被其他记忆引用，不能联动清除',409)
      for(const {id,source} of messages){
        if(source) block(db,'source',source,today)
        db.prepare('DELETE FROM recent_inputs WHERE id=?').run(id)
        db.prepare('DELETE FROM qq_log WHERE id=?').run(id)
        store.deleteEpisode(id)
      }
      for(const day of dates){
        db.prepare('DELETE FROM reports WHERE start<=? AND until_day>?').run(day,day)
        for(const item of db.prepare("SELECT id FROM diary WHERE day=? AND origin='qq'").all(day)) store.deleteDiary(item.id)
      }
      // Older reduction fragments have no date index. Invalidate this derived cache.
      if(dates.size) db.exec('DELETE FROM pieces')
    }
    db.prepare('DELETE FROM revisions WHERE subject=?').run(fact.scope)
    block(db,'subject',fact.scope,today)
    store.deleteFact(fact.id)
    return {deleted:true}
  })
}
