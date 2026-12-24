import {randomUUID} from 'node:crypto'
import {join,resolve} from 'node:path'
import {existsSync,readFileSync,writeFileSync,renameSync,unlinkSync} from 'node:fs'
import {hash} from './periods.js'
import {findTask} from './task.js'
import {policy} from './context.js'
import {PanelError,requireInput,overview,calendar,listing,saveFact,history,removeFact} from './management.js'
import {listSnapshots,snapshot,restore} from './snapshots.js'

function settings(dir,options){
  const path=join(dir,'config.json')
  const raw=existsSync(path)?readFileSync(path,'utf8'):'{}'
  const {owner,zone,time,realtime,recordGroups,ownerFeishuChats,ownerFeishuOpenId}=options
  return {raw,path,config:{owner:'•••'+owner.slice(-3),zone,time,realtime,recordGroups,ownerFeishuChats,ownerFeishuOpenId,version:hash(raw)}}
}
function persist(dir,options,input,appliedVersion){
  const {raw,path,config}=settings(dir,options)
  requireInput(config.version===appliedVersion,'配置文件已在外部修改，请重启服务后再编辑',409)
  requireInput(input.version===config.version,'配置已更改，请刷新',409)
  const patch=input.action==='configureContext'?{context:policy(input.policy??null)}:generalSettings(input)
  const file={...JSON.parse(raw.replace(/^\uFEFF/,'')),...patch}
  const tmp=path+'.'+randomUUID()+'.tmp'
  const content=JSON.stringify(file,null,2)+'\n'
  writeFileSync(tmp,content,{flag:'wx',mode:0o600})
  try{renameSync(tmp,path)}catch(e){unlinkSync(tmp);throw e}
  Object.assign(options,patch)
  return hash(content)
}
function generalSettings(input){
  const {time,realtime,recordGroups,ownerFeishuChats:chats,ownerFeishuOpenId:sender}=input
  requireInput(typeof time==='string' && /^([01]\d|2[0-3]):[0-5]\d$/.test(time),'时间须为 HH:mm')
  requireInput(typeof realtime==='boolean' && typeof recordGroups==='boolean')
  requireInput(Array.isArray(chats) && chats.length<=32 && chats.every(x=>typeof x==='string' && /^oc_[A-Za-z0-9]{1,128}$/.test(x)),'飞书私聊 ID 无效')
  requireInput(typeof sender==='string' && ((!chats.length && !sender) || /^ou_[A-Za-z0-9_-]{1,128}$/.test(sender)),'请填写对应的飞书 Open ID')
  return {time,realtime,recordGroups,ownerFeishuChats:[...new Set(chats)],ownerFeishuOpenId:sender}
}

function result(data,status=200){
  return Response.json(data,{status,headers:{'cache-control':'no-store','x-content-type-options':'nosniff'}})
}
export function attachPanel(ctx,{memory,options,dir,cwd,preset,runtime,refresh,contexts}){
  const {db}=memory
  let appliedVersion=settings(dir,options).config.version
  let busy=false,lastRun=0
  async function taskInfo(){
    const service=runtime.schedule
    if(!service) return {state:'unavailable'}
    const task=await findTask(service)
    if(!task) return {state:'missing'}
    const target=task.target?.create
    const valid=task.target?.kind==='new' && target?.agentPreset===preset &&
      typeof target?.cwd==='string' && resolve(target.cwd)===cwd
    const state=!valid?'mismatch':task.executionActive?'running':task.active===false?'paused':task.status??'active'
    return {state,id:task.id,next:task.scheduledAt??null,time:task.time??options.time}
  }
  async function perform(input){
    switch(input.action){
      case 'overview':{
        const task=await taskInfo().catch(()=>({state:'unavailable'}))
        return {...overview(memory,options),task,requestedAt:lastRun||null}
      }
      case 'calendar':return calendar(db,input)
      case 'episodes':case 'reports':case 'facts':return listing(db,input)
      case 'history':return history(db,input)
      case 'context':{
        const {config}=settings(dir,options)
        return {...contexts.view(),version:config.version,changedExternally:appliedVersion!==config.version}
      }
      case 'configureContext':
        appliedVersion=persist(dir,options,input,appliedVersion)
        return {saved:true}
      case 'rotate':return contexts.queue(input.id,input.queued)
      case 'compact':return contexts.compact(input.id)
      case 'save':return saveFact(memory,input)
      case 'previewDelete':case 'delete':return removeFact(memory,input)
      case 'settings':{
        const {config}=settings(dir,options)
        return {config:{...config,changedExternally:appliedVersion!==config.version},backups:listSnapshots(dir)}
      }
      case 'configure':{
        appliedVersion=persist(dir,options,input,appliedVersion)
        refresh()
        if(runtime.check) await runtime.check(false)
        const task=await taskInfo().catch(()=>({state:'unavailable'}))
        return {scheduled:task.state==='active' && task.time?.slice(0,5)===options.time}
      }
      case 'run':{
        const task=await taskInfo()
        requireInput(task.state==='active' && !runtime.working,'整理任务当前不可运行',409)
        requireInput(memory.next(),'当前没有已到期的材料',409)
        requireInput(Date.now()-lastRun>60000,'已请求整理，请稍后刷新',409)
        const res=await runtime.schedule.run({id:task.id})
        requireInput(res && !res.code,'调度未接受请求，请检查 DSH 任务',409)
        lastRun=Date.now()
        memory.store.setMeta('lastRecovery',String(lastRun))
        return {queued:true}
      }
      case 'backup':return snapshot(dir,db)
      case 'restore':{
        const task=await taskInfo()
        requireInput(!runtime.working && task.state!=='running' && Date.now()-lastRun>60000,'整理正在进行，请稍后恢复',409)
        requireInput(!contexts.locks.size,'会话操作尚未完成',409)
        const restored=restore(dir,memory,input)
        contexts.reset()
        refresh()
        return restored
      }
      default:throw new PanelError('不支持的操作')
    }
  }
  // Exact connection routes are fenced by DSH and limited to owner peers.
  // No standalone server, model tools, or unauthenticated fallback.
  ctx.inject(['connection'],scope=>{
    if(!scope.connection?.fetch?.register) return
    scope.effect(()=>scope.connection.fetch.register({
      path:'/api/deepmemory-qq/panel',methods:['POST'],requestBody:'buffered',
      async fetch(request){
        try{
          requireInput(request.method==='POST','只接受 POST 请求',405)
          const site=request.headers.get('sec-fetch-site')
          requireInput((!site || site==='same-origin') && request.headers.get('x-dsh-memory')==='panel','请求来源无效',403)
          requireInput(/^application\/json(?:;|$)/i.test(request.headers.get('content-type')??''),'仅支持 JSON',415)
          const bytes=await request.arrayBuffer()
          requireInput(bytes.byteLength<=65536,'请求过长',413)
          let input
          try{input=JSON.parse(new TextDecoder().decode(bytes))}catch{throw new PanelError('请求格式有误')}
          requireInput(input && typeof input==='object' && !Array.isArray(input))
          const mutation=['run','configure','configureContext','rotate','compact','save','delete','restore','backup'].includes(input.action)
          if(mutation){
            requireInput(!busy,'正在处理其他操作，请稍后再试',409)
            busy=true
          }
          try{return result(await perform(input))}finally{if(mutation) busy=false}
        }catch(e){
          if(e instanceof PanelError) return result({error:e.message},e.status)
          console.warn('deepmemory-qq: 管理操作失败',e.code??e.name)
          return result({error:'操作失败，请检查文件权限、调度服务或数据库状态'},500)
        }
      }
    }))
  })
}
