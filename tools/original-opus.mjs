// Build-time helper for the original asset checksum. Recover the input bytes of
// the café's single-frame Opus files after lossless RFC 6716 frame grouping.
// A page stays exactly one original page, with unchanged granule, tags, serial
// and packet payloads. Unknown framing, padding and invalid CRCs are rejected.
const crcTable = Uint32Array.from({ length: 256 }, (_, byte) => {
  let crc = byte << 24;
  for (let bit = 0; bit < 8; bit++) crc = (crc << 1) ^ (crc < 0 ? 0x04c11db7 : 0);
  return crc >>> 0;
});

function check(condition) {
  if (!condition) throw new Error("Unrecognized or damaged café Opus data");
}

function pageCrc(page) {
  let crc = 0;
  for (let i = 0; i < page.length; i++) {
    const byte = i >= 22 && i < 26 ? 0 : page[i];
    crc = (crc << 8) ^ crcTable[(crc >>> 24) ^ byte];
  }
  return crc >>> 0;
}

function unpack(packet, frames) {
  const toc = packet[0] & 252;
  const code = packet[0] & 3;
  check(toc === 252 || toc === 220 || toc === 124);
  const count = code === 0 ? 1 : code === 3 ? packet[1] & 63 : 2;
  const vbr = code === 2 || (code === 3 && (packet[1] & 128) !== 0);
  check(code !== 3 || (count >= 3 && count <= 6 && !(packet[1] & 64)));
  let offset = (code === 3 ? 2 : 1) + (vbr ? count - 1 : 0);
  const fixedSize = (packet.length - offset) / count;
  for (let i = 0; i < count; i++) {
    const size = !vbr ? fixedSize : i + 1 === count ? packet.length - offset :
      packet[(code === 3 ? 2 : 1) + i];
    check(Number.isInteger(size) && size > 0 && size < 252 && offset + size <= packet.length);
    frames.push(Buffer.concat([Buffer.from([toc]), packet.subarray(offset, offset + size)]));
    offset += size;
  }
  check(offset === packet.length);
}

export function originalOpusBytes(data) {
  const output = [];
  let cursor = 0;
  while (cursor < data.length) {
    const start = cursor;
    const head = Buffer.from(data.subarray(start, start + 27));
    check(head.length === 27 && head.toString("latin1", 0, 5) === "OggS\x00");
    check(!(head[5] & 1) && head.readUInt32LE(18) === output.length);
    const table = data.subarray(start + 27, start + 27 + head[26]);
    check(table.length === head[26] && table.at(-1) < 255);
    cursor += 27 + table.length;
    const frames = [];
    let size = 0;
    for (const lace of table) {
      size += lace;
      if (lace === 255) continue;
      check(cursor + size <= data.length);
      const packet = data.subarray(cursor, cursor + size);
      if (output.length >= 2) unpack(packet, frames);
      else check(packet.toString("ascii", 0, 8) === (output.length ? "OpusTags" : "OpusHead"));
      cursor += size;
      size = 0;
    }
    const page = data.subarray(start, cursor);
    check(pageCrc(page) === head.readUInt32LE(22));
    if (output.length < 2) {
      output.push(page);
      continue;
    }
    check(frames.length > 0 && frames.length <= 50);
    head[26] = frames.length;
    const restored = Buffer.concat([head, Buffer.from(frames.map(frame => frame.length)), ...frames]);
    restored.writeUInt32LE(pageCrc(restored), 22);
    output.push(restored);
  }
  check(output.length > 2 && (output.at(-1)[5] & 4));
  return Buffer.concat(output);
}
