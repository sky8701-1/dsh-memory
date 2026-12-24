import {randomUUID} from 'node:crypto'
import {join} from 'node:path'
import {chmodSync,existsSync,lstatSync,mkdirSync,readdirSync} from 'node:fs'
import {requireInput} from './management.js'

const pattern=/^memory-\d{13}-[0-9a-f-]{36}\.db$/
const tables=['facts','episodes','diary','qq_log','reports','pieces','revisions','recent_inputs','memory_blocks','vec']

function folder(dir){
  const path=join(dir,'backups')
  if(!existsSync(path)) mkdirSync(path,{mode:0o700})
  requireInput(lstatSync(path).isDirectory(),'备份目录不可用',409)
  return path
}
export function listSnapshots(dir){
  const path=folder(dir)
  return readdirSync(path).filter(name=>pattern.test(name)).sort().reverse().flatMap(name=>{
    const stat=lstatSync(join(path,name))
    return stat.isFile()?[{name,at:Number(name.slice(7,20)),size:stat.size}]:[]
  })
}
export function snapshot(dir,db){
  const name=`memory-${Date.now()}-${randomUUID()}.db`
  const file=join(folder(dir),name)
  // SQLite reads a consistent snapshot including committed WAL frames.
  db.prepare('VACUUM main INTO ?').run(file)
  chmodSync(file,0o600)
  return {name}
}
export function restore(dir,memory,{name,confirm}){
  requireInput(typeof name==='string' && pattern.test(name) && name===confirm,'请选择并确认备份')
  const file=join(folder(dir),name)
  requireInput(existsSync(file) && lstatSync(file).isFile(),'备份不存在',404)
  const {db,store}=memory
  db.prepare('ATTACH DATABASE ? AS saved').run(file)
  try{
    requireInput(db.prepare('PRAGMA saved.integrity_check').get().integrity_check==='ok','备份校验失败',409)
    const meta=db.prepare('SELECT value FROM saved.meta WHERE key=?')
    for(const key of ['identity','schemaVersion']){
      requireInput(meta.get(key)?.value===store.meta(key),'备份账号、时区或数据库版本不匹配',409)
    }
    for(const table of tables){
      const columns=schema=>db.prepare(`PRAGMA ${schema}.table_info(${table})`).all().map(c=>c.name).join(',')
      requireInput(columns('main')===columns('saved'),'备份结构不兼容',409)
    }
    const rollback=snapshot(dir,db).name
    memory.atomic(()=>{
      for(const table of tables){
        db.exec(`DELETE FROM main.${table}; INSERT INTO main.${table} SELECT * FROM saved.${table}`)
      }
      // Keep current service configuration and schedule confirmation, never
      // re-use FTS rowids from a different database file.
      store.rebuildFts()
      for(const key of ['lastCommit','lastRecovery']) store.setMeta(key,meta.get(key)?.value??'')
    })
    return {rollback}
  }finally{
    db.exec('DETACH DATABASE saved')
  }
}
