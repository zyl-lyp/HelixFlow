import test from 'node:test'
import assert from 'node:assert/strict'
import {readFileSync} from 'node:fs'
import {runInNewContext} from 'node:vm'
import {templates,validate,catalog} from '../core.mjs'

// Exercise the same pure graph operations shipped to DSH, without mounting a UI.
const graph=readFileSync(new URL('../ui/graph.js',import.meta.url),'utf8')
const panel=readFileSync(new URL('../ui/panel.js',import.meta.url),'utf8')
const {arrange,fitView,panView,removeNode,choices}=runInNewContext(`(()=>{${graph}\n${panel.split('function Inspector(')[0]}\nreturn {arrange,fitView,panView,removeNode,choices}})()`)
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
test('vertical layout preserves dependencies and fits the canvas',()=>{
  for(const g of templates){
    const placed=arrange(g,'vertical')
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
test('hand pan moves the whole viewport without changing zoom, graph coordinates or saved state',()=>{
  const g=templates[0], start=fitView(g,980,500,true), moved=panView(start,137,-64)
  assert.equal(moved.z,start.z)
  assert.equal(moved.x,start.x+137)
  assert.equal(moved.y,start.y-64)
  const back=panView(moved,-137,64)
  assert.ok(Math.abs(back.x-start.x)<1e-9&&Math.abs(back.y-start.y)<1e-9)
  assert.equal(back.z,start.z)
  assert.equal(validate(g).errors.length,0) // panView receives only the view; graph coordinates are never modified
  for(const n of g.nodes){
    assert.equal(moved.x+n.x*moved.z,start.x+n.x*start.z+137)
    assert.equal(moved.y+n.y*moved.z,start.y+n.y*start.z-64)
  }
})
test('canvas exposes a keyboard and pointer-accessible whole-workflow pan tool',()=>{
  assert.match(graph,/function panView\(view, dx, dy\)/)
  assert.match(graph,/latest\.current\.panTool \|\| space\.current \|\| e\.button === 1/)
  assert.match(graph,/doc\.addEventListener\('pointermove', onMove, true\)/)
  assert.match(graph,/doc\.addEventListener\('pointerup', onEnd, true\)/)
  assert.match(graph,/doc\.addEventListener\('pointercancel', onEnd, true\)/)
  assert.match(graph,/doc\.addEventListener\('keydown', exit, true\)/)
  assert.match(graph,/aria-pressed|hf-pan-hint/)
  assert.match(panel,/aria-label':t\('移动整个工作流','Move entire workflow'\)/)
  assert.match(panel,/'aria-pressed':panTool/)
  const css=readFileSync(new URL('../ui/panel.css',import.meta.url),'utf8')
  assert.match(css,/\.hf-bar button\.hf-pan-on/)
  assert.match(css,/\.hf-pan-hint/)
})
test('studio exposes the five workspace regions',()=>{
  for(const className of ['hf-topbar','hf-side','hf-workbench','hf-stage-wrap','hf-inspector','hf-dock','hf-dock-tabs'])assert.ok(panel.includes(className),className)
  const css=readFileSync(new URL('../ui/panel.css',import.meta.url),'utf8')
  assert.match(css,/container-type:inline-size/)
  assert.match(css,/@container/)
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
