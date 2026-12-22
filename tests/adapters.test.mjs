import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,readFileSync,rmSync} from 'node:fs'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {jobFor,templates} from '../core.mjs'
import {launch} from '../server.mjs'
for(let [tool,index] of [['obabel',2],['pocket',4]])test(tool,{skip:!process.env.TEST_ADAPTERS},async t=>{
 let root=mkdtempSync(join(tmpdir(),'hf-adapter-'))
 t.after(()=>rmSync(root,{recursive:true,force:true}))
 let profile={root,parallel:1}
 let run=launch(profile,jobFor(templates[index],profile,'run','example'))
 let log='';run.stdout.on('data',b=>log+=b);run.stderr.on('data',b=>log+=b)
 let code=await new Promise(r=>run.on('close',r))
 assert.equal(code,0,log)
 const text=readFileSync(join(root,'example',tool==='pocket'?'site/contacts.tsv':'convert/canonical.smi'),'utf8')
 console.log(text)
 if(tool==='pocket'){assert.match(text,/3\.0\t1\t1\t1/);assert.match(text,/7\.0\t0\t0\t1/)}
 else assert.equal(text.trim().split('\n').length,2)
})
