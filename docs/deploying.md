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

The first command reads the public pages and names each wrong status, each missing header, and anything that Cloudflare's proxy wrote into a page.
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
Nobody has measured the Worker's CPU time at Cloudflare.
A request over the limit gets Cloudflare's error 1102 in place of a page.
The burst limit counts in each Cloudflare location apart, so it's approximate by design.
The build weighs 1,648 KiB, or 351 KiB compressed.

## What the service collects

The service collects no logs, traces, or metrics of its own, and a test holds each switch for them off in every mode.
[Store nothing about a sender](adr/store-nothing-about-a-sender.md) records the decision.
Nobody learns of a fault in the live service until a person meets it.
The Worker's own log lines name a fault without a note's text, an address, or a token, and no place keeps them.

Cloudflare counts some things whatever the service decides, and no setting here turns them off.
Its dashboard shows a Worker's requests, errors, and CPU time, and a database's query volume, latency, and size.
D1 keeps the text of each query without the values bound to it.
Turnstile's page there shows the widget's checks by country, browser, user agent, and source address.

A host of your own adds one thing to turn off.
Cloudflare's documentation says that a zone on the Free plan has Web Analytics on from the start, except for visitors in the EU.
The proxy then writes a beacon script into each HTML page, and the script reports each page view and its timings to Cloudflare.
In the dashboard, open `Web Analytics`, choose `Manage site` for the host, and choose `Disable`.
The documentation doesn't say whether the beacon reaches a page that a Worker built, or a `workers.dev` address.
`just smoke` names a page that carries the beacon.
The check reads from one place, so a clean answer from inside the EU proves nothing.

## Open decisions

The terms and the privacy notice are drafts until whoever runs the service reviews them.

## Turning screening or translation off

`screening` and `translation` in `tools/live.ts` reach the Worker as variables, and the Worker sends no note to a model that its variable turns off.
The privacy notice follows the same variables, so it names a model's provider only while notes reach that model.
A key that an earlier deploy stored stays at Cloudflare, and `cf workers secrets delete` removes it.

## What a review found, and what stands

An independent reading of the code on November 19, 2026 left seven points open.
The user delegated their decisions on the same day, and each point now has one.

One point waits for a first deploy.
Cloudflare's documentation says that a Worker's own request carries the sender's address only when the Worker forwards the sender's headers, and this Worker forwards none.
Nobody has read the headers that the screening provider receives, so check them once after the first deploy.

One point was a fault in the privacy notice, and the notice now carries the fix.
D1 can restore a database to a moment of the past 30 days, so the notice says that Cloudflare's backups keep erased words that long.
The notice also names the language a maker chooses while the service translates.

The service accepts the other five as limits.
A GitHub login that its holder gave up can go to another account, and that account can then register the same link.
[The record of the maker's login](adr/address-a-project-under-its-makers-github-login.md) accepts that, since GitHub's own profile links behave the same.
The point reopens when a maker loses links to a rename.
One network can fill a project's sixty notes an hour by sending one a minute, and the maker can't stop that sender.
[Storing nothing about a sender](adr/store-nothing-about-a-sender.md) rules out a block of one sender, and the point reopens when abuse needs one.
Nothing caps the notes of one maker or of the whole service.
The caps in place hold an account that keeps its projects to 20 projects of 1,440 notes a day each.
Deleting a project and registering it again starts a new count, and nothing limits how often an account does so.
No figure bounds the screening calls that one account can cause.
Cloudflare emails the account when the Free plan's daily rows run out, and the database refuses queries until midnight UTC.
Add a cap for each maker once a screening call has a known price or a first flood arrives.
A maker can delete a suspended project and register its link again.
The block of the account answers that maker, and the block outlives a deleted account.
A translation goes to its maker without a screening of its own, and the service ships with translation off.
Screen translations before the switch goes on for more than a trial.
