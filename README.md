A live version of the app is hosted at [https://ballistics.statemachinelogicllc.com](https://ballistics.statemachinelogicllc.com).

# Trajectory calculator

Local-first 3DOF trajectory calculator. It estimates where a bullet is expected to be at chosen distances. It is not a firing solution.

Source: [https://github.com/statemachinelogic/BallisticsApp](https://github.com/statemachinelogic/BallisticsApp)

The calculator can run locally or on your own server or domain. [Hosting notes](docs/hosting-on-a-vps.md) describe serving the same static files. This repository does not deploy anything.

Rifle inputs, profiles, weather, and coordinates stay in memory for the current tab only. Download a session JSON file if you want to keep a setup for a later visit.

## Run on localhost

```bash
npm start
```

Then open [http://127.0.0.1:8080](http://127.0.0.1:8080). The server binds to the local machine only.

Calculation works with no network after the files are present. After the first visit, the service worker can keep the static app available offline. Weather fetch needs the network at the moment of the fetch. Manual weather and ICAO standard work offline.

Open Help from the top of the calculator for explanations of every input, the outputs, import and export, and privacy. Help is an in-document view, so a calculated result stays in the current tab.

## Tests

```bash
npm test
```

The suite includes the Round 2 S1–S12 golden scenarios. CI runs the same `npm test` command.

## Run on your own server or domain

The production artifact is this static tree: `index.html`, `css/`, `js/`, `engine/`, `icons/`, `sw.js`, and `manifest.webmanifest`. Include `_headers` only on a host that automatically reads that file, such as Cloudflare Pages or Netlify. On Nginx, Caddy, or a generic static server, omit `_headers` from the public web root and configure the same headers in the proxy or server block instead. Your own server or domain only needs to serve those files over HTTPS, with a Content Security Policy that allows the app, the service worker, and the Open-Meteo origins.

## License

MIT. See [LICENSE](LICENSE).

## Documentation

- `docs/hosting-on-a-vps.md` — notes for serving the app on your own server or domain
- `docs/build-decisions.md` — open choices recorded for this build
- `docs/engine.md` — engine contract
- `docs/reference-cases.md` — named reference cases and tolerances
