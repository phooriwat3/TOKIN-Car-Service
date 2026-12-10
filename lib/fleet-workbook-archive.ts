const maxExpandedBytes = 32 * 1024 * 1024;
const maxEntryBytes = 8 * 1024 * 1024;
const maxEntries = 256;

export async function validateWorkbookArchive(bytes: ArrayBuffer) {
  const view = new DataView(bytes);
  const end = view.byteLength;
  const invalid = () => new Error("This workbook could not be read. Export it as an unencrypted .xlsx file and try again.");
  const u16 = (offset: number) => view.getUint16(offset, true);
  const u32 = (offset: number) => view.getUint32(offset, true);
  let footer = end - 22;
  while (footer >= Math.max(0, end - 65557) &&
    (u32(footer) !== 0x06054b50 || footer + 22 + u16(footer + 20) !== end)) footer--;
  if (footer < Math.max(0, end - 65557)) throw invalid();
  const entries = u16(footer + 10);
  const start = u32(footer + 16);
  if (u16(footer + 4) || u16(footer + 6) || entries !== u16(footer + 8) ||
      !entries || entries > maxEntries || start + u32(footer + 12) !== footer) throw invalid();

  let offset = start;
  let expanded = 0;
  const names = new Set<string>();
  const ranges: [number, number][] = [];
  for (let entry = 0; entry < entries; entry++) {
    if (offset + 46 > footer || u32(offset) !== 0x02014b50) throw invalid();
    const flags = u16(offset + 8);
    const method = u16(offset + 10);
    const compressed = u32(offset + 20);
    const expected = u32(offset + 24);
    const nameLength = u16(offset + 28);
    const local = u32(offset + 42);
    const nameOffset = offset + 46;
    offset = nameOffset + nameLength + u16(offset + 30) + u16(offset + 32);
    if (offset > footer || flags & 1 || ![0, 8].includes(method) ||
        local + 30 > start || u32(local) !== 0x04034b50 || u16(local + 6) !== flags ||
        u16(local + 8) !== method || u16(local + 26) !== nameLength) throw invalid();
    const data = local + 30 + nameLength + u16(local + 28);
    if (data + compressed > start || ranges.some(([a, b]) => local < b && a < data + compressed)) throw invalid();
    ranges.push([local, data + compressed]);
    const decoder = new TextDecoder("utf-8", { fatal: true });
    const name = decoder.decode(new Uint8Array(bytes, nameOffset, nameLength));
    const localName = decoder.decode(new Uint8Array(bytes, local + 30, nameLength));
    if (!name || name !== localName || /[\\:\x00-\x1f]/.test(name) ||
        name.startsWith("/") || name.split("/").some(part => part === ".." || part === ".") || names.has(name)) throw invalid();
    names.add(name);
    expanded += expected;
    if (expected > maxEntryBytes || expanded > maxExpandedBytes)
      throw new Error("The expanded workbook is too large. Copy the vehicle rows into the template.");
    if (method === 0) {
      if (compressed !== expected) throw invalid();
      continue;
    }
    const stream = new Blob([bytes.slice(data, data + compressed)]).stream();
    const reader = stream.pipeThrough(new DecompressionStream("deflate-raw")).getReader();
    let actual = 0;
    try {
      for (;;) {
        const { done, value } = await reader.read();
        if (done) break;
        actual += value.byteLength;
        if (actual > expected) throw invalid();
      }
      if (actual !== expected) throw invalid();
    } finally {
      await reader.cancel().catch(() => undefined);
      reader.releaseLock();
    }
  }
  if (offset !== footer || !names.has("[Content_Types].xml") || !names.has("xl/workbook.xml")) throw invalid();
}
