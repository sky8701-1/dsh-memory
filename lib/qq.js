// dsh-onebot-qq 0.12.x. Only trust the outermost bridge-generated envelope.
export function chat(id) {
  const m = /^onebot-(private|group)-(\d{1,20})(?:-[a-z0-9-]+)?$/i.exec(id)
  return m && { kind:m[1], target:m[2] }
}

// dsh-feishu-bot creates feishu-<chatId>-<suffix> sessions. Only chats the
// owner explicitly listed may be treated as their private conversation.
export function feishuChat(id) {
  const m = /^feishu-(oc_[A-Za-z0-9]+)(?:-[A-Za-z0-9-]+)?$/.exec(id)
  return m && { kind:'private', chat:m[1] }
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

export function recorder(memory,owner,options={}) {
  const feishuChats=new Set((options.feishuChats??[]).map(String))
  const pending=new Map()
  return (session,event,now=Date.now())=>{
    const id=String(session?.id??'')
    const room=chat(id)
    const froom=feishuChat(id)
    const feishu=froom && feishuChats.has(froom.chat)
    if ((!room && !feishu) || session?.header?.parentSession || (room?.kind==='private' && room.target!==owner)) return
    const data=event?.data
    if(event?.type==='turn/end' || event?.type==='session/closed') return pending.delete(id)
    if(feishu){
      // The Feishu bridge delivers the owner's text directly (no QQ envelope).
      // Only real user input opens a new turn here; DSH's metadata events carry
      // other source kinds and must not break the pending reply pairing.
      if(event?.type==='user/message'){
        if(data?.source?.kind==='user'){
          pending.delete(id)
          const body=visible(data.content)
          if(body && !/^[/]/.test(body)){
            const ref=memory.append(id,'user',body,null,null,now)
            if(ref) pending.set(id,{ref,now})
          }
        }
        return
      }
      if(event?.type==='assistant/message'){
        const entry=pending.get(id)
        if(!entry || now-entry.now>1800000) return
        const body=visible(data?.message?.content)
        if(!body || body==="[[不回]]" || /^(?:NO_REPLY|\[SILENT\])$/i.test(body)) return
        memory.append(id,'assistant',body,null,entry.ref,now)
      }
      return
    }
    if(event?.type==='user/message'){
      // DSH also records metadata as user/message events (time-context,
      // runtime-context, agent-instructions, skill-catalog...). They arrive
      // in the same turn after the real QQ input, so treating them as a new
      // input would delete the pending ref and silently drop every bot reply.
      const kind=data?.source?.kind
      if(kind!=='plugin:dsh-onebot'){
        if(kind===undefined || kind==='user') pending.delete(id)
        return
      }
      pending.delete(id)
      const msg=parse(visible(data.content))
      if(!msg || !msg.body || msg.sender!==owner || msg.group!==(room.kind==='group') || /^[/]/.test(msg.body)) return
      if(/^(?:\[合并转发|一段合并转发（)/.test(msg.body)) return
      if(/^(?:\[引用\]|引用了 .+ 的话：|引用了一句：)/.test(msg.body)){
        const lines=msg.body.split("\n")
        if(lines.length!==2) return
        msg.body=lines[1].trim()
        if(!msg.body) return
      }
      const key=msg.mid ? [room.kind,room.target,msg.mid].join(':') : null
      const ref=memory.append(id,'user',msg.body,key,null,now)
      if(ref) pending.set(id,{ref,now})
    } else if(event?.type==='assistant/message'){
      const entry=pending.get(id)
      if(!entry || now-entry.now>1800000) return
      const body=visible(data?.message?.content)
      if(!body || body==="[[不回]]" || /^(?:NO_REPLY|\[SILENT\])$/i.test(body)) return
      memory.append(id,'assistant',body,null,entry.ref,now)
    }
  }
}
