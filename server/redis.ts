export type Command = (string | number)[];

/** Runs commands as one atomic transaction and returns their results in order. */
export type Redis = (...commands: Command[]) => Promise<unknown[]>;

/** Upstash over HTTP, using the variables its Vercel integration sets. */
export const upstash: Redis = async (...commands) => {
  const { KV_REST_API_URL: url, KV_REST_API_TOKEN: token } = process.env;
  if (!url || !token) throw new Error("No database: add Upstash Redis to the Vercel project");
  const response = await fetch(`${url}/multi-exec`, {
    method: "POST",
    headers: { Authorization: `Bearer ${token}` },
    body: JSON.stringify(commands),
  });
  const replies = (await response.json()) as
    | { result?: unknown; error?: string }[]
    | { error: string };
  if (!Array.isArray(replies)) throw new Error(replies.error);
  return replies.map(({ result, error }) => {
    if (error) throw new Error(error);
    return result;
  });
};
