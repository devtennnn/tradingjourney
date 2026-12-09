from typing import Protocol

from ..models import TF, CandleSet


class ProviderError(Exception):
    """The provider could not deliver. The message is safe to show to admins (no secrets)."""


class CandleProvider(Protocol):
    name: str

    def supports(self, tf: TF) -> bool: ...

    def fetch(self, tf: TF, limit: int, now: int) -> CandleSet: ...
