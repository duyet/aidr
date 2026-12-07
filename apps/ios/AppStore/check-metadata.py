#!/usr/bin/env python3
"""Check the App Store pack in this folder. Rerun it after every edit.

  python3 apps/ios/AppStore/check-metadata.py            # limits and format
  python3 apps/ios/AppStore/check-metadata.py --strict   # also fail on operator placeholders
                                                         # (the contact rows pass when the four ASC_REVIEW_CONTACT_* variables are set)
  python3 apps/ios/AppStore/check-metadata.py --online   # also GET every URL (needs network)

Standard library only. Exit 0 means every hard check passed.
Limits come from Apple: name and subtitle 30, promotional text 170, description
4000, What's New 4000 (characters); keywords 100 bytes; review notes 4000 bytes.
Sources are in sources.md.

It also fails on pricing words (guideline 2.3.7) in any localized field and in
every string of the screenshot fixture (AIDR/Resources/Fixtures/appstore.json),
whose text is drawn inside the screenshots, on review notes that name a
control only Debug builds have, on "no account" claims while the app has a
Contribute feature, and on "no URL field" claims while ContributeSheet has one.
"""
import json
import os
import pathlib
import plistlib
import re
import sys
import unicodedata
import urllib.request

HERE = pathlib.Path(__file__).resolve().parent
STRICT = "--strict" in sys.argv
ONLINE = "--online" in sys.argv
# The review contact is never written in git. asc-listing.mjs reads it from these
# variables (the ASC_CONTACT_* names are its older aliases), so when all four are
# set, the contact rows of review-notes.md are not placeholders to fill.
CONTACT_ENV = [
    ("ASC_REVIEW_CONTACT_FIRST_NAME", "ASC_CONTACT_FIRST"),
    ("ASC_REVIEW_CONTACT_LAST_NAME", "ASC_CONTACT_LAST"),
    ("ASC_REVIEW_CONTACT_EMAIL", "ASC_CONTACT_EMAIL"),
    ("ASC_REVIEW_CONTACT_PHONE", "ASC_CONTACT_PHONE"),
]
CONTACT_FROM_ENV = all(any(os.environ.get(n) for n in names) for names in CONTACT_ENV)

LIMITS = {"Name": 30, "Subtitle": 30, "Promotional text": 170, "Description": 4000, "What's New": 4000}
KEYWORD_BYTES = 100
NOTES_BYTES = 4000
SHARED = ["Primary category", "Secondary category", "Privacy Policy URL", "Copyright"]
LOCAL = ["Name", "Subtitle", "Promotional text", "Description", "Keywords", "What's New", "Support URL", "Marketing URL"]
REQUIRED = {"metadata.en.md": LOCAL + SHARED, "metadata.vi.md": LOCAL}
CATEGORIES = {"News", "None"}

# Words that sound like marketing, in English and Vietnamese.
BANNED = [
    "seamless", "seamlessly", "revolutionary", "comprehensive", "elaborate", "extensive",
    "cutting-edge", "powerful", "robust", "leverage", "unlock", "effortless", "game-changing",
    "world-class", "state-of-the-art", "next-generation", "supercharge", "delve",
    "đột phá", "cách mạng", "toàn diện", "mạnh mẽ", "hoàn hảo", "tuyệt vời", "vượt trội",
]
# Names that must not appear in keywords (guideline 2.3.7) or in metadata text.
TRADEMARKS = [
    "openai", "chatgpt", "gpt", "claude", "anthropic", "gemini", "google", "apple", "iphone",
    "microsoft", "copilot", "meta", "llama", "mistral", "deepseek", "nvidia", "grok", "perplexity",
]
# Pricing words must not sit in the name, subtitle or keywords (guideline 2.3.7: no pricing information).
PRICING = ["free", "gratis", "sale", "discount", "cheap", "price", "mien", "phi", "mienphi", "giam", "gia"]
# Whole pricing phrases for running text and the screenshot fixture. Not the folded
# tokens above: folded "gia" and "phi" are parts of ordinary Vietnamese words.
PRICING_PHRASES = [
    r"free", r"sale", r"discount", r"cheap", r"prices?", r"pricing", r"\$\s?\d",
    r"miễn phí", r"giảm giá", r"khuyến mãi", r"giá rẻ",
]
FIXTURE = HERE.parent / "AIDR" / "Resources" / "Fixtures" / "appstore.json"
# Settings controls compiled only into Debug builds (#if DEBUG). A note that names
# one sends the reviewer to a button the Release build lacks (2.1(a)).
DEBUG_ONLY = ["Send a test now", "Gửi thử ngay"]
# The app has Contribute (website account, link field). Claims that deny either are false.
CONTRIBUTE_DIR = HERE.parent / "AIDR" / "Contribute"
CONTRIBUTE_SHEET = CONTRIBUTE_DIR / "ContributeSheet.swift"
NO_ACCOUNT_CLAIMS = [
    r"nothing to sign in", r"(?<!needs )no accounts?\b", r"no sign-?in", r"no login",
    r"không cần đăng nhập", r"không (có )?tài khoản",
]
NO_URL_FIELD_CLAIMS = [r"no url field", r"no way to type a url", r"không có ô nhập (url|đường dẫn|liên kết)"]
# Apple's own product names are fine in the description, never in keywords.
ALLOWED_IN_TEXT = {"apple", "iphone"}

# Required-reason API categories and the reason codes Apple lists (see sources.md).
REASONS = {
    "NSPrivacyAccessedAPICategoryUserDefaults": {"CA92.1", "1C8F.1", "C56D.1", "AC6B.1"},
    "NSPrivacyAccessedAPICategoryFileTimestamp": {"DDA9.1", "C617.1", "3B52.1", "0A2A.1"},
    "NSPrivacyAccessedAPICategorySystemBootTime": {"35F9.1"},
    "NSPrivacyAccessedAPICategoryDiskSpace": {"85F4.1", "E174.1", "7D9E.1"},
    "NSPrivacyAccessedAPICategoryActiveKeyboards": {"3EC4.1", "54BD.1"},
}
OLD_BUNDLE_ID = "today." + "aidr.app"  # split so this file does not trip its own check
BUNDLE_ID = "oneni.aidr.app"

errors, warnings, rows = [], [], []


def err(msg):
    errors.append(msg)


def fold(text):
    text = unicodedata.normalize("NFD", text.casefold()).replace("đ", "d")
    return "".join(c for c in text if not unicodedata.combining(c))


def sections(path):
    """Map each '## Heading' to its body. Fail on a repeated heading."""
    out, name, buf = {}, None, []
    for line in path.read_text(encoding="utf-8").splitlines():
        m = re.match(r"^## (.+?)\s*$", line)
        if m:
            if name is not None:
                out[name] = "\n".join(buf).strip()
            name, buf = m.group(1), []
            if name in out:
                err(f"{path.name}: heading '{name}' appears twice")
        elif name is not None:
            buf.append(line)
    if name is not None:
        out[name] = "\n".join(buf).strip()
    return out


def fence(body, lang):
    m = re.search(r"```" + lang + r"\n(.*?)\n```", body, re.S)
    return m.group(1) if m else None


def text_checks(label, text):
    if text != unicodedata.normalize("NFC", text):
        err(f"{label}: text is not NFC normalized (decomposed Vietnamese letters)")
    low = text.casefold()
    for w in BANNED:
        if re.search(r"(?<!\w)" + re.escape(w) + r"(?!\w)", low):
            err(f"{label}: banned marketing word '{w}'")
    if OLD_BUNDLE_ID in text:
        err(f"{label}: old bundle id; use {BUNDLE_ID}")
    if CONTACT_FROM_ENV:
        text = "\n".join(l for l in text.splitlines() if not re.match(r"\|\s*Contact\b", l))
    if "<<operator:" in text:
        (err if STRICT else warnings.append)(f"{label}: operator placeholder left in place")


def pricing_hits(text):
    low = text.casefold()
    return [p for p in PRICING_PHRASES if re.search(r"(?<!\w)" + p + r"(?!\w)", low)]


def check_fixture():
    """Every string the screenshots can show, free of pricing words (2.3.7)."""
    if not FIXTURE.exists():
        return err(f"{FIXTURE.name}: missing")
    count = 0

    def walk(node, where):
        nonlocal count
        if isinstance(node, dict):
            for k, v in node.items():
                walk(v, f"{where}.{k}")
        elif isinstance(node, list):
            for i, v in enumerate(node):
                walk(v, f"{where}[{i}]")
        elif isinstance(node, str):
            count += 1
            for p in pricing_hits(node):
                err(f"{FIXTURE.name} {where}: pricing word /{p}/ would show in a screenshot (2.3.7)")

    walk(json.loads(FIXTURE.read_text(encoding="utf-8")), "$")
    rows.append((FIXTURE.name, "Strings", f"{count} checked", "no pricing words"))


def check_metadata(fname):
    path = HERE / fname
    if not path.exists():
        return err(f"{fname}: missing")
    sec = sections(path)
    want = REQUIRED[fname]
    for h in want:
        if h not in sec:
            err(f"{fname}: missing heading '{h}'")
        elif not sec[h]:
            err(f"{fname}: '{h}' is empty")
    for h in sec:
        if h not in want:
            err(f"{fname}: unknown heading '{h}'")
    for h, body in sec.items():
        text_checks(f"{fname} {h}", body)
        check_contribute_claims(f"{fname} {h}", body)
        low = fold(body)
        if h != "Keywords":
            for t in TRADEMARKS:
                if t not in ALLOWED_IN_TEXT and re.search(r"\b" + t + r"\b", low):
                    err(f"{fname} {h}: names a third-party brand '{t}'")
    for h in ("Promotional text", "Description", "What's New"):  # name, subtitle, keywords: below
        for p in pricing_hits(sec.get(h, "")):
            err(f"{fname}: {h} contains pricing word /{p}/ (2.3.7)")
    for h in ("Name", "Subtitle"):
        for w in re.findall(r"\w+", fold(sec.get(h, ""))):
            if w in PRICING:
                err(f"{fname}: {h} contains pricing word '{w}' (2.3.7)")
    for h, limit in LIMITS.items():
        if h in sec:
            n = len(sec[h])
            rows.append((fname, h, f"{n} chars", f"max {limit}"))
            if n > limit:
                err(f"{fname}: {h} is {n} characters, limit {limit}")
    if "Keywords" in sec:
        kw = sec["Keywords"]
        nbytes = len(kw.encode("utf-8"))
        rows.append((fname, "Keywords", f"{nbytes} bytes", f"max {KEYWORD_BYTES}"))
        if nbytes > KEYWORD_BYTES:
            err(f"{fname}: keywords are {nbytes} bytes, limit {KEYWORD_BYTES}")
        if re.search(r"\s", kw):
            err(f"{fname}: keywords contain whitespace; separate with commas only")
        words = [w for w in kw.split(",")]
        seen = set()
        title = set(re.findall(r"\w+", fold(sec.get("Name", "") + " " + sec.get("Subtitle", ""))))
        for w in words:
            f = fold(w)
            if len(w) <= 2:
                err(f"{fname}: keyword '{w}' must be longer than two characters")
            if f in seen:
                err(f"{fname}: duplicate keyword '{w}'")
            seen.add(f)
            if f in title:
                err(f"{fname}: keyword '{w}' repeats a word of the name or subtitle")
            if f == "app" or f in TRADEMARKS:
                err(f"{fname}: keyword '{w}' is not allowed (generic or a third-party brand)")
            if f in PRICING:
                err(f"{fname}: keyword '{w}' is pricing information (2.3.7)")
    if "Primary category" in sec and sec["Primary category"] != "News":
        err(f"{fname}: primary category must be News")
    if "Secondary category" in sec and sec["Secondary category"] not in CATEGORIES:
        err(f"{fname}: secondary category must be one of {sorted(CATEGORIES)}")
    for h in ("Support URL", "Marketing URL", "Privacy Policy URL"):
        if h in sec:
            if not re.fullmatch(r"https://[^\s]+", sec[h]):
                err(f"{fname}: {h} must be a full https URL")
            elif ONLINE:
                try:
                    code = urllib.request.urlopen(urllib.request.Request(sec[h], headers={"User-Agent": "aidr-appstore-check"}), timeout=15).status
                except Exception as e:  # noqa: BLE001
                    code = str(e)
                rows.append((fname, h, str(code), "expect 200"))
                if code != 200:
                    err(f"{fname}: {h} {sec[h]} returned {code}")


def check_review_notes():
    path = HERE / "review-notes.md"
    if not path.exists():
        return err("review-notes.md: missing")
    sec = sections(path)
    h = "App Review Information: Notes"
    block = fence(sec.get(h, ""), "text")
    if block is None:
        return err(f"review-notes.md: no ```text block under '## {h}'")
    n = len(block.encode("utf-8"))
    rows.append(("review-notes.md", "Notes block", f"{n} bytes", f"max {NOTES_BYTES}"))
    if n > NOTES_BYTES:
        err(f"review-notes.md: notes are {n} bytes, limit {NOTES_BYTES}")
    text_checks("review-notes.md notes", block)
    check_contribute_claims("review-notes.md", path.read_text(encoding="utf-8"))
    for name in DEBUG_ONLY:
        if name.casefold() in block.casefold():
            err(f"review-notes.md: notes name '{name}', which only Debug builds have")


def check_privacy():
    path = HERE / "privacy.md"
    if not path.exists():
        return err("privacy.md: missing")
    sec = sections(path)
    block = fence(sec.get("PrivacyInfo.xcprivacy", ""), "xml")
    if block is None:
        return err("privacy.md: no ```xml block under '## PrivacyInfo.xcprivacy'")
    try:
        plist = plistlib.loads(block.encode("utf-8"))
    except Exception as e:  # noqa: BLE001
        return err(f"privacy.md: manifest is not a valid plist: {e}")
    if plist.get("NSPrivacyTracking") is not False:
        err("privacy.md: NSPrivacyTracking must be false")
    if plist.get("NSPrivacyTrackingDomains") != []:
        err("privacy.md: NSPrivacyTrackingDomains must be empty")
    for key in ("NSPrivacyCollectedDataTypes", "NSPrivacyAccessedAPITypes"):
        if not isinstance(plist.get(key), list):
            err(f"privacy.md: {key} must be an array")
    for item in plist.get("NSPrivacyCollectedDataTypes", []):
        if item.get("NSPrivacyCollectedDataTypeTracking") is not False:
            err("privacy.md: a collected data type is marked as tracking")
    real = HERE.parent / "AIDR" / "PrivacyInfo.xcprivacy"
    if real.exists():
        def shape(p):
            return sorted((i.get("NSPrivacyCollectedDataType"), i.get("NSPrivacyCollectedDataTypeLinked"), tuple(sorted(i.get("NSPrivacyCollectedDataTypePurposes", [])))) for i in p.get("NSPrivacyCollectedDataTypes", []))
        if shape(plistlib.loads(real.read_bytes())) != shape(plist):
            err("privacy.md: collected data types differ from apps/ios/AIDR/PrivacyInfo.xcprivacy; the App Privacy answers must match the shipped manifest")
    apis = plist.get("NSPrivacyAccessedAPITypes", [])
    cats = [a.get("NSPrivacyAccessedAPIType") for a in apis]
    rows.append(("privacy.md", "Manifest", f"{len(apis)} required-reason categories", ", ".join(c.rsplit("Category", 1)[-1] for c in cats)))
    if "NSPrivacyAccessedAPICategoryUserDefaults" not in cats:
        err("privacy.md: UserDefaults entry (CA92.1) is missing")
    for a in apis:
        cat = a.get("NSPrivacyAccessedAPIType")
        if cat not in REASONS:
            err(f"privacy.md: unknown API category {cat}")
            continue
        for r in a.get("NSPrivacyAccessedAPITypeReasons", []):
            if r not in REASONS[cat]:
                err(f"privacy.md: reason {r} is not listed for {cat}")
        if not a.get("NSPrivacyAccessedAPITypeReasons"):
            err(f"privacy.md: {cat} has no reason")


def check_contribute_claims(label, text):
    """False claims about accounts and URL fields, while Contribute exists in the app."""
    low = text.casefold()
    if CONTRIBUTE_DIR.is_dir():
        for p in NO_ACCOUNT_CLAIMS:
            if re.search(p, low):
                err(f"{label}: claims no account/sign-in (/{p}/) but apps/ios/AIDR/Contribute exists; say reading needs no account and Contribute uses an aidr.today account")
    if CONTRIBUTE_SHEET.exists() and "TextField" in CONTRIBUTE_SHEET.read_text(encoding="utf-8"):
        for p in NO_URL_FIELD_CLAIMS:
            if re.search(p, low):
                err(f"{label}: claims no URL field (/{p}/) but ContributeSheet.swift has a TextField")


def check_all_docs():
    for p in sorted(HERE.glob("*.md")):
        if p.name == "sources.md" or p.name in REQUIRED:
            continue  # sources quotes old values on purpose; metadata is checked per section
        text_checks(p.name, p.read_text(encoding="utf-8"))


for f in REQUIRED:
    check_metadata(f)
check_review_notes()
check_privacy()
check_fixture()
check_all_docs()

width = max((len(r[0]) + len(r[1]) for r in rows), default=0) + 3
for f, h, n, lim in rows:
    print(f"{f + ' ' + h:<{width}} {n:<28} {lim}")
for w in warnings:
    print("WARN", w)
for e in errors:
    print("FAIL", e)
print("OK" if not errors else f"{len(errors)} problem(s)")
sys.exit(1 if errors else 0)
