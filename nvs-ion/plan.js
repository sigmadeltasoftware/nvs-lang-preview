// One integer depth per row. The draw shader reconstructs the requested
// sample grid from this window, including fractional strides at 1024.
export const depth = 1536
export async function createPlanner(bytes) {
  const { instance } = await WebAssembly.instantiate(bytes)
  const host = instance.exports
  const address = Number(host.base)
  if (!address) throw new Error('Missing planner output address')
  const record = new Uint32Array(host.memory.buffer, address, 4)
  return (previous, tick) => {
    if (tick !== (tick >>> 0) || tick >= 1048576) throw new RangeError('Invalid flight tick')
    host.update(previous ?? (tick + depth), tick, address)
    // Borrow the four words directly until the next call. The GPU consumes
    // world origin, physical slot and both row counts in one dispatch.
    return record
  }
}

// nvs Metal scalar byte map, one stage, no reduction or mask.
export function fadeTable(plan) {
  const words = plan.trim().split(' ')
  const table = words.slice(6).map(Number)
  if (words.slice(0, 6).join(' ') !== 'NVSC1 1 0 0 0 0' || table.length !== 256 ||
      table.some(n => !Number.isInteger(n) || n < 0 || n > 255)) throw new Error('Invalid nvs-ion interpolation plan')
  return Uint8Array.from(table)
}
