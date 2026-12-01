"""Model calls behind search: embeddings (search by meaning) and transcription of
scanned PDFs and photos, which have no text layer."""

import hashlib
import logging
import math
import re
from dataclasses import dataclass
from typing import Protocol

from openai import AsyncOpenAI
from pydantic import BaseModel

from app.core.config import Settings
from app.extraction.extractors import file_part

logger = logging.getLogger(__name__)

DIMENSIONS = 1536  # document_chunks.embedding is vector(1536).
_EMBED_BATCH = 64


class Embedder(Protocol):
    model: str

    async def embed(self, texts: list[str]) -> list[list[float]]: ...


class Transcriber(Protocol):
    async def transcribe(self, content: bytes, mime_type: str, filename: str) -> list[str]:
        """The text of each page."""
        ...


@dataclass(frozen=True)
class SearchAI:
    """What is configured; either may be None (keyword-only search, no transcription)."""

    embedder: Embedder | None
    transcriber: Transcriber | None


# --- OpenAI ------------------------------------------------------------------------------


class Transcript(BaseModel):
    pages: list[str]


TRANSCRIBE_INSTRUCTIONS = """You transcribe trucking paperwork (bills of lading, proofs of
delivery, receipts, permits, and similar) so it can be searched.

Return the text of every page as printed, one entry per page, in reading order. Include
handwriting you can read. Copy numbers, names, and addresses exactly. Do not summarize,
translate, or add commentary. Use an empty string for a page with no text."""


class OpenAIEmbedder:
    def __init__(self, client: AsyncOpenAI, model: str) -> None:
        self._client = client
        self.model = model

    async def embed(self, texts: list[str]) -> list[list[float]]:
        vectors: list[list[float]] = []
        for start in range(0, len(texts), _EMBED_BATCH):
            response = await self._client.embeddings.create(
                model=self.model, input=texts[start : start + _EMBED_BATCH], dimensions=DIMENSIONS
            )
            vectors.extend(item.embedding for item in response.data)
        return vectors


class OpenAITranscriber:
    def __init__(self, client: AsyncOpenAI, model: str) -> None:
        self._client = client
        self._model = model

    async def transcribe(self, content: bytes, mime_type: str, filename: str) -> list[str]:
        response = await self._client.responses.parse(
            model=self._model,
            instructions=TRANSCRIBE_INSTRUCTIONS,
            input=[
                {
                    "role": "user",
                    "content": [
                        file_part(content, mime_type, filename),
                        {"type": "input_text", "text": "Transcribe this document."},
                    ],
                }
            ],
            text_format=Transcript,
            store=False,  # Business documents: don't keep them as stored responses.
        )
        if response.output_parsed is None:
            raise RuntimeError("Transcription returned no parsed output")
        return response.output_parsed.pages


# --- Fakes for automated tests (SEARCH_PROVIDER=fake) --------------------------------------

_WORD = re.compile(r"[a-z0-9]+")


class FakeEmbedder:
    """Bag-of-words vectors: texts sharing words are similar, so tests can check search
    by meaning without calling a model."""

    model = "fake"

    async def embed(self, texts: list[str]) -> list[list[float]]:
        return [self._vector(text) for text in texts]

    @staticmethod
    def _vector(text: str) -> list[float]:
        vector = [0.0] * DIMENSIONS
        for word in _WORD.findall(text.lower()):
            word = word.removesuffix("s") if len(word) > 3 else word
            digest = hashlib.sha256(word.encode()).digest()
            vector[int.from_bytes(digest[:4]) % DIMENSIONS] += 1.0
        norm = math.sqrt(sum(value * value for value in vector))
        if norm == 0:
            vector[0] = 1.0  # A zero vector has no cosine distance.
            return vector
        return [value / norm for value in vector]


class FakeTranscriber:
    """Every scan reads as the same signed proof of delivery."""

    TEXT = "Proof of delivery. Received in good condition. Signed by Jordan Receiver."

    async def transcribe(self, content: bytes, mime_type: str, filename: str) -> list[str]:
        return [self.TEXT]


def get_search_ai(settings: Settings) -> SearchAI:
    if settings.search_provider == "fake":
        return SearchAI(FakeEmbedder(), FakeTranscriber())
    if settings.openai_api_key is None or not settings.openai_api_key.get_secret_value():
        return SearchAI(None, None)
    client = AsyncOpenAI(
        api_key=settings.openai_api_key.get_secret_value(),
        timeout=settings.extraction_timeout_seconds,
        max_retries=2,
    )
    return SearchAI(
        OpenAIEmbedder(client, settings.embedding_model),
        OpenAITranscriber(client, settings.extraction_model),
    )
