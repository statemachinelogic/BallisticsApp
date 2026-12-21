# Hosting the trajectory calculator on a VPS

This repository does not deploy the calculator. The same static files used on localhost can sit behind the proxy that already serves a site, on a name such as `ballistics.example.com`. Terminate TLS at the proxy. Set HSTS there if the static host does not send the `_headers` file.

There are no accounts. Calculation stays in the visitor's browser. A weather fetch, including Fill local weather, goes from that browser to Open-Meteo. This host does not receive rifle inputs, results, profiles, or coordinates.

## What to serve

The production artifact is this static tree:

- `index.html`
- `css/`
- `js/`
- `engine/`
- `icons/`
- `sw.js`
- `manifest.webmanifest`

Include `_headers` only on a host that automatically reads that file, such as Cloudflare Pages or Netlify. On Nginx, Caddy, or a generic static server, omit `_headers` from the public web root and configure the same headers in the proxy or server block instead.

Serve those files over HTTPS. `docs/`, `tests/`, `scripts/`, `package.json`, and the rest of the repository are not required for the public site.

`npm start` is the localhost helper. It binds `127.0.0.1` only. Do not expose that process as the public server.

Point the document root at a copy of the static tree. `/` must return `index.html`. JavaScript modules need a JavaScript MIME type. `manifest.webmanifest` needs `application/manifest+json`. `sw.js` must be served from the site root so the worker scope covers the app.

The service worker registers on HTTPS, and on `http://127.0.0.1` during local use. It does not register from a `file:` URL.

## Headers

`_headers` is the header set a host such as Cloudflare Pages can send as written. nginx, Caddy, and a generic reverse proxy do not read that file. Copy the same values onto every response, including error responses.

The Content Security Policy must allow the app, the service worker, and the Open-Meteo origins:

```
default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com; worker-src 'self'; manifest-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'
```

Also send:

- `X-Frame-Options: DENY`
- `X-Content-Type-Options: nosniff`
- `Referrer-Policy: no-referrer`
- `Permissions-Policy: camera=(), microphone=(), payment=(), usb=(), interest-cohort=(), geolocation=(self)`
- `Cross-Origin-Opener-Policy: same-origin`
- `Cross-Origin-Resource-Policy: same-origin`
- `Cache-Control: no-store`

`geolocation=(self)` is required for Use my location. Do not add GitHub or the State Machine Logic homepage to `connect-src`. Those controls are ordinary links.

The localhost helper does not send HSTS, because that header breaks `http://127.0.0.1`. `_headers` includes `Strict-Transport-Security: max-age=31536000; includeSubDomains` for a public HTTPS host. If the proxy already sets HSTS, send it once, not twice with conflicting values.

The page also carries a CSP meta tag. Keep the response header at least as strict as that tag.

## Proxy

The proxy should:

- terminate TLS for `ballistics.example.com`
- preserve the public `Host`
- send `X-Forwarded-Proto: https` if anything behind it inspects that header
- serve the static files, or reverse-proxy to a static file server that is not reachable from the internet

A static file server is enough. The calculator has no application process, no upload API, and no server-side session.

Example Caddy site, with the files copied to `/var/www/ballistics`:

```
ballistics.example.com {
  root * /var/www/ballistics
  encode gzip
  header {
    Content-Security-Policy "default-src 'self'; script-src 'self'; style-src 'self'; img-src 'self' data: blob:; connect-src 'self' https://api.open-meteo.com https://geocoding-api.open-meteo.com; worker-src 'self'; manifest-src 'self'; font-src 'self'; object-src 'none'; base-uri 'self'; form-action 'self'; frame-ancestors 'none'"
    X-Frame-Options DENY
    X-Content-Type-Options nosniff
    Referrer-Policy no-referrer
    Permissions-Policy "camera=(), microphone=(), payment=(), usb=(), interest-cohort=(), geolocation=(self)"
    Strict-Transport-Security "max-age=31536000; includeSubDomains"
    Cross-Origin-Opener-Policy same-origin
    Cross-Origin-Resource-Policy same-origin
    Cache-Control no-store
  }
  file_server
}
```

Replace the root path with the directory that actually holds the static tree. DNS for the subdomain is outside this repository.

## After a deploy

Open `https://ballistics.example.com` and confirm:

- the calculator loads
- Help opens in the same tab
- Source on GitHub opens `https://github.com/statemachinelogic/BallisticsApp`
- a weather fetch can reach Open-Meteo
- the response headers match `_headers`
