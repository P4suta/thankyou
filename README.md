# `thankyou`

A Cloudflare Worker, hosted by nobody, that gives each thing you make one link where anyone can thank you without an account.

## Installation

```sh
mise install
mise x -- just install
mise x -- just e2e-install
```

## Usage

```sh
mise x -- just preview
# Nobody hosts the service, so this preview on your machine is the way to see it.
# Open http://localhost:5199 and sign in as maker-one on the stand-in for GitHub that runs on your machine.
# A preview whose schema changed since its data was made starts over with an empty database.
# Every start fills maker-one, maker-two, and operator with sample projects and thousands of notes; `--no-seed` leaves them out.
# Sign in as operator to suspend a project or an account; the two makers get no administration pages.
# Open a project's link in a private window and leave a note of your own.
# `just check` runs the fast gate, and `just release-gate` adds the mutation campaign and a Lighthouse audit.
# `just --list` shows the other recipes.
# docs/adr/ records the decisions behind the service, and docs/deploying.md lists the steps of a deploy.
```

## License

Licensed under the [Apache License, Version 2.0](LICENSE-APACHE) or the [Massachusetts Institute of Technology (MIT) license](LICENSE-MIT), at your option.

Contributions use both licenses unless you state other terms.
