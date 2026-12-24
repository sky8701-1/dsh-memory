import {join,resolve} from 'node:path'
import {mkdirSync,lstatSync} from 'node:fs'
import {chat,feishuChat} from './qq.js'
import {hash,localDate,shift,sensitive} from './periods.js'
import {requireInput} from './management.js'

const defaults={daily:true,isolate:true,idleMinutes:0,historyTokens:6000,factsTokens:1500,recentTokens:1000,
  handoffTokens:1500,recallTokens:2000,personaTokens:1000,qqInstructions:'',feishuInstructions:''}
export function policy(input={}){
  requireInput(input && typeof input==='object' && !Array.isArray(input),'上下文配置无效')
  for(const [k,v] of Object.entries(input)){
    requireInput(Object.hasOwn(defaults,k),'未知的上下文设置')
    if(typeof defaults[k]==='boolean') requireInput(typeof v==='boolean')
    else if(typeof defaults[k]==='string') requireInput(typeof v==='string' && v.length<=4000,'每个平台的行为设定限 4000 字')
    else {
      const max=k==='idleMinutes'?43200:k==='historyTokens'?1000000:32000
      const min=k==='idleMinutes'?1:256
      requireInput(Number.isSafeInteger(v) && (v===0 || v>=min && v<=max),'预算或空闲分钟数超出范围')
    }
  }
  const result={...defaults,...input}
  for(const value of [result.qqInstructions,result.feishuInstructions]){
    requireInput(!result.personaTokens || estimate(value)<=result.personaTokens,'行为设定超过预算，请缩短内容或提高额度')
  }
  return result
}

// An explicit estimate, independent of the provider tokenizer. Account for
// JSON escaping too, including the prompt's neutralization of angle brackets.
export function estimate(value){
  const text=JSON.stringify(value).replace(/[<>]/g,'\\u003c')
  return Math.ceil(Buffer.byteLength(text)/2)
}
function fit(items,budget){
  const out=[]
  for(const item of items){
    if(estimate([...out,item])<=budget) out.push(item)
  }
  return out
}
export function limitRecall(result,budget){
  if(!budget) return {disabled:true}
  const out={facts:[],reports:[],recent:[]}
  for(const key of ['facts','recent','reports']){
    for(const item of result[key]){
      out[key].push(item)
      if(estimate(out)>budget) out[key].pop()
    }
  }
  return out
}
function idle(agent){
  return agent.status==='idle' && !agent.inbox?.hasPending && !agent.inbox?.nextStep?.length && !agent.inbox?.nextTurn?.length
}
function optional(ctx,name){
  try{return ctx.get?.(name,false)}catch{return undefined}
}
function sessionKey(id,options){
  const room=chat(id)
  if(room?.kind==='private' && room.target===options.owner) return 'qq'
  const fs=feishuChat(id)
  if(fs && options.ownerFeishuOpenId && options.ownerFeishuChats.includes(fs.chat)){
    return 'feishu:'+hash([fs.chat,options.ownerFeishuOpenId])
  }
}
const channelOf=key=>key.split(':')[0]
const totals=day=>({day,input:0,output:0,cache:0,requests:0})

export class ContextManager {
  constructor(ctx,{dir,memory,options}){
    Object.assign(this,{ctx,dir,memory,options})
    this.live=new Map()
    this.locks=new Set()
    this.errors=new WeakSet()
  }
  workspace(channel){
    return join(this.dir,'workspaces',channel)
  }
  prepare(channel){
    const path=this.workspace(channel)
    for(const part of [join(this.dir,'workspaces'),path]){
      mkdirSync(part,{recursive:true,mode:0o700})
      requireInput(lstatSync(part).isDirectory(),'专属工作目录不能是链接',409)
    }
    return path
  }
  // Called by the bridge before it delivers a real, private platform message.
  // A ticket grants no prompt/tool access. The normal inbox checks still apply.
  route(ticket){
    const {owner,ownerFeishuChats,ownerFeishuOpenId,context}=this.options
    const {channel,chatId,senderId}=ticket
    if(channel==='qq'){
      if(chatId!=='private:'+owner || ticket.kind!=='private' || senderId!==owner) return
    }else if(channel==='feishu'){
      if(!ownerFeishuOpenId || senderId!==ownerFeishuOpenId || !ownerFeishuChats.includes(chatId) ||
        ticket.chatType!=='p2p' || !/^om_[A-Za-z0-9_-]{1,160}$/.test(ticket.messageId)) return
    }else return
    if(context.isolate) ticket.cwd=this.prepare(channel)
    const binding=channel==='qq'?'qq':'feishu:'+hash([chatId,senderId])
    ticket.open=(agent,blocked,replace)=>this.open(binding,agent,blocked,replace)
  }
  remember(agent,managed=false){
    const {session}=agent
    if(!session?.id || session.header?.parentSession!=null) return
    const key=sessionKey(session.id,this.options)
    if(!key) return
    let item=this.live.get(key)
    if(item?.agent.session!==session){
      const saved=JSON.parse(this.memory.store.meta('context:'+key)||'null')
      const state=saved?.id===session.id?saved:{id:session.id,since:Date.now(),queued:false}
      item={key,agent,state,managed:false}
      this.live.set(key,item)
    }
    item.agent=agent
    if(managed) item.managed=true
    return item
  }
  save(item){
    this.memory.store.setMeta('context:'+item.key,JSON.stringify(item.state))
  }
  current(id){
    requireInput(typeof id==='string' && id.length>0)
    const key=sessionKey(id,this.options)
    const item=this.live.get(key)
    requireInput(item && item.state.id===id,'当前会话已变化，请刷新',409)
    return item
  }
  measure(agent){
    const {session}=agent
    const meter=optional(this.ctx,'tokenMeter')
    const messages=session.deriveMessages?.()??[]
    let history=0,total=0
    for(const message of messages){
      const tokens=meter?.estimateMessage?.(message)??estimate(message)
      total+=tokens
      if(!['system','developer'].includes(message.role) &&
        !['time-context','runtime-context','agent-instructions','skill-catalog'].includes(message.source?.kind)) history+=tokens
    }
    const measured=meter?.measure?.(session)
    const pressure=meter?.contextPressure?.(session)
    return {history,total:measured?.totalTokens??total,window:pressure?.contextWindow??null,
      actual:pressure?.pressureTokens??null,meter:!!measured}
  }
  status(item){
    const {agent,state,key}=item
    const {db,zone}=this.memory
    const channel=channelOf(key)
    const today=localDate(Date.now(),zone)
    const stats=db.prepare(`SELECT min(e.created_at) AS first,max(e.created_at) AS last,
      min(e.day) AS oldest, max(CASE WHEN e.day<? AND r.start IS NULL THEN 1 ELSE 0 END) AS missing
      FROM episodes e LEFT JOIN reports r ON r.start=e.day AND r.kind='day' WHERE e.session_id=?`).get(today,state.id)
    const tokens=this.measure(agent)
    const rule=this.options.context
    const due=state.queued?'manual':rule.daily && stats.oldest && stats.oldest<today?'daily':
      rule.historyTokens && tokens.history>=rule.historyTokens?'tokens':
      rule.idleMinutes && stats.last && Date.now()-stats.last>=rule.idleMinutes*60000?'idle':null
    const cwd=optional(this.ctx,'workingDirectory')?.get?.(agent.session)??agent.session.header?.cwd
    const target=this.workspace(channel)
    const since=stats.first??state.since
    return {...state,channel,since,ageMinutes:Math.max(0,Math.floor((Date.now()-since)/60000)),last:stats.last,managed:item.managed,
      busy:!idle(agent)||this.locks.has(key),waiting:!!stats.missing||this.errors.has(agent.session),
      checkpointFailed:!!item.checkpointFailed,
      due,tokens,cwd:cwd||null,target,isolated:!!cwd&&resolve(cwd)===resolve(target),
      canCompact:!!optional(this.ctx,'compaction')?.compactNow,injected:item.injected??null}
  }
  async open(key,agent,blocked,replace){
    if(!agent?.session || key!==sessionKey(agent.session.id,this.options) || agent.session.header?.parentSession!=null) return
    const item=this.remember(agent,true)
    const status=this.status(item)
    if(!status.due || status.busy || status.waiting || blocked()) return
    this.locks.add(key)
    try{
      // Never dispose a session until its durable checkpoint is complete.
      try{
        const sessions=optional(this.ctx,'sessions')
        await sessions.flush(agent.session)
        item.checkpointFailed=false
      }catch{
        // Keep the inbound message on the original session and retry later.
        item.checkpointFailed=true
        return
      }
      if(this.live.get(key)!==item || !idle(agent) || blocked() || this.status(item).waiting ||
        sessionKey(agent.session.id,this.options)!==key) return
      const next=await replace()
      requireInput(next?.session?.id && next.session.id!==agent.session.id && !next.session.header?.parentSession &&
        key===sessionKey(next.session.id,this.options),'桥接未切换到正确的私聊会话',409)
      const fresh=this.remember(next,true)
      Object.assign(fresh.state,{previous:agent.session.id,reason:status.due,rotatedAt:Date.now(),queued:false})
      this.save(fresh)
      return next
    }finally{this.locks.delete(key)}
  }
  queue(id,queued){
    const item=this.current(id)
    requireInput(typeof queued==='boolean')
    requireInput(item.managed && !this.locks.has(item.key),'请先接入会话适配，或等待当前操作完成',409)
    item.state.queued=queued
    this.save(item)
    return {queued}
  }
  async compact(id){
    const item=this.current(id)
    const service=optional(this.ctx,'compaction')
    requireInput(idle(item.agent) && !this.locks.has(item.key) && service?.compactNow,'会话忙碌或压缩服务不可用',409)
    this.locks.add(item.key)
    try{
      const result=await service.compactNow(item.agent,AbortSignal.timeout(120000))
      return {tokens:result?.shadowedTokenCount??0}
    }finally{this.locks.delete(item.key)}
  }
  handoff(item){
    const {previous,rotatedAt}=item.state
    if(!previous || Date.now()-rotatedAt>=86400000 || sessionKey(previous,this.options)!==item.key) return []
    // Store only a pointer. Re-read the source after deletions and never
    // transfer a mixed-channel day report or an arbitrary system prompt.
    const rows=this.memory.db.prepare(`SELECT e.role,e.text,src.source,u.text AS input,e.created_at AS at
      FROM episodes e JOIN qq_log l ON e.id=l.id
      JOIN qq_log src ON src.id=coalesce(l.reply_to,l.id) JOIN episodes u ON u.id=src.id
      WHERE e.session_id=? AND u.session_id=e.session_id AND u.role='user'
      ORDER BY e.created_at DESC,e.rowid DESC LIMIT 100`).all(previous)
    const fs=feishuChat(previous)
    const safe=rows.filter(r=>(!fs || r.source?.startsWith('feishu:'+fs.chat+':om_')) &&
      !sensitive.test(r.input) && !sensitive.test(r.text) && !r.text.startsWith('/'))
    const tail=safe.slice(0,6).map(r=>({role:r.role,at:r.at,text:r.text.slice(0,320)}))
    const tasks=safe.slice(6).filter(r=>r.role==='user' && /提醒|待办|约好|别忘|记得|未完成|下次|todo|remind me/i.test(r.text))
      .slice(0,3).map(r=>({role:'user',at:r.at,text:r.text.slice(0,160),needsConfirmation:true}))
    // A day may include group conversations and other platforms. Only a
    // single-session report with verified sources is eligible for handoff.
    const report=this.memory.db.prepare(`SELECT r.start,r.body FROM reports r
      WHERE r.kind='day' AND r.start IN (SELECT day FROM episodes WHERE session_id=?)
      AND NOT EXISTS (SELECT 1 FROM episodes e JOIN qq_log q ON q.id=e.id WHERE e.day=r.start
        AND (e.session_id<>? OR (? AND e.role='user' AND coalesce(q.source,'') NOT GLOB ?)))
      ORDER BY r.start DESC LIMIT 1`).get(previous,previous,fs?1:0,'feishu:'+fs?.chat+':om_*')
    const summary=report&&!sensitive.test(report.body)?[{day:report.start,summary:report.body.slice(0,350)}]:[]
    return [...summary,...tasks,...tail]
  }
  prompt(agent,channel){
    const item=this.remember(agent)
    const source=this.memory.promptData(channel)
    const rule=this.options.context
    const data={facts:fit(source.facts,rule.factsTokens),recent:fit(source.recent,rule.recentTokens)}
    const persona=rule.personaTokens && rule[channel+'Instructions']?.trim()
    if(item){
      const tail=rule.handoffTokens?fit(this.handoff(item),rule.handoffTokens).sort((a,b)=>(a.at??0)-(b.at??0)):[]
      if(tail.length) data.handoff=tail
      const entries=Object.entries(data).map(([name,rows])=>({
        name,count:rows.length,tokens:rows.length?estimate(rows):0,
        topics:rows.map(r=>r.subject||r.day).filter(Boolean),
        times:rows.map(r=>r.at).filter(Boolean)
      }))
      if(persona) entries.unshift({name:'persona',count:1,tokens:estimate(persona),topics:[],times:[]})
      item.injected={at:Date.now(),entries}
    }
    return (persona?'本人为当前私聊设置的行为偏好如下。\n'+persona+'\n':'')+this.memory.prompt(channel,data)
  }
  observe(session,event){
    const key=sessionKey(session.id,this.options)
    const item=this.live.get(key)
    if(!item || item.agent.session!==session) return
    if(event.type==='session/closed'){this.live.delete(key);return}
    if(!['assistant/message','assistant/attempt'].includes(event.type)) return
    const d=event.data
    const usage=d.usage??d.stream?.findLast(r=>r.type==='chunk' && r.chunk.type==='usage')?.chunk.usage
    if(!usage) return
    const day=localDate(Date.now(),this.memory.zone)
    const store=this.memory.store
    const days=JSON.parse(store.meta('contextUsage')||'[]').filter(r=>r.day>=shift(day,-13))
    let row=days.find(r=>r.day===day)
    if(!row){row=totals(day);days.push(row)}
    row.input+=usage.inputTokens??0
    row.cache+=(usage.cacheReadTokens??0)+(usage.cacheWriteTokens??0)
    row.output+=usage.outputTokens??0
    row.requests++
    store.setMeta('contextUsage',JSON.stringify(days))
  }
  reset(){
    this.live.clear()
    this.memory.db.exec("DELETE FROM meta WHERE key LIKE 'context:%'")
  }
  view(){
    const today=localDate(Date.now(),this.memory.zone)
    const usage=JSON.parse(this.memory.store.meta('contextUsage')||'[]')
    return {policy:this.options.context,sessions:[...this.live.values()].filter(item=>
      sessionKey(item.state.id,this.options)===item.key).map(item=>this.status(item)),
      trend:Array.from({length:14},(_,i)=>{const day=shift(today,i-13);return usage.find(r=>r.day===day)??totals(day)})}
  }
}
