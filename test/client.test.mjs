import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'

test('the DSH Web loader pairs the sidebar entry with a renderable main panel',()=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url)))
  assert.equal(pkg.dsh.client?.platform,'web')
  let module
  runInNewContext(readFileSync(new URL('../'+pkg.exports['./client'],import.meta.url),'utf8'),{
    window:{__ModuleLoader__:{load:m=>{module=m}}}
  })
  assert.equal(module.id,pkg.name)
  const slots={}
  const plugin=module.factory(name=>{
    assert.equal(name,'react')
    return {createElement:(type,props,...children)=>({type,props,children})}
  })
  plugin.apply({slots:{inject:(name,fn)=>fn(),register:(options,component)=>{slots[options.name]={options,component}}}})
  const icon=slots['sidebar.panellist']
  assert.equal(icon.component({size:20}).type,'svg')
  assert.equal(slots.main.options.key,icon.options.id)
  assert.equal(typeof slots.main.component,'function')
})
