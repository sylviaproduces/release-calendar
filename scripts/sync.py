"""Pull releases from Notion, add trailers/posters from TMDB, write data/releases.json.

Env: NOTION_TOKEN (required), TMDB_API_KEY (optional; v3 key or v4 read token).
"""
import datetime, json, os, pathlib, re, sys, time, unicodedata, urllib.error, urllib.parse, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
DATA_SOURCE = os.environ.get("NOTION_DATA_SOURCE_ID", "3fa36916-fb47-80b2-8f3f-000b5ba1b800")
KEEP_PAST_DAYS = 35


def request(url, headers, body=None, tries=4):
    data = json.dumps(body).encode() if body is not None else None
    for attempt in range(tries):
        try:
            req = urllib.request.Request(url, data=data, headers=headers)
            with urllib.request.urlopen(req, timeout=30) as resp:
                return json.load(resp)
        except urllib.error.HTTPError as err:
            if err.code not in (429, 500, 502, 503, 504) or attempt == tries - 1:
                raise
            time.sleep(int(err.headers.get("Retry-After") or 2 ** attempt))


def notion_pages(token, since):
    headers = {"Authorization": f"Bearer {token}", "Notion-Version": "2025-09-03", "Content-Type": "application/json"}
    body = {"page_size": 100, "filter": {"property": "Date", "date": {"on_or_after": since}},
            "sorts": [{"property": "Date", "direction": "ascending"}]}
    while True:
        res = request(f"https://api.notion.com/v1/data_sources/{DATA_SOURCE}/query", headers, body)
        yield from res["results"]
        if not res.get("has_more"):
            return
        body["start_cursor"] = res["next_cursor"]


def to_release(page):
    """Convert one Notion page. Returns None if it has no title or date."""
    p = page["properties"]
    title = "".join(t["plain_text"] for t in p.get("Title", {}).get("title", [])).strip()
    date = p.get("Date", {}).get("date")
    if not title or not date:
        return None
    return {
        "id": page["id"].replace("-", "")[-12:],
        "title": title,
        "date": date["start"][:10],
        "end": (date.get("end") or "")[:10] or None,
        "type": (p.get("Type", {}).get("select") or {}).get("name", ""),
        "platforms": [o["name"] for o in p.get("Platform", {}).get("multi_select", [])],
        "genres": [o["name"] for o in p.get("Genre", {}).get("multi_select", [])],
        # Both optional: add these properties in Notion whenever you want to override.
        "featured": bool(p.get("Featured", {}).get("checkbox")),
        "trailer": p.get("Trailer URL", {}).get("url"),
        "poster": None,
        "overview": None,
    }


def dedupe(releases):
    seen, out = set(), []
    for r in releases:
        key = (r["title"].lower(), r["date"], tuple(sorted(r["platforms"])))
        if key not in seen:
            seen.add(key)
            out.append(r)
    return out


def clean_title(title):
    """'Stick S2 (finale)' -> ('Stick', 2)."""
    title = re.sub(r"\s*\([^)]*\)\s*$", "", title)
    m = re.search(r"\s+S(\d+)$", title)
    return (title[:m.start()], int(m.group(1))) if m else (title, None)


def norm(s):
    s = unicodedata.normalize("NFKD", s).encode("ascii", "ignore").decode().lower().replace("&", "and")
    return re.sub(r"[^a-z0-9]", "", s)


def year_of(hit):
    released = (hit.get("release_date") or hit.get("first_air_date") or "")[:4]
    return int(released) if released else None


def pick_match(results, name, year, season=None, documentary=False):
    """Exact titles only, and prefer no match to a wrong one."""
    exact = [x for x in results if norm(x.get("title") or x.get("name") or "") == norm(name)]
    if documentary:
        exact = [x for x in exact if 99 in x.get("genre_ids", [])]  # 99 = Documentary
    if not exact:
        return None
    if season:
        # Season 3 in 2027 should have started around 2025 (tells a reboot from the original).
        start = year - season + 1
        return min(exact, key=lambda x: (abs((year_of(x) or year) - start), -x.get("popularity", 0)))
    recent = [x for x in exact if year_of(x) is None or abs(year_of(x) - year) <= 1]
    if recent:
        return max(recent, key=lambda x: x.get("popularity", 0))
    # An older title is only believable as a catalog addition if it is well known.
    known = max(exact, key=lambda x: x.get("vote_count", 0))
    return known if known.get("vote_count", 0) >= 500 else None


def best_video(videos):
    yt = [v for v in videos if v.get("site") == "YouTube" and v.get("type") in ("Trailer", "Teaser")]
    if not yt:
        return None
    v = max(yt, key=lambda v: (v["type"] == "Trailer", bool(v.get("official")), v.get("published_at", "")))
    return "https://www.youtube.com/watch?v=" + v["key"]


def tmdb_lookup(release, key):
    headers, extra = {"Accept": "application/json"}, {}
    if key.startswith("eyJ"):
        headers["Authorization"] = f"Bearer {key}"
    else:
        extra["api_key"] = key

    def get(path, **params):
        return request(f"https://api.themoviedb.org/3{path}?" + urllib.parse.urlencode({**params, **extra}), headers)

    name, season = clean_title(release["title"])
    kinds = ["tv"] if release["type"] == "TV Series" else ["movie"] if release["type"] == "Movie" else ["movie", "tv"]
    year = int(release["date"][:4])
    documentary = release["type"] == "Documentary"
    for kind in kinds:
        hit = pick_match(get(f"/search/{kind}", query=name).get("results", []), name, year, season, documentary)
        if not hit:
            continue
        videos = []
        if kind == "tv" and season:
            try:
                videos = get(f"/tv/{hit['id']}/season/{season}/videos").get("results", [])
            except urllib.error.HTTPError as err:
                if err.code != 404:
                    raise
        video = best_video(videos) or best_video(get(f"/{kind}/{hit['id']}/videos").get("results", []))
        older = not season and (year_of(hit) or year) < year - 1
        # Old catalog titles are not auto-flagged as big releases.
        return {"trailer": video, "overview": hit.get("overview") or None, "popularity": 0 if older else hit.get("popularity", 0),
                "poster": f"https://image.tmdb.org/t/p/w342{hit['poster_path']}" if hit.get("poster_path") else None}
    return {}


def enrich(releases, key, cache, today):
    for r in releases:
        if re.search("catalog additions", r["title"], re.I):
            continue
        cache_key = f"{r['title']}|{r['type']}|{r['date'][:4]}"
        found = cache.get(cache_key)
        # Retry anything still missing a trailer: they are often published close to release.
        if key and (found is None or (not found.get("trailer") and r["date"] >= today)):
            try:
                found = cache[cache_key] = tmdb_lookup(r, key)
                time.sleep(0.05)
            except Exception as err:  # one bad lookup must not stop the whole sync
                print(f"TMDB lookup failed for {r['title']}: {type(err).__name__}", file=sys.stderr)
        if found:
            r["trailer"] = r["trailer"] or found.get("trailer")
            r["poster"] = found.get("poster")
            r["overview"] = found.get("overview")
            r["_popularity"] = found.get("popularity", 0)


def mark_big(releases):
    """Without a manual 'Featured' tick in a given week, flag its 3 most popular titles."""
    weeks = {}
    for r in releases:
        weeks.setdefault(datetime.date.fromisoformat(r["date"]).isocalendar()[:2], []).append(r)
    for items in weeks.values():
        if not any(r["featured"] for r in items):
            for r in sorted(items, key=lambda r: -r.get("_popularity", 0))[:3]:
                r["featured"] = r.get("_popularity", 0) > 0
    for r in releases:
        r.pop("_popularity", None)


def main():
    token = os.environ.get("NOTION_TOKEN")
    if not token:
        sys.exit("NOTION_TOKEN is not set")
    today = datetime.date.today()
    since = (today - datetime.timedelta(days=KEEP_PAST_DAYS)).isoformat()
    releases = dedupe([r for r in map(to_release, notion_pages(token, since)) if r])
    if not releases:
        sys.exit("Notion returned no releases; keeping the existing data")
    cache_file = ROOT / "data/media.json"
    cache = json.loads(cache_file.read_text(encoding="utf-8")) if cache_file.exists() else {}
    enrich(releases, os.environ.get("TMDB_API_KEY"), cache, today.isoformat())
    mark_big(releases)
    now = datetime.datetime.now(datetime.timezone.utc).strftime("%Y-%m-%dT%H:%M:%SZ")
    (ROOT / "data/releases.json").write_text(json.dumps({"updatedAt": now, "releases": releases}, ensure_ascii=False, indent=0), encoding="utf-8")
    cache_file.write_text(json.dumps(cache, ensure_ascii=False, indent=0, sort_keys=True), encoding="utf-8")
    print(f"Wrote {len(releases)} releases")


if __name__ == "__main__":
    main()
