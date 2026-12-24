// dsh-onebot-qq 0.12.x. Only trust the outermost bridge-generated envelope.
export function chat(id) {
  const m = /^onebot-(private|group)-(\d{1,20})(?:-[a-z0-9-]+)?$/i.exec(id)
  return m && { kind:m[1].toLowerCase(), target:m[2] }
}

// A chat ID is only a routing hint. Both groups and DMs use oc_ IDs.
export function feishuChat(id) {
  const m = /^feishu-(oc_[A-Za-z0-9]+)(?:-[A-Za-z0-9-]+)?$/.exec(id)
  return m && { chat:m[1] }
}

export function parse(raw) {
  const text = raw.replace(/\r\n/g,'\n').replace(/^【当前目标】[^\n]*\n/,'')
  const m = /^(?:\[受限用户:仅问答\] )?\[\d\d:\d\d(?: [^\n]*\((\d+)\)·(?:管理员|成员))?\](?:\[@我\])? <user_message qq="(\d+)" nickname="[^"\n]*"(?: mid="([^"\n]+)")?>\n([\s\S]+)\n<\/user_message>$/.exec(text)
  if (m) {
    if ((m[1] && m[1] !== m[2]) || /<\/?user_message\b/.test(m[4])) return
    return {group:!!m[1], sender:m[2], mid:m[3], body:m[4].trim()}
  }
  const p = /^\d\d:\d\d [^（\n]{1,40}（QQ (\d+)(?:，(?:成员|管理员)(?:，只回答问题)?)?）(私聊你|在群里说|在群里@了你)(?:，这条编号 ([^\s：，]{1,40}))?：\n([\s\S]+)$/.exec(text)
  if (!p) return
  const lines=p[4].split('\n')
  if (lines.some(l=>l && !l.startsWith('　　'))) return
  return {group:p[2]!=='私聊你', sender:p[1], mid:p[3], body:lines.map(l=>l.slice(2)).join('\n').trim()}
}

function visible(blocks) {
  return Array.isArray(blocks) ? blocks.filter(b=>b?.type==='text' && typeof b.text==='string').map(b=>b.text).join('\n').trim() : ''
}

// Only the bridge can supply source metadata. Never infer identity from text.
function input(session,data,owner,options){
  if(session?.header?.parentSession!=null) return
  const id=session?.id
  const fs=feishuChat(id)
  const text=visible(data?.content)
  if(fs){
    const f=data?.source?.feishu
    if(data?.source?.kind!=='user' || !options.ownerFeishuChats?.includes(fs.chat) ||
      !options.ownerFeishuOpenId || f?.senderId!==options.ownerFeishuOpenId ||
      f.chatType!=='p2p' || f.chatId!==fs.chat ||
      typeof f.messageId!=='string' || !/^om_[A-Za-z0-9_-]{1,160}$/.test(f.messageId)) return
    if(!text || text.startsWith('/')) return
    return {body:text,channel:'feishu',key:['feishu',fs.chat,f.messageId].join(':')}
  }
  const room=chat(id)
  if(room?.kind==='group' && options.recordGroups===false) return
  if(!room || data?.source?.kind!=='plugin:dsh-onebot' ||
    (room.kind==='private' && room.target!==owner)) return
  const msg=parse(text)
  if(!msg || msg.sender!==owner || msg.group!==(room.kind==='group')) return
  if(/^(?:\[合并转发|一段合并转发（)/.test(msg.body)) return
  if(/^(?:\[引用\]|引用了 .+ 的话：|引用了一句：)/.test(msg.body)){
    const lines=msg.body.split('\n')
    if(lines.length!==2) return
    msg.body=lines[1].trim()
  }
  if(!msg.body || msg.body.startsWith('/')) return
  const key=msg.mid ? [room.kind,room.target,msg.mid].join(':') : null
  return {body:msg.body,key,channel:msg.group?null:'qq'}
}

const metadata=new Set(['time-context','runtime-context','agent-instructions','skill-catalog'])
const boundary=type=>type==='turn/start' || type==='turn/end' || type==='session/closed'

// DSH claims the inbox before it assembles the prompt. A session ID by itself
// is never proof of a private turn. Mixed or unverified claims revoke access.
export function privateAccess(owner,options){
  const grants=new WeakMap()
  function verify(session,message){
    if(!session || grants.get(session)===false) return
    grants.set(session,input(session,message,owner,options)?.channel || false)
  }
  return {
    claim({agent,message}){
      verify(agent?.session,message)
    },
    observe(session,event){
      if(boundary(event?.type)) grants.delete(session)
      else if(event?.type==='user/message' && !metadata.has(event.data?.source?.kind)){
        verify(session,event.data)
      }
    },
    channel(agent){
      const session=agent?.session??agent
      if(session?.header?.parentSession!=null || agent?.header?.parentSession!=null) return
      return grants.get(session) || undefined
    }
  }
}

export function recorder(memory,owner,options={}) {
  const pending=new WeakMap()
  return (session,event,now=Date.now())=>{
    const id=String(session?.id??'')
    if(session?.header?.parentSession!=null || (!chat(id) && !feishuChat(id))) return
    if(boundary(event?.type)) return pending.delete(session)
    const data=event?.data
    if(event?.type==='user/message'){
      // Context snapshots are logged after the input, before the model reply.
      if(metadata.has(data?.source?.kind)) return
      const msg=input(session,data,owner,options)
      const previous=pending.get(session)
      if(msg?.key && previous?.key===msg.key && !previous.answered) return
      pending.delete(session)
      if(!msg) return
      const ref=memory.append(id,'user',msg.body,msg.key,null,now,msg.channel)
      if(ref) pending.set(session,{ref,now,key:msg.key,answered:false})
    }else if(event?.type==='assistant/message'){
      const entry=pending.get(session)
      if(!entry || now-entry.now>1800000) return
      const body=visible(data?.message?.content)
      if(!body || body==="[[不回]]" || /^(?:NO_REPLY|\[SILENT\])$/i.test(body)) return
      const mid=data.message.id
      const key=typeof mid==='string' && mid ? 'assistant:'+id+':'+mid : null
      memory.append(id,'assistant',body,key,entry.ref,now)
      entry.answered=true
    }
  }
}
