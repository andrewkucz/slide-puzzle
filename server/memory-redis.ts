import type { Redis } from "./redis.ts";

/** Just enough of Redis for local development and tests. Nothing outlives the process. */
export function memoryRedis(): Redis {
  const values = new Map<string, string>();
  const expiry = new Map<string, number>();
  const sets = new Map<string, Map<string, number>>();
  const hashes = new Map<string, Map<string, string>>();

  const get = (key: string) => {
    if ((expiry.get(key) ?? Infinity) <= Date.now()) {
      values.delete(key);
      expiry.delete(key);
    }
    return values.get(key) ?? null;
  };
  const expire = (key: string, seconds: string) =>
    expiry.set(key, Date.now() + Number(seconds) * 1000);
  const inside = <T>(all: Map<string, Map<string, T>>, key: string) => {
    if (!all.has(key)) all.set(key, new Map());
    return all.get(key)!;
  };
  const ordered = (key: string) =>
    [...inside(sets, key)]
      .sort(([a, x], [b, y]) => x - y || (a < b ? -1 : 1))
      .map(([member]) => member);

  const run = (name: string, key: string, args: string[]): unknown => {
    switch (name) {
      case "SET": {
        const [value, ...options] = args;
        if (options.includes("NX") && get(key) !== null) return null;
        values.set(key, value);
        expire(key, options[options.indexOf("EX") + 1]);
        return "OK";
      }
      case "GETDEL": {
        const value = get(key);
        values.delete(key);
        return value;
      }
      case "INCR":
        values.set(key, String(Number(get(key) ?? 0) + 1));
        return Number(values.get(key));
      case "EXPIRE":
        expire(key, args[0]);
        return 1;
      case "ZADD": {
        const [score, member] = args.slice(-2); // always LT CH
        const set = inside(sets, key);
        if (Number(score) >= (set.get(member) ?? Infinity)) return 0;
        set.set(member, Number(score));
        return 1;
      }
      case "ZSCORE": {
        const score = inside(sets, key).get(args[0]);
        return score === undefined ? null : String(score);
      }
      case "ZCOUNT": // always from -inf to an exclusive bound
        return [...inside(sets, key).values()].filter((s) => s < Number(args[1].slice(1))).length;
      case "ZRANGE":
        return ordered(key).slice(Number(args[0]), args[1] === "-1" ? undefined : +args[1] + 1);
      case "ZREM":
        return args.filter((member) => inside(sets, key).delete(member)).length;
      case "HSET":
        inside(hashes, key).set(args[0], args[1]);
        return 1;
      case "HMGET":
        return args.map((field) => inside(hashes, key).get(field) ?? null);
      case "HDEL":
        return args.filter((field) => inside(hashes, key).delete(field)).length;
      default:
        throw new Error(`Not supported in memory: ${name}`);
    }
  };
  return async (...commands) =>
    commands.map((command) => {
      const [name, key, ...args] = command.map(String);
      return run(name, key, args);
    });
}
