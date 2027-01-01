# puzzslide

A sliding number puzzle for the browser, built for phones first.

**Play it at [puzzslide.akucz.com](https://puzzslide.akucz.com)**

![puzzslide](public/og.png)

- 4 × 4, 5 × 5 and 6 × 6 boards, always solvable
- Tap or drag a tile, tap a side of the screen, or use the arrow keys or WASD
- Best times, fewest moves and the game in progress are saved in your browser
- A worldwide top ten for each size, with three-character names and flags

It's plain TypeScript with no runtime dependencies. It has no ads or cookies. A self-hosted [Umami](https://umami.is) counts page visits, games started and games won (with the size, time and moves). Saved games and personal bests stay in your browser.

## Leaderboard

The API is one Vercel function (`api/`, `server/`) backed by Upstash Redis. The browser never sends a score. The server picks each board, times the game on its own clock and replays the recorded moves to work out the result, so a made-up or edited time doesn't count. Games that look automated are turned away, though a bot that plays at a human pace can still get through.

Finished games are sent to the server to be checked. Any checked time can be submitted with a three-character name, as often as you like. If it's below the top ten, you still see its rank. Submitted games are stored with their name, country (from the IP address), time, moves and replay. Below the top 100, only the time is kept. IP addresses are only kept for rate limits, for 20 minutes at most.

To deploy your own, add Upstash Redis to the Vercel project from the Marketplace. It sets `KV_REST_API_URL` and `KV_REST_API_TOKEN`. Without them the game still works, but nothing is ranked. `pnpm dev` uses a temporary leaderboard in memory.

## Development

```sh
pnpm install
pnpm dev     # start the dev server
pnpm test    # run the unit tests
pnpm check   # format, lint and type-check
pnpm build   # build to dist/
```

## License

[MIT](LICENSE)
