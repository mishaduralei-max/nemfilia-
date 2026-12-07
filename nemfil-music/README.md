# NEMFIL MUSIC

NEMFIL MUSIC is a web music player based on Sonara 2.0.2 by Artyom151 and contributors.

## Run locally

Requirements: Node.js 22 and pnpm 11.

~~~bash
corepack enable
corepack prepare pnpm@11.20.0 --activate
pnpm install
pnpm build
pnpm start
~~~

The web server serves the built app and its /api endpoints from the same origin.

## Deployment

The repository includes a Render Blueprint at its root. Deploy it as a web service; GitHub Pages alone cannot run the Node API server required for music search and streaming.

## Attribution and license

This derivative is based on Sonara 2.0.2. The upstream project is licensed under Apache License 2.0. Original LICENSE and NOTICE files are retained.
See NEMFIL-CHANGES.md for the modifications made for NEMFIL MUSIC.
