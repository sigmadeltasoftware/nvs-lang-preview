// The release adapter is built from frontend.nvs with the compiler libraries.
// Verify the host archive before decompressing it into the private build folder.
import { createHash } from 'node:crypto'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { gunzipSync } from 'node:zlib'

const out = process.argv[2]
const { ok, version, target } = JSON.parse(readFileSync(join(out, 'plan.json'), 'utf8'))
if (!ok || version !== '0.3.0') throw new Error('Use nvs 0.3.0 to rebuild this preview')
const file = `ionmir-0.3.0-${target}.gz`
const sums = readFileSync(new URL('./ionmir.sha256', import.meta.url), 'utf8')
const expected = sums.trim().split('\n').map(line => line.split('  ')).find(([, name]) => name === file)
if (!expected) throw new Error(`Unsupported build host ${target}`)
const archive = join(process.env.NVS_ION_TOOLS || '.', file)
let bytes
try {
  bytes = readFileSync(archive)
} catch (error) {
  if (error.code !== 'ENOENT') throw error
  console.error(`Download ${file} from the nvs v0.3.0 release and set NVS_ION_TOOLS to its directory.`)
  process.exit(1)
}
if (createHash('sha256').update(bytes).digest('hex') !== expected[0]) {
  throw new Error(`Checksum mismatch for ${file}`)
}
writeFileSync(join(out, 'compiler'), gunzipSync(bytes), { mode: 0o700, flag: 'wx' })
