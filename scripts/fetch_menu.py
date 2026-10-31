"""Fetch the TCU Miaoshan dining hall menu and write data/menu.json.

The menu is published as a Google Apps Script web app. Its page embeds the
rendered menu HTML inside a JS string (goog.script.init), so we pull that
string out, parse the desktop table, translate dish names to English and
merge the result with the days we already have.

Translation order: data/dish-glossary.json (curated) -> data/dish-glossary-auto.json
(cached machine translations) -> Google Translate's public endpoint. Edit the
curated glossary to fix a bad auto translation; it always wins.

Stdlib only, so it runs on a bare GitHub Actions runner. Exit code 1 means the
page could not be fetched or parsed; data/menu.json is left untouched.
"""

import json
import re
import sys
import time
import urllib.parse
import urllib.request
from datetime import date, datetime, timedelta, timezone
from html.parser import HTMLParser
from pathlib import Path

SOURCE_URL = (
    "https://script.google.com/a/macros/gms.tcu.edu.tw/s/"
    "AKfycbwvsUUhKzYat6d7L7g3g3KLmVs6UB5eAqoWxkvzguy4vyI8P84SfUD85KJcyTQjfocwzg/exec"
)
ROOT = Path(__file__).resolve().parent.parent
MENU_PATH = ROOT / "data" / "menu.json"
GLOSSARY_PATH = ROOT / "data" / "dish-glossary.json"
AUTO_GLOSSARY_PATH = ROOT / "data" / "dish-glossary-auto.json"
SITEMAP_PATH = ROOT / "sitemap.xml"

USER_AGENT = "Mozilla/5.0 (compatible; jieren-menu-bot/1.0; +https://jieren.my.id/)"
TAIPEI = timezone(timedelta(hours=8))
KEEP_PAST_DAYS = 7  # days before today kept from earlier fetches
MIN_DAYS = 3  # fewer parsed days than this means the page layout changed
TRANSLATE_BUDGET_S = 120  # total time allowed for machine translation in one run

DISH_TYPES = {"主食": "staple", "主菜": "main", "副菜": "side", "蔬菜": "veg", "湯": "soup", "水果": "fruit"}
FOOD_GROUPS = {"穀": "grains", "豆": "protein", "蔬": "veg", "油": "oils", "果": "fruit", "奶": "dairy"}
CAPTURE_CLASSES = {"date-num", "field-label", "field-val", "six-tag", "kcal-num", "kcal-prefix"}
VOID_TAGS = {"area", "base", "br", "col", "embed", "hr", "img", "input", "link", "meta", "source", "wbr"}


def http_get(url: str, timeout: int = 30) -> str:
    if not url.startswith("https://"):  # only the two fixed https endpoints above are ever fetched
        raise ValueError(f"refusing non-https URL: {url}")
    req = urllib.request.Request(url, headers={"User-Agent": USER_AGENT})
    with urllib.request.urlopen(req, timeout=timeout) as resp:
        return resp.read().decode("utf-8")


def unescape_js_string(raw: str) -> str:
    def repl(m: re.Match[str]) -> str:
        esc = m.group(1) or ""
        if esc[0] in "xu":
            return chr(int(esc[1:], 16))
        return {"n": "\n", "t": "\t", "r": "\r", "b": "\b", "f": "\f"}.get(esc, esc)

    return re.sub(r"\\(x[0-9a-fA-F]{2}|u[0-9a-fA-F]{4}|.)", repl, raw, flags=re.S)


def extract_user_html(page: str) -> str:
    m = re.search(r'goog\.script\.init\("((?:[^"\\]|\\.)*)"', page, re.S)
    if not m:
        raise ValueError("goog.script.init payload not found")
    payload = json.loads(unescape_js_string(m.group(1)))
    user_html = payload.get("userHtml")
    if not user_html:
        raise ValueError("payload has no userHtml")
    return user_html


class MenuTableParser(HTMLParser):
    """Collects the first <table> (desktop view); the mobile cards repeat the same data."""

    def __init__(self) -> None:
        super().__init__(convert_charrefs=True)
        self.stack: list[tuple[str, set[str]]] = []
        self.table_done = False
        self.in_table = False
        self.title = ""
        self.in_title = False
        self.headers: dict[str, str] = {}
        self.header_kind: str | None = None
        self.rows: list[dict] = []
        self.row: dict | None = None
        self.cell: dict | None = None
        self.capture: dict[str, list[str]] = {}

    def handle_starttag(self, tag, attrs):
        classes = set((dict(attrs).get("class") or "").split())
        if tag == "title":
            self.in_title = True
        if tag == "table" and not self.table_done:
            self.in_table = True
        if self.in_table:
            if tag == "th":
                self.header_kind = "lunch" if "th-lunch" in classes else "dinner" if "th-dinner" in classes else None
                if self.header_kind:
                    self.headers[self.header_kind] = ""
            elif tag == "tr":
                self.row = {"date": "", "meals": {}}
            elif tag == "td" and self.row is not None:
                kind = "lunch" if "lunch-col" in classes else "dinner" if "dinner-col" in classes else None
                self.cell = {"kind": kind, "labels": [], "values": [], "groups": [], "kcal": ""} if kind else None
        if tag not in VOID_TAGS:
            self.stack.append((tag, classes))
            for cls in classes & CAPTURE_CLASSES:
                self.capture[cls] = []

    def handle_endtag(self, tag):
        if tag == "title":
            self.in_title = False
        # <br/> arrives as start+end, and stray end tags happen; neither may unwind open elements
        if tag in VOID_TAGS or all(open_tag != tag for open_tag, _ in self.stack):
            return
        while self.stack:
            open_tag, classes = self.stack.pop()
            for cls in classes & CAPTURE_CLASSES:
                self._finish_capture(cls, "".join(self.capture.pop(cls, [])).strip())
            if open_tag == tag:
                break
        if not self.in_table:
            return
        if tag == "th":
            self.header_kind = None
        elif tag == "td" and self.cell is not None and self.row is not None:
            self.row["meals"][self.cell["kind"]] = self.cell
            self.cell = None
        elif tag == "tr" and self.row is not None:
            if self.row["date"]:
                self.rows.append(self.row)
            self.row = None
        elif tag == "table":
            self.in_table = False
            self.table_done = True

    def handle_data(self, data):
        if self.in_title:
            self.title += data
        if self.header_kind:
            self.headers[self.header_kind] += data
        for _, classes in reversed(self.stack):
            hit = classes & CAPTURE_CLASSES
            if hit:
                self.capture[next(iter(hit))].append(data)
                return

    def _finish_capture(self, cls: str, text: str) -> None:
        if cls == "date-num" and self.row is not None:
            self.row["date"] = text
        if self.cell is None:
            return
        if cls == "field-label":
            self.cell["labels"].append(text)
        elif cls == "field-val":
            self.cell["values"].append(text)
        elif cls == "six-tag":
            self.cell["groups"].append(text)
        elif cls == "kcal-num":
            self.cell["kcal"] = text


def parse_title_month(title: str) -> tuple[int, int]:
    m = re.search(r"(\d{2,3})\s*年\s*(\d{1,2})\s*月", title)
    if not m:
        raise ValueError(f"no ROC year/month in title: {title!r}")
    return 1911 + int(m.group(1)), int(m.group(2))


def parse_meal_time(header: str) -> dict:
    m = re.search(r"(\d{1,2})[:：](\d{2})\s*(?:[-–—－~～〜]|至|到)\s*(\d{1,2})[:：](\d{2})", header)
    return {"start": f"{m.group(1)}:{m.group(2)}", "end": f"{m.group(3)}:{m.group(4)}"} if m else {}


def to_iso_date(month_day: str, year: int, title_month: int) -> str | None:
    m = re.search(r"(\d{1,2})\s*/\s*(\d{1,2})", month_day)
    if not m:
        return None
    month, day = int(m.group(1)), int(m.group(2))
    if month - title_month > 6:  # December days on a January menu
        year -= 1
    elif title_month - month > 6:  # January days on a December menu
        year += 1
    try:
        return date(year, month, day).isoformat()
    except ValueError:
        return None


def parse_number(text: str) -> float | int | None:
    m = re.search(r"\d+(?:\.\d+)?", text)
    if not m:
        return None
    value = float(m.group(0))
    return int(value) if value.is_integer() else value


def build_meal(cell: dict | None) -> dict | None:
    if not cell or not cell["values"]:
        return None
    dishes = [
        {"type": DISH_TYPES.get(label, "other"), "label": label, "zh": value}
        for label, value in zip(cell["labels"], cell["values"])
        if value
    ]
    groups = []
    for tag in cell["groups"]:
        m = re.match(r"【\s*(\S+?)\s*([\d.]+)\s*】", tag)
        if m:
            groups.append({"key": FOOD_GROUPS.get(m.group(1), m.group(1)), "zh": m.group(1), "servings": parse_number(m.group(2))})
    return {"kcal": parse_number(cell["kcal"]), "groups": groups, "dishes": dishes}


def parse_menu(user_html: str) -> dict:
    parser = MenuTableParser()
    parser.feed(user_html)
    year, month = parse_title_month(parser.title)
    days = []
    listed = set()  # every date the page shows, including rows emptied by a cancellation
    for row in parser.rows:
        iso = to_iso_date(row["date"], year, month)
        if iso is None:  # one odd date cell should not block the other days
            print(f"warn: skipped a row with an unreadable date {row['date']!r}", file=sys.stderr)
            continue
        listed.add(iso)
        meals = {kind: build_meal(row["meals"].get(kind)) for kind in ("lunch", "dinner")}
        if any(meals.values()):
            days.append({"date": iso, **meals})
    if len(days) < MIN_DAYS:
        raise ValueError(f"only {len(days)} menu days parsed; the page layout may have changed")
    return {
        "title": parser.title.strip(),
        "meals": {kind: parse_meal_time(parser.headers.get(kind, "")) for kind in ("lunch", "dinner")},
        "days": days,
        "listed": listed,
    }


def machine_translate(text: str) -> str | None:
    # shortcut: Google's keyless gtx endpoint, unofficial; swap for a keyed API if it starts failing
    url = "https://translate.googleapis.com/translate_a/single?" + urllib.parse.urlencode(
        {"client": "gtx", "sl": "zh-TW", "tl": "en", "dt": "t", "q": text}
    )
    try:
        data = json.loads(http_get(url, timeout=15))
        translated = "".join(part[0] for part in data[0] if part and part[0]).strip()
    except Exception as exc:  # network or format change: leave the dish untranslated
        print(f"warn: machine translation failed for {text!r}: {exc}", file=sys.stderr)
        return None
    return translated[:1].upper() + translated[1:] if translated else None


def translate_dishes(menu: dict, glossary: dict, auto: dict) -> int:
    added = 0
    failed: set[str] = set()  # each new name is tried once per run
    deadline = time.monotonic() + TRANSLATE_BUDGET_S  # past this, dishes ship in Chinese only
    for day in menu["days"]:
        for kind in ("lunch", "dinner"):
            for dish in (day[kind] or {}).get("dishes", []):
                zh = dish["zh"]
                if zh in glossary:
                    dish["en"] = glossary[zh]
                    continue
                if zh not in auto and zh not in failed and time.monotonic() < deadline:
                    translated = machine_translate(zh)
                    if translated:
                        auto[zh] = translated
                        added += 1
                    else:
                        failed.add(zh)
                dish["en"] = auto.get(zh)
                dish["auto"] = True
    return added


def merge_days(old_days: list[dict], new_days: list[dict], listed: set[str], today: date) -> list[dict]:
    """Keep recent stored days the page no longer shows; the fresh page wins for every date it lists and
    inside the range it covers, so a day the cafeteria cancelled disappears instead of lingering."""
    keep_from = (today - timedelta(days=KEEP_PAST_DAYS)).isoformat()
    first_new = min(d["date"] for d in new_days)
    last_new = max(d["date"] for d in new_days)
    by_date = {
        d["date"]: d
        for d in old_days
        if d["date"] >= keep_from and d["date"] not in listed and not first_new <= d["date"] <= last_new
    }
    by_date.update({d["date"]: d for d in new_days})
    return [by_date[k] for k in sorted(by_date)]


def load_json(path: Path, default):
    return json.loads(path.read_text(encoding="utf-8")) if path.exists() else default


def write_json(path: Path, data) -> None:
    path.parent.mkdir(parents=True, exist_ok=True)
    path.write_text(json.dumps(data, ensure_ascii=False, indent=1) + "\n", encoding="utf-8")


def bump_sitemap_lastmod(today: date) -> None:
    if SITEMAP_PATH.exists():
        xml = SITEMAP_PATH.read_text(encoding="utf-8")
        SITEMAP_PATH.write_text(re.sub(r"<lastmod>[^<]*</lastmod>", f"<lastmod>{today.isoformat()}</lastmod>", xml), encoding="utf-8")


def main() -> int:
    today = datetime.now(TAIPEI).date()
    try:
        parsed = parse_menu(extract_user_html(http_get(SOURCE_URL)))
    except Exception as exc:
        print(f"error: could not read the menu: {exc}", file=sys.stderr)
        return 1

    glossary = load_json(GLOSSARY_PATH, {})
    auto = load_json(AUTO_GLOSSARY_PATH, {})
    added = translate_dishes(parsed, glossary, auto)
    if added:
        write_json(AUTO_GLOSSARY_PATH, dict(sorted(auto.items())))

    old = load_json(MENU_PATH, {})
    meals = {}
    for kind, hours in parsed["meals"].items():
        if not hours:  # unreadable serving hours must not wipe the ones we have
            hours = old.get("meals", {}).get(kind, {})
            print(f"warn: could not read the {kind} hours; kept {hours or 'none'}", file=sys.stderr)
        meals[kind] = hours
    if not all(meals.values()):
        print("error: serving hours missing and none stored", file=sys.stderr)
        return 1
    content = {
        "source": SOURCE_URL,
        "title": parsed["title"],
        "meals": meals,
        "days": merge_days(old.get("days", []), parsed["days"], parsed["listed"], today),
    }
    old_content = {k: v for k, v in old.items() if k != "updated"}
    if content == old_content:
        print(f"menu unchanged ({len(content['days'])} days)")
        return 0

    write_json(MENU_PATH, {"updated": today.isoformat(), **content})
    bump_sitemap_lastmod(today)
    print(f"menu updated: {len(parsed['days'])} days fetched, {len(content['days'])} kept, {added} new auto translations")
    return 0


if __name__ == "__main__":
    sys.exit(main())
