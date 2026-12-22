import {writeFileSync} from 'node:fs'
import {fileURLToPath} from 'node:url'
const name=fileURLToPath(new URL('./plugin.mjs',import.meta.url))
const target=fileURLToPath(new URL('./cordis.yml',import.meta.url))
writeFileSync(target,'- insert:\n    - id: helixflow\n      name: '+JSON.stringify(name)+'\n')
console.log(target)
