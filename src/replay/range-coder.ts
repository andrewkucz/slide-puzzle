/**
 * Adaptive binary range coder. Each yes/no choice costs a fraction of a bit that
 * shrinks the more predictable it is, given what came before in the same context.
 */

const ONE = 1 << 16;
const MARGIN = 64; // keeps every outcome possible
const TOP = 2 ** 24;
const WORD = 2 ** 32;

/** Learns how likely a 0 is: quickly at first, then more steadily. */
class Model {
  p = ONE / 2;
  private seen = 0;

  learn(bit: number): void {
    const target = bit ? MARGIN : ONE - MARGIN;
    this.p += Math.trunc((target - this.p) / (this.seen + 1.6));
    if (this.seen < 30) this.seen++;
  }
}

/**
 * Shared by both directions: the encoder writes `value` and returns it, the
 * decoder ignores `value` and returns what was written. That lets one function
 * describe the format for reading and writing.
 */
export abstract class BitCoder {
  private readonly models = new Map<string, Model>();
  protected range = WORD - 1;

  /** One bit, predicted from earlier bits with the same `context`. */
  bit(context: string, value: number): number {
    let model = this.models.get(context);
    if (!model) this.models.set(context, (model = new Model()));
    const out = this.split((this.range >>> 16) * model.p, value);
    model.learn(out);
    return out;
  }

  /** The low `count` bits of `value`, with no prediction. */
  raw(value: number, count: number): number {
    let out = 0;
    for (let i = count - 1; i >= 0; i--) {
      out = out * 2 + this.split(this.range >>> 1, (value >>> i) & 1);
    }
    return out;
  }

  /** 0 takes the first `bound` of the range, 1 the rest. */
  protected abstract split(bound: number, value: number): number;
}

export class Encoder extends BitCoder {
  private low = 0;
  private cache = 0;
  private pending = 1;
  private readonly out: number[] = [];

  protected split(bound: number, value: number): number {
    if (value) {
      this.low += bound;
      this.range -= bound;
    } else {
      this.range = bound;
    }
    while (this.range < TOP) {
      this.range *= 256;
      this.shift();
    }
    return value;
  }

  finish(): number[] {
    // Any value in the final range decodes the same, so take the roundest one
    // and drop its trailing zeros; the decoder reads zeros past the end.
    const last = this.low + this.range - 1;
    for (let unit = WORD; unit >= 1; unit /= 2) {
      const value = Math.ceil(this.low / unit) * unit;
      if (value <= last) {
        this.low = value;
        break;
      }
    }
    for (let i = 0; i < 5; i++) this.shift();
    const bytes = this.out.slice(1); // the first is always 0
    while (bytes.at(-1) === 0) bytes.pop();
    return bytes;
  }

  /** Emits the top byte of `low`, holding back bytes a carry could still change. */
  private shift(): void {
    if (this.low < 0xff000000 || this.low >= WORD) {
      const carry = this.low >= WORD ? 1 : 0;
      this.out.push((this.cache + carry) & 0xff);
      while (--this.pending) this.out.push((0xff + carry) & 0xff);
      this.cache = (this.low >>> 24) & 0xff;
    }
    this.pending++;
    this.low = (this.low & 0xffffff) * 256;
  }
}

export class Decoder extends BitCoder {
  private readonly bytes: Uint8Array;
  private next = 0;
  private code = 0;

  constructor(bytes: Uint8Array) {
    super();
    this.bytes = bytes;
    for (let i = 0; i < 4; i++) this.pull();
  }

  protected split(bound: number): number {
    const value = this.code < bound ? 0 : 1;
    if (value) {
      this.code -= bound;
      this.range -= bound;
    } else {
      this.range = bound;
    }
    while (this.range < TOP) {
      this.range *= 256;
      this.pull();
    }
    return value;
  }

  private pull(): void {
    this.code = ((this.code * 256) % WORD) + (this.bytes[this.next++] ?? 0);
  }
}
