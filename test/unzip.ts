import assert from 'node:assert/strict';
import { crc32 } from 'node:zlib';

/** Lee el ZIP desde el directorio central, como un programa de hojas de cálculo, y comprueba tamaños y CRC. */
export function unzip(file: Buffer): Map<string, string> {
  const end = file.length - 22;
  assert.equal(file.readUInt32LE(end), 0x06054b50);
  const files = new Map<string, string>();
  let at = file.readUInt32LE(end + 16);
  for (let i = 0; i < file.readUInt16LE(end + 10); i++) {
    assert.equal(file.readUInt32LE(at), 0x02014b50);
    const size = file.readUInt32LE(at + 24);
    const nameLength = file.readUInt16LE(at + 28);
    const local = file.readUInt32LE(at + 42);
    const name = file.subarray(at + 46, at + 46 + nameLength).toString();
    assert.equal(file.readUInt32LE(local), 0x04034b50);
    const start = local + 30 + file.readUInt16LE(local + 26) + file.readUInt16LE(local + 28);
    const data = file.subarray(start, start + size);
    assert.equal(crc32(data), file.readUInt32LE(at + 16), name);
    files.set(name, data.toString());
    at += 46 + nameLength + file.readUInt16LE(at + 30) + file.readUInt16LE(at + 32);
  }
  assert.equal(at, end);
  return files;
}
