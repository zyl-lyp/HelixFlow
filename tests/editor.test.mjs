import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {templates,validate,catalog} from '../core.mjs'

// Exercise the same pure graph operations shipped to DSH, without mounting a UI.
const graph=readFileSync(new URL('../ui/graph.js',import.meta.url),'utf8')
const panel=readFileSync(new URL('../ui/panel.js',import.meta.url),'utf8')
const {arrange,fitView,removeNode,choices}=runInNewContext(`(()=>{${graph}\n${panel.split('function Inspector(')[0]}\nreturn {arrange,fitView,removeNode,choices}})()`)
test('all templates retain dependencies and fit in a narrow overview',()=>{
  for(const g of templates){
    const placed=arrange(g)
    assert.deepEqual(validate(placed).order,validate(g).order)
    for(const width of [320,640,980]){
      const v=fitView(placed,width,500,true)
      for(const n of placed.nodes){
        assert.ok(v.x+n.x*v.z>=0 && v.x+(n.x+184)*v.z<=width)
        assert.ok(v.y+n.y*v.z>=0 && v.y+(n.y+94)*v.z<=500)
      }
    }
  }
})
test('removing a branch point clears downstream bindings and preserves the original',()=>{
  const g=templates[0], draft=removeNode(g,'match')
  assert.equal(validate(draft,true).errors.length,3)
  assert.throws(()=>validate(draft),/缺少输入/)
  assert.equal(validate(g).errors.length,0)
})
test('inspector excludes downstream nodes, self references and incompatible types',()=>{
  const g=templates[0],D=catalog()
  assert.deepEqual([...choices(g,D,'norm1','table')],['rna.file','prot.file','norm2.table'])
  assert.deepEqual([...choices(g,D,'order','pairs')],['match.pairs'])
  assert.ok(!choices(g,D,'match','*').includes('out.report'))
})
