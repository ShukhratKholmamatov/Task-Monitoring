"""HTML sanitization for rich text (descriptions, comments). Uses nh3 (ammonia)."""
import re

import nh3

ALLOWED_TAGS = {
    "p", "br", "strong", "b", "em", "i", "u", "s", "code", "pre", "blockquote",
    "ul", "ol", "li", "h2", "h3", "h4", "a", "span", "hr",
}
ALLOWED_ATTRIBUTES = {
    "a": {"href", "title", "target"},
    "span": {"data-type", "data-id", "data-label", "class"},
    "li": {"data-checked"},
}

_MENTION_RE = re.compile(r'data-type="mention"[^>]*data-id="(\d+)"|data-id="(\d+)"[^>]*data-type="mention"')


def clean_html(value: str) -> str:
    if not value:
        return ""
    return nh3.clean(
        value,
        tags=ALLOWED_TAGS,
        attributes=ALLOWED_ATTRIBUTES,
        url_schemes={"http", "https", "mailto"},
        link_rel="noopener noreferrer",
    ).strip()


def html_to_text(value: str) -> str:
    return re.sub(r"\s+", " ", nh3.clean(value or "", tags=set())).strip()


def extract_mentions(value: str) -> set[int]:
    ids = set()
    for a, b in _MENTION_RE.findall(value or ""):
        ids.add(int(a or b))
    return ids
