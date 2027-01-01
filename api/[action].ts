import { handle } from "../server/api.ts";
import { upstash } from "../server/redis.ts";

export default {
  fetch: (request: Request): Promise<Response> => handle(request, upstash),
};
