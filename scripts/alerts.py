"""Send email alerts through Buttondown.

ALERT_MODE=weekly  one "new this week" email to all subscribers (Mondays).
ALERT_MODE=titles  release-day email to subscribers tagged for that title (needs the Tags add-on).
Without --send it only prints what it would do.
"""
import datetime, json, os, pathlib, sys, urllib.request

ROOT = pathlib.Path(__file__).resolve().parent.parent
API = "https://api.buttondown.com/v1"


def api(path, key, body=None):
    headers = {"Authorization": f"Token {key}", "Content-Type": "application/json"}
    if body is not None:
        headers["X-Buttondown-Live-Dangerously"] = "true"  # required to send via the API
    data = json.dumps(body).encode() if body is not None else None
    with urllib.request.urlopen(urllib.request.Request(path if path.startswith("http") else API + path, data=data, headers=headers), timeout=30) as resp:
        return json.load(resp)


def all_tags(key):
    tags, url = {}, "/tags"
    while url:
        page = api(url, key)
        tags.update({t["name"]: t["id"] for t in page["results"]})
        url = page.get("next")
    return tags


def line(r):
    day = datetime.date.fromisoformat(r["date"]).strftime("%a %b %d")
    return f"- **{r['title']}**: {day}, {', '.join(r['platforms'])}"


def plan(releases, mode, today, sent, tags):
    """Return [(marker, email_body_dict)] still to be sent."""
    real = [r for r in releases if "catalog additions" not in r["title"].lower()]
    if mode == "weekly":
        end = (today + datetime.timedelta(days=6)).isoformat()
        week = [r for r in real if today.isoformat() <= r["date"] <= end]
        marker = "weekly-%d-%02d" % today.isocalendar()[:2]
        if today.weekday() != 0 or not week or marker in sent:
            return []
        return [(marker, {"subject": "New this week", "body": "\n".join(map(line, week)), "status": "about_to_send"})]
    out = []
    for r in real:
        tag, marker = tags.get("rel-" + r["id"]), "title-" + r["id"]
        # No tag means nobody asked. Never send without a filter: that would email everyone.
        if r["date"] != today.isoformat() or not tag or marker in sent:
            continue
        out.append((marker, {"subject": f"Out today: {r['title']}", "body": line(r), "status": "about_to_send",
                             "filters": {"filters": [{"field": "subscriber.tags", "operator": "contains", "value": tag}],
                                         "groups": [], "predicate": "and"}}))
    return out


def main():
    mode, key = os.environ.get("ALERT_MODE", ""), os.environ.get("BUTTONDOWN_API_KEY", "")
    if mode not in ("weekly", "titles") or not key:
        print("Email alerts are off (set ALERT_MODE and BUTTONDOWN_API_KEY).")
        return
    releases = json.loads((ROOT / "data/releases.json").read_text(encoding="utf-8"))["releases"]
    sent_file = ROOT / "data/sent.json"
    sent = json.loads(sent_file.read_text())
    today = datetime.datetime.now(datetime.timezone.utc).date()
    for marker, email in plan(releases, mode, today, set(sent), all_tags(key) if mode == "titles" else {}):
        if "--send" not in sys.argv:
            print("Would send:", email["subject"])
            continue
        api("/emails", key, email)
        sent.append(marker)
        sent_file.write_text(json.dumps(sent, indent=0))  # record immediately to avoid resending
        print("Sent:", email["subject"])


if __name__ == "__main__":
    main()
