import datetime, unittest
import alerts, sync


def page(title="Stick S2 (finale)", date="2026-12-30"):
    return {"id": "42536916-fb47-8163-bbd2-cb9b8a7a4e12", "properties": {
        "Title": {"title": [{"plain_text": title}]}, "Date": {"date": {"start": date, "end": None}},
        "Type": {"select": {"name": "TV Series"}}, "Platform": {"multi_select": [{"name": "Apple TV"}]},
        "Genre": {"multi_select": []}}}


class Tests(unittest.TestCase):
    def test_convert(self):
        r = sync.to_release(page())
        self.assertEqual((r["id"], r["platforms"], r["featured"]), ("cb9b8a7a4e12", ["Apple TV"], False))
        self.assertIsNone(sync.to_release(page(title="")))

    def test_titles(self):
        self.assertEqual(sync.clean_title("Stick S2 (finale)"), ("Stick", 2))
        self.assertEqual(sync.clean_title("Blade Runner 2049"), ("Blade Runner 2049", None))

    def test_match_is_exact(self):
        self.assertIsNone(sync.pick_match([{"title": "The Trust Fall"}], "The Trust", None))
        hits = [{"title": "Baywatch", "release_date": "2017-05-01", "popularity": 90},
                {"title": "Baywatch", "release_date": "2027-01-07", "popularity": 5}]
        self.assertEqual(sync.pick_match(hits, "Baywatch", 2027)["popularity"], 5)

    def test_wrong_matches_are_rejected(self):
        crime = [{"title": "The Trust", "release_date": "2016-05-13", "genre_ids": [80], "vote_count": 900}]
        self.assertIsNone(sync.pick_match(crime, "The Trust", 2026, documentary=True))
        obscure = [{"title": "Faceless", "release_date": "1988-01-01", "vote_count": 40}]
        self.assertIsNone(sync.pick_match(obscure, "Faceless", 2027))
        shows = [{"name": "Matlock", "first_air_date": "1986-09-20", "popularity": 90},
                 {"name": "Matlock", "first_air_date": "2024-09-22", "popularity": 50}]
        self.assertEqual(sync.pick_match(shows, "Matlock", 2027, season=3)["popularity"], 50)

    def test_dedupe(self):
        r = sync.to_release(page())
        self.assertEqual(len(sync.dedupe([r, dict(r)])), 1)

    def test_title_alerts_only_go_to_tagged(self):
        r = sync.to_release(page())
        day = datetime.date(2026, 12, 30)
        self.assertEqual(alerts.plan([r], "titles", day, set(), {}), [])
        [(marker, email)] = alerts.plan([r], "titles", day, set(), {"rel-" + r["id"]: "tag1"})
        self.assertEqual(email["filters"]["filters"][0]["value"], "tag1")
        self.assertEqual(alerts.plan([r], "titles", day, {marker}, {"rel-" + r["id"]: "tag1"}), [])

    def test_weekly_only_monday(self):
        r = sync.to_release(page())
        self.assertEqual(len(alerts.plan([r], "weekly", datetime.date(2026, 12, 28), set(), {})), 1)
        self.assertEqual(alerts.plan([r], "weekly", datetime.date(2026, 12, 29), set(), {}), [])


if __name__ == "__main__":
    unittest.main()
