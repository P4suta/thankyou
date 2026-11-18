# `thankyou`

Give each thing you make one link where anyone can thank you for it without an account.

## Installation

```sh
mise install
mise x -- just install
mise x -- just e2e-install
```

## Usage

```sh
mise x -- just preview --seed
# Open http://localhost:5199 and sign in as maker-one on the stand-in for GitHub that runs on your machine.
# A preview whose schema changed since its data was made starts over with an empty database.
# The sample data shows projects with many notes; `just seed` adds it to a preview that already runs.
# Sign in as operator to stop a project or block an account; the sample makers get no operator pages.
# Open a project's link in a private window and leave a note of your own.
# `just check` runs every check, and `just --list` shows the other recipes.
# docs/adr/ records the decisions behind the service.
```

## License

Licensed under the [Apache License, Version 2.0](LICENSE-APACHE) or the [Massachusetts Institute of Technology (MIT) license](LICENSE-MIT), at your option.

Contributions use both licenses unless you state other terms.
