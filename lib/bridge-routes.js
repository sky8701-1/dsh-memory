// These functions are embedded in the generated bridge copies. Keep them
// self-contained so the bridges have no runtime dependency on this package.
export async function routeQQ(bridge,chatId,nickname,message){
  const ticket={channel:'qq',chatId,kind:message?.kind,senderId:message?.senderId}
  const registry=bridge.registry
  if(message?.kind==='private'){
    bridge.deps.memoryRoute?.(ticket)
    if(ticket.cwd){
      registry.memoryWorkspaces??=new Map()
      registry.memoryWorkspaces.set(chatId,ticket.cwd)
    }else registry.memoryWorkspaces?.delete(chatId)
  }
  let chat=await bridge.ensureChat(chatId,nickname)
  if(ticket.open){
    const blocked=()=>bridge.chats.get(chatId)!==chat || chat.busy ||
      !!chat.pendingTurnRoles.length || !!bridge.activeQuestionFor(chatId)
    await ticket.open(chat.agent,blocked,async()=>{
      await registry.resetChat(chatId)
      chat=await bridge.ensureChat(chatId,nickname)
      return chat.agent
    })
  }
  return chat
}

export async function routeFeishu(ctx,config,shared,msg,resolveAgent){
  const {chatId,chatType,senderId,messageId}=msg
  const ticket={channel:'feishu',chatId,chatType,senderId,messageId}
  if(!config.agentId && !shared.stateByChat.get(chatId)?.bound && chatType==='p2p'){
    ctx.emit('deepmemory/route',ticket)
  }
  const scoped=ticket.cwd?{...config,workspace:ticket.cwd}:config
  let resolved=await resolveAgent(ctx,scoped,shared,chatId)
  const state=shared.stateByChat.get(chatId)
  const old=state?.auto
  if(ticket.open && resolved.ok && old?.agent===resolved.agent){
    const blocked=()=>shared.stateByChat.get(chatId)?.auto!==old || state.bound || shared.relays.has(old.agent.id)
    await ticket.open(old.agent,blocked,async()=>{
      // Leave the persisted mapping intact until a new handle is ready.
      shared.stateByChat.delete(chatId)
      try{
        const next=await resolveAgent(ctx,{...scoped,persistSessions:false},shared,chatId)
        if(!next.ok) throw Error('飞书新会话创建失败')
        if(config.persistSessions!==false) shared.store?.set(chatId,next.agent.id)
        resolved=next
      }catch(error){
        const failed=shared.stateByChat.get(chatId)?.auto
        shared.stateByChat.set(chatId,state)
        if(failed && failed!==old){
          shared.chatByAgent.delete(failed.agent.id)
          await failed.dispose()
        }
        throw error
      }
      shared.chatByAgent.delete(old.agent.id)
      try{await old.dispose()}catch{ctx.logger.warn('飞书旧会话释放失败')}
      return resolved.agent
    })
  }
  return resolved
}
