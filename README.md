# Release Calendar

A static site (GitHub Pages) fed by the Notion "Upcoming Releases" database.

## Go live (about 15 minutes)
1. Put these files in a GitHub repository, on `main`.
2. Notion: create an internal integration (read content only) at notion.so/my-integrations.
   Then open Upcoming Releases > ••• > Connections and add it.
3. GitHub > Settings > Secrets and variables > Actions: add secret `NOTION_TOKEN`.
4. Optional, for posters and trailers: add secret `TMDB_API_KEY` (themoviedb.org > Settings > API).
5. Settings > Pages > Source: **GitHub Actions**.
6. Actions > "Sync from Notion and publish" > Run workflow.

After that it refreshes every Monday. Run the workflow by hand for urgent date changes.

## Optional Notion properties
- `Featured` (checkbox): marks a "Big release". Without it, TMDB popularity picks three a week.
- `Trailer URL` (URL, a YouTube link): overrides the automatic match.

## Email alerts (off until you set it up)
1. Create a Buttondown account. Put the username in `config.js`.
2. Add secret `BUTTONDOWN_API_KEY`, and a repository *variable* `ALERT_MODE`:
   - `weekly`: Monday "new this week" email. Free up to 100 subscribers.
   - `titles`: release-day email per watchlisted title. Needs Buttondown's Tags add-on
     ($9/month when checked in Dec 2026). Also set `perTitleAlerts: true` in `config.js`.
3. Test with your own address first. Dry run: `ALERT_MODE=titles BUTTONDOWN_API_KEY=... python scripts/alerts.py`

## Before you publish
- **TMDB is free for non-commercial use only.** If this site promotes a business, ask TMDB about a
  commercial licence, or leave the key out and add trailer links in Notion. TMDB also asks for its
  logo alongside the credit line in the footer.
- Everything in the database (titles, dates, platforms) becomes public.

## Local preview
`python -m http.server` then open http://localhost:8000. Tests: `cd scripts && python -m unittest`.
