"""Build en/index.html (the English page served at /en/) from index.html.

index.html is the zh-TW page. This swaps its SEO block (between the SEO:START
and SEO:END comments) for seo/head.en.html, sets <html lang="en">, and writes
the English strings from locales/en.js into every data-i18n element, so the
page is English before any JavaScript runs (crawlers that skip JS see the
right language). The page script still picks the language from the URL.

Run it after editing index.html, seo/head.en.html or locales/en.js. The GitHub
Actions workflow also runs it on every push, so en/index.html never drifts.
"""

import html
import json
import re
import sys
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
SOURCE = ROOT / "index.html"
EN_HEAD = ROOT / "seo" / "head.en.html"
EN_LOCALE = ROOT / "locales" / "en.js"
OUTPUT = ROOT / "en" / "index.html"

SEO_BLOCK = re.compile(r"[ \t]*<!-- SEO:START.*?<!-- SEO:END -->[ \t]*\n", re.S)
LOCALE_ENTRY = re.compile(r'^\s*(\w+):\s*("(?:[^"\\]|\\.)*")\s*,?\s*$', re.M)
I18N_ELEMENT = re.compile(r'(<(\w+)\b[^>]*\bdata-i18n="(\w+)"[^>]*>)([^<]*)(</\2>)')
LANG_LABEL = {"en": "EN", "zh": "中"}


def load_locale(path: Path) -> dict[str, str]:
    """Reads the flat `key: "value"` lines of a locales/*.js file (nested objects are skipped)."""
    return {key: json.loads(value) for key, value in LOCALE_ENTRY.findall(path.read_text(encoding="utf-8"))}


def localize(page: str, strings: dict[str, str], lang: str) -> str:
    """Writes the locale strings into the static HTML; elements whose key is missing keep their text."""

    def fill(m: re.Match[str]) -> str:
        text = strings.get(m.group(3))
        return m.group(1) + html.escape(text, quote=False) + m.group(5) if text else m.group(0)

    page = I18N_ELEMENT.sub(fill, page)
    if "placeholder" in strings:
        page = re.sub(r'(<input id="roomID"[^>]*?placeholder=")[^"]*(")',
                      lambda m: m.group(1) + html.escape(strings["placeholder"]) + m.group(2), page, count=1)
    return re.sub(r'(<span id="langText"[^>]*>)[^<]*(</span>)', rf"\g<1>{LANG_LABEL[lang]}\g<2>", page, count=1)


def build(page: str, en_head: str, en_strings: dict[str, str]) -> str:
    page = page.replace("\r\n", "\n")
    en_head = en_head.replace("\r\n", "\n").rstrip("\n") + "\n"
    if len(SEO_BLOCK.findall(page)) != 1:
        raise ValueError("index.html must contain exactly one SEO:START ... SEO:END block")
    page = SEO_BLOCK.sub(lambda _: en_head, page, count=1)
    page, swapped = re.subn(r'<html lang="zh-TW"', '<html lang="en"', page, count=1)
    if not swapped:
        raise ValueError('index.html must start with <html lang="zh-TW"')
    return localize(page, en_strings, "en")


def main() -> int:
    try:
        html_out = build(SOURCE.read_text(encoding="utf-8"), EN_HEAD.read_text(encoding="utf-8"), load_locale(EN_LOCALE))
    except (OSError, ValueError) as exc:
        print(f"error: {exc}", file=sys.stderr)
        return 1
    OUTPUT.parent.mkdir(parents=True, exist_ok=True)
    if OUTPUT.exists() and OUTPUT.read_text(encoding="utf-8") == html_out:
        print("en/index.html already up to date")
        return 0
    OUTPUT.write_text(html_out, encoding="utf-8", newline="\n")
    print("en/index.html rebuilt")
    return 0


if __name__ == "__main__":
    sys.exit(main())
