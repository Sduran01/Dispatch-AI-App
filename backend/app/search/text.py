"""Text of uploaded documents, split into passages (chunks) for search."""

import io
import logging
import re

from pypdf import PdfReader

logger = logging.getLogger(__name__)
# pypdf logs a warning for every quirk of a damaged file; failures are handled below.
logging.getLogger("pypdf").setLevel(logging.ERROR)

# About 200 words: long enough to keep a stop or a clause together, short enough
# that a match points at the right part of the page.
CHUNK_CHARS = 1200
CHUNK_OVERLAP = 200

# A PDF page with less text than this is treated as a scan (an image of a page).
MIN_CHARS_PER_PAGE = 40

_CONTROL = re.compile(r"[\x00-\x08\x0b\x0c\x0e-\x1f\x7f]")
_SPACES = re.compile(r"[ \t\r\f\v]+")
_BLANK_LINES = re.compile(r"\n\s*\n+")


def clean(text: str) -> str:
    """Drop control characters and collapse runs of whitespace."""
    text = _CONTROL.sub(" ", text)
    text = _SPACES.sub(" ", text)
    text = _BLANK_LINES.sub("\n\n", text)
    return "\n".join(line.strip() for line in text.split("\n")).strip()


def pdf_pages(content: bytes) -> list[str] | None:
    """The text layer of each page, or None if the PDF can't be parsed."""
    try:
        reader = PdfReader(io.BytesIO(content))
        return [clean(page.extract_text() or "") for page in reader.pages]
    except Exception as exc:  # pypdf raises many types on damaged or unusual files.
        logger.info("Could not read the text layer of a PDF (%s); treating it as a scan", exc)
        return None


def looks_scanned(pages: list[str]) -> bool:
    """True when the pages have (almost) no text layer, as in a scan."""
    total = sum(len(page) for page in pages)
    return total < MIN_CHARS_PER_PAGE * max(len(pages), 1)


def chunk_pages(pages: list[str]) -> list[tuple[int, str]]:
    """Split each page into overlapping passages of about CHUNK_CHARS characters.

    Returns (page_number, content) pairs; passages never span two pages, so every
    match can point at its page.
    """
    chunks: list[tuple[int, str]] = []
    for number, page in enumerate(pages, start=1):
        text = clean(page)
        start = 0
        while start < len(text):
            end = min(start + CHUNK_CHARS, len(text))
            if end < len(text):
                # End at a line or word break rather than mid-word.
                cut = max(text.rfind("\n", start, end), text.rfind(" ", start, end))
                if cut > start + CHUNK_CHARS // 2:
                    end = cut
            piece = text[start:end].strip()
            if piece:
                chunks.append((number, piece))
            if end >= len(text):
                break
            next_start = end - CHUNK_OVERLAP
            # Start the overlap at a word boundary too.
            space = text.find(" ", next_start, end)
            start = space + 1 if space != -1 else next_start
    return chunks
