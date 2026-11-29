"""Shared spoken spelling for narration and forced alignment."""
import re


def spoken_brand(text: str) -> str:
    return re.sub(r"\bkeyevus\b", "Kyee-ee-vahs", text, flags=re.IGNORECASE)
