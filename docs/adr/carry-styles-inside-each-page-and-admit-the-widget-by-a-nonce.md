---
date: 2026-11-18
status: proposed
---
# Carry styles inside each page and admit the widget by a nonce

## Context

A sender opens one page once, and Lighthouse measured the separate style sheet as a render-blocking request.
The policy of the [record against client scripts](render-pages-in-the-worker-without-client-scripts.md) named the widget's host on every page.
Lighthouse rates a host list as easy to bypass.

## Decision

Put the style sheet, without comments and line breaks, inside each page.
Name its SHA-256 digest as the policy's one style source.
Send no script source on a page without the widget.
On the send page, admit the widget's script by a nonce of that response with `strict-dynamic`, as [Cloudflare recommends](https://developers.cloudflare.com/turnstile/reference/content-security-policy/).

## Alternatives

A separate sheet caches across pages, which helps a maker and no sender.
The host list is simpler and stays the fallback.

## Consequences

Each page grows by the sheet and shows after one request.
The real widget remains untested under the nonce.
An opener policy stays out, because sign-in failed with it in WebKit under test.

## Confirmation

Route tests compare the policy's digest with the page's styles and its nonce with the script's.
`just lighthouse` fails on a render-blocking request.
Reconsider when the real widget refuses the nonce.
