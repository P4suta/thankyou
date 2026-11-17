---
date: 2026-11-18
status: accepted
---
# Stand in for GitHub and Turnstile by a deploy mode

## Context

Sign-in calls GitHub, and the bot check loads a script from Cloudflare and calls its verification endpoint.
Turnstile's [dummy keys](https://developers.cloudflare.com/turnstile/troubleshooting/testing/) still need both over the network.
A check that needs an account or the network can't gate every change.

## Decision

The `e2e` mode points GitHub's hosts, the verification endpoint, the widget's script origin, and the screening endpoint at a local stand-in server.
The content security policy takes the widget's origin from configuration.
A live mode refuses any configured host that's a loopback address or isn't `https`.
`just preview` runs the same mode for a person, on ports the tests never use.

## Alternatives

Dummy keys exercise Cloudflare's real endpoints but need the network and report a fixed hostname.
Replacing ports in process covers worker tests but never drives the redirects in a browser.

## Consequences

Browser tests never reach GitHub or Cloudflare.
The real integrations first run when someone registers the real apps before launch.

## Confirmation

The plan approval on 2026-11-18 accepted this choice.
A configuration test shows a live mode refusing a loopback host.
Reconsider if the stand-in drifts from either real contract.
