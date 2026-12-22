import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, readFileSync, rmSync, writeFileSync, mkdirSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {spawnSync} from 'node:child_process'
import {jobFor, templates, validate} from '../core.mjs'

const i = templates.findIndex(g => g.name === 'Riff-Diff · 蛋白从头设计')
const python = process.env.HELIX_TEST_PYTHON || (process.platform === 'win32' ? 'C:/Python314/python.exe' : 'python3')
const worker = readFileSync(new URL('../worker.py', import.meta.url), 'utf8')

test('Riff-Diff template validates: six compute stages follow the two sources in order', () => {
  assert.ok(i >= 0)
  assert.deepEqual(validate(templates[i]).order, ['theozyme', 'config', 'design', 'library', 'screen', 'refine', 'evaluate', 'variants'])
  const n = Object.fromEntries(templates[i].nodes.map(x => [x.id, x]))
  assert.equal(n.library.inputs.plan, 'design.plan')
  assert.equal(n.variants.inputs.evaluated, 'evaluate.evaluated')
})

test('Riff-Diff stages write typed handoff plans only (safe dummy PDB; no protein design)', {skip: !(process.platform !== 'win32' || process.env.HELIX_TEST_PYTHON)}, t => {
  const root = mkdtempSync(join(tmpdir(), 'helix-riffdiff-'))
  t.after(() => rmSync(root, {recursive: true, force: true}))
  const g = structuredClone(templates[i])
  g.nodes.find(n => n.id === 'design').params = {out: join(root, 'out'), repo: root, python: 'python3', jobstarter: 'Local', gpus: 1}
  const pdb = join(root, 'dummy-only-for-this-test.pdb')
  writeFileSync(pdb, 'REMARK HelixFlow test placeholder, not a theozyme\n')
  const design = jobFor(g, {root: join(root, 'runs'), python, parallel: 1, timeout: 30, files: {riffTheozyme: pdb}}, 'run', 'riff')
  const first = design.jobs.find(j => j.id === 'design')
  assert.equal(first.builtin, 'riffDesign')
  const input = JSON.stringify(design)
  const p = spawnSync(python, ['-I', '-u', '-c', worker], {input, encoding: 'utf8'})
  assert.equal(p.status, 0, p.stderr + p.stdout.slice(-1000))
  assert.match(p.stdout, /"event": "done"/)
  assert.doesNotMatch(p.stdout, /"status": "failed"/)
})