"""Backward-compatible facade delegating to the QR verification engine."""
from app.services.verification_engine import (
    STATUS_BANNERS,
    run_batch_verification_job,
    verify_single_certificate,
)

__all__ = ["STATUS_BANNERS", "verify_single_certificate", "run_batch_verification_job"]
