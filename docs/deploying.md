# Deploying the service

The service runs as one Worker with one D1 database at Cloudflare.
`just deploy` applies the migrations and uploads the Worker.
Everything before that command is a person's to do, and this page gives it in order.
Nobody has deployed the service yet, so no step here has run at Cloudflare.
The commands come from the pinned `cf 1.0.0-beta.21` and from Cloudflare's documentation as of November 19, 2026.

## Before the first deploy

### Decide the origin

The origin is `https://` and one host.
A host of your own makes the deploy publish the Worker to that host and turn its `workers.dev` address off.
A `workers.dev` host keeps that address as the one origin.

### Sign in and create the database

Sign in to Cloudflare, create the database, and copy the `uuid` that the second command prints.

```sh
mise x -- pnpm exec cf auth login
mise x -- pnpm exec cf d1 create --name thankyou
```

### Register the sign-in at GitHub

Register an `OAuth App` under your GitHub settings.
Its homepage is the origin, and its callback is the origin followed by `/sign-in/callback`.
Copy the client id, and generate one client secret.

### Create the bot check

Create a Turnstile widget in the Cloudflare dashboard for the origin's host.
Copy the site key and the secret key.

### Name who runs the service

The administration pages open for the GitHub account ids in the facts.
This command prints the id of the account that `gh` signed in.

```sh
gh api user --jq .id
```

### Record the facts

Write the facts into `tools/live.ts`, and commit the file.
The file takes the origin, the client id, the site key, a contact, the account ids, and the database id.
It takes no secret.

### Write the secrets to a file

Keep the file outside the repository, with one `NAME=value` on each line.
Every deploy needs `GITHUB_CLIENT_SECRET` and `TURNSTILE_SECRET_KEY`.
The deploy needs `TYPESAFE_API_KEY` while `screening` says `on`, and `ANTHROPIC_API_KEY` while `translation` says `on`.
The first deploy refuses to go out while a needed secret has no value.

## Each deploy

### Rehearse

The rehearsal builds for production and uploads nothing.

```sh
mise x -- just deploy-rehearsal
```

### Deploy

The recipe runs the release gate, applies the migrations that the database lacks, and uploads the Worker.
It refuses a tree with changes that no commit holds.
The first deploy takes the file of secrets, and a later one keeps the stored secrets without it.
Delete the file once the deploy has gone out.

```sh
mise x -- just deploy --secrets-file ~/thankyou.secrets.env
```

### Check the result

The first command reads the public pages and names each wrong status or missing header.
Then walk the loop once by hand: sign in, register a project, send a note from a private window, open the note, and erase it.

```sh
mise x -- just smoke https://your-origin.example
```

## Changing a secret

Deploy again with a file that holds the changed secret.
`cf workers secrets update` also sets one, and its `--text` flag leaves the value in the shell's history.

## Going back

List the versions, and send every request to an earlier one.

```sh
mise x -- pnpm exec cf workers versions list --worker-id thankyou
mise x -- pnpm exec cf workers deployments create --worker thankyou --strategy percentage --versions '[{"version_id":"<id>","percentage":100}]'
```

A migration stays applied when the Worker goes back.
Keep every migration additive, so the earlier version still runs on the newer schema.
This page names no way to restore the database, because nobody has tried one.

## Limits read from the documentation

The Free plan gives a request 10 ms of CPU time and 50 subrequests.
It gives D1 5 million rows read and 100,000 rows written a day.
Nobody has measured the Worker's CPU time at Cloudflare, so watch the first day for requests that exceed it.
The burst limit counts in each Cloudflare location apart, so it's approximate by design.
The build weighs 1,640 KiB, or 349 KiB compressed.

## Open decisions

Observability is off in `cloudflare.config.ts`, so nobody learns of a fault in the live service.
The Worker's own log lines name a fault without a note's text, an address, or a token.
Turning logs on without invocation logs would show those lines and no request.
The privacy notice says that TypeSafe screens notes, even while `screening` says `off`.
Either keep screening on, or change the notice before a deploy without it.
The terms and the privacy notice are drafts until whoever runs the service reviews them.
