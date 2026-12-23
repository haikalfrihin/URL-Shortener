# URL Shortener with Click Analytics

A full-stack link shortener that records click counts, timestamps and HTTP referrers. It uses Node.js and SQLite with no external packages.

## Run

Requires Node.js 22.13 or newer.

    npm start      # http://localhost:3000
    npm test

## API

| Method | Path | Purpose |
|---|---|---|
| POST | /api/links | Create a link: `{"url": "...", "code": "optional"}` |
| GET | /api/links | List the latest 100 links with click counts |
| GET | /api/links/:code/stats | Total, daily, referrer and recent clicks |
| DELETE | /api/links/:code | Delete a link and its clicks |
| GET | /:code | Redirect (302) and record the click |

## Design notes

- `links.code` is UNIQUE, so redirect lookups use an index.
- Indexes on `clicks(link_id, clicked_at)` and `clicks(link_id, referrer)` support the analytics queries.
- The redirect is sent before the click is written.
- Dates are stored in UTC.

## Limitations

- No login or rate limiting. It listens on localhost only by default; add both before setting `HOST=0.0.0.0` on a public server.
- SQLite suits a single server. It has not been load tested.
- Browsers often send only the site's origin as the referrer, or none (shown as Direct).
- GitHub Pages cannot run it because it needs a Node.js server.
