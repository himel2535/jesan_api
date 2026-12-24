import { once } from 'node:events';
import { constants, crc32, createDeflateRaw } from 'node:zlib';
import type { Sink } from './sink';

const LOCAL = 0x04034b50;
const DESCRIPTOR = 0x08074b50;
const CENTRAL = 0x02014b50;
const END = 0x06054b50;
const VERSION = 20;
/** Bit 3: the sizes follow the data. Bit 11: names are UTF-8. Both headers must say the same. */
const FLAGS = 0x0808;
const DEFLATED = 8;
const MAX_BYTES = 0xffffffff;

interface Entry {
  name: Buffer;
  crc: number;
  packed: number;
  size: number;
  offset: number;
}

/** The time as ZIP keeps it: two 16-bit numbers, from 1980 on, to two seconds. */
function dosTime(now: Date): [time: number, date: number] {
  return [
    (now.getHours() << 11) | (now.getMinutes() << 5) | (now.getSeconds() >> 1),
    ((now.getFullYear() - 1980) << 9) | ((now.getMonth() + 1) << 5) | now.getDate(),
  ];
}

/**
 * A ZIP sent out while it is made, one file after another, holding none of them in memory. An
 * .xlsx is a ZIP as well. Compression runs off the main thread, in Node's own zlib.
 */
export class ZipStream {
  private readonly entries: Entry[] = [];
  private readonly time = dosTime(new Date());
  private offset = 0;

  constructor(
    private readonly out: Sink,
    private readonly level: number = constants.Z_DEFAULT_COMPRESSION,
  ) {}

  async file(name: string, produce: (sink: Sink) => Promise<void>): Promise<void> {
    const entry: Entry = {
      name: Buffer.from(name),
      crc: 0,
      packed: 0,
      size: 0,
      offset: this.offset,
    };
    const head = Buffer.alloc(30);
    head.writeUInt32LE(LOCAL, 0);
    head.writeUInt16LE(VERSION, 4);
    head.writeUInt16LE(FLAGS, 6);
    head.writeUInt16LE(DEFLATED, 8);
    head.writeUInt16LE(this.time[0], 10);
    head.writeUInt16LE(this.time[1], 12);
    head.writeUInt16LE(entry.name.length, 26);
    await this.write(Buffer.concat([head, entry.name]));

    const deflate = createDeflateRaw({ level: this.level });
    const sending = (async () => {
      for await (const chunk of deflate as AsyncIterable<Buffer>) {
        entry.packed += chunk.length;
        await this.write(chunk);
      }
    })();
    // Reported by the awaits below; without this it could count as unhandled in between.
    sending.catch(() => undefined);
    try {
      await produce(async (chunk) => {
        entry.crc = crc32(chunk, entry.crc);
        entry.size += chunk.length;
        if (deflate.destroyed) await sending;
        else if (!deflate.write(chunk)) await Promise.race([once(deflate, 'drain'), sending]);
      });
      deflate.end();
      await sending;
    } finally {
      deflate.destroy();
    }

    const tail = Buffer.alloc(16);
    tail.writeUInt32LE(DESCRIPTOR, 0);
    tail.writeUInt32LE(entry.crc, 4);
    tail.writeUInt32LE(this.fits(entry.packed), 8);
    tail.writeUInt32LE(this.fits(entry.size), 12);
    await this.write(tail);
    this.entries.push(entry);
  }

  async end(): Promise<void> {
    const start = this.offset;
    for (const { name, crc, packed, size, offset } of this.entries) {
      const head = Buffer.alloc(46);
      head.writeUInt32LE(CENTRAL, 0);
      head.writeUInt16LE(VERSION, 4);
      head.writeUInt16LE(VERSION, 6);
      head.writeUInt16LE(FLAGS, 8);
      head.writeUInt16LE(DEFLATED, 10);
      head.writeUInt16LE(this.time[0], 12);
      head.writeUInt16LE(this.time[1], 14);
      head.writeUInt32LE(crc, 16);
      head.writeUInt32LE(packed, 20);
      head.writeUInt32LE(size, 24);
      head.writeUInt16LE(name.length, 28);
      head.writeUInt32LE(this.fits(offset), 42);
      await this.write(Buffer.concat([head, name]));
    }
    const tail = Buffer.alloc(22);
    tail.writeUInt32LE(END, 0);
    tail.writeUInt16LE(this.entries.length, 8);
    tail.writeUInt16LE(this.entries.length, 10);
    tail.writeUInt32LE(this.offset - start, 12);
    tail.writeUInt32LE(this.fits(start), 16);
    await this.write(tail);
  }

  private async write(chunk: Uint8Array): Promise<void> {
    this.offset += chunk.length;
    await this.out(chunk);
  }

  /** Past 4 GB a ZIP needs another format; better no file than one that cannot be opened. */
  private fits(bytes: number): number {
    if (bytes > MAX_BYTES) throw new Error('The backup is larger than a ZIP file can be');
    return bytes;
  }
}
