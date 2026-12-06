# NEMFIL MUSIC — Flutter Web port

This directory contains the browser build of NEMFIL MUSIC, based on the upstream Sono Flutter application.

- Upstream source: https://github.com/appsono/sono-new
- Upstream license: GNU GPL-3.0 (see `source/LICENSE`)
- The upstream source is mirrored in `source/` by the build workflow.
- Web build target: GitHub Pages at `/nemfilia-/nemfil-music/`

This is a porting project, not a claim that every native Sono feature works in a browser. Features that require direct filesystem access, native audio processing, or platform services need browser-specific implementations. The current upstream project is a local music player; it does not provide an online streaming catalog.

The existing NEMFIL MUSIC site at the repository root is kept separate and is not modified by this project.
