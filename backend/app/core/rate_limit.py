from slowapi import Limiter
from slowapi.util import get_remote_address

from app.core.config import settings

limiter = Limiter(key_func=get_remote_address)


def write_limit() -> str:
    """Demo-safe limit for main write endpoints (env: WRITE_RATE_LIMIT)."""
    return settings.write_rate_limit
