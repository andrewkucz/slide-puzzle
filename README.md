# puzzslide

A sliding number puzzle for the browser, built for phones first.

**Play it at [puzzslide.akucz.com](https://puzzslide.akucz.com)**

![puzzslide](public/og.png)

- 4 × 4, 5 × 5 and 6 × 6 boards, always solvable
- Tap or drag a tile, tap a side of the screen, or use the arrow keys or WASD
- Best times, fewest moves and the game in progress are saved in your browser

It's a static site in plain TypeScript with no runtime dependencies. It has no ads or cookies. A self-hosted [Umami](https://umami.is) counts page visits, games started and games won (with the size, time and moves). Saved games and best scores stay in your browser.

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
