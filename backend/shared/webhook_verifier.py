import base64
import hashlib
import hmac
import time
from typing import Dict


class WebhookVerificationError(Exception):
    pass


def _normalize_headers(headers: Dict[str, str]) -> Dict[str, str]:
    return {k.lower(): v for k, v in (headers or {}).items()}


def verify_standard_webhook(
    raw_body: str,
    headers: Dict[str, str],
    secret: str,
    tolerance_seconds: int = 300,
) -> Dict[str, str]:
    """Verifica firma Standard Webhooks v1 (compatible con Pey / standardwebhooks)."""
    if not secret:
        raise WebhookVerificationError("PEY_WEBHOOK_SECRET no configurado")

    h = _normalize_headers(headers)
    wh_id = h.get("webhook-id")
    wh_ts = h.get("webhook-timestamp")
    wh_sig = h.get("webhook-signature")

    if not wh_id or not wh_ts or not wh_sig:
        raise WebhookVerificationError("Faltan headers obligatorios de Standard Webhooks")

    try:
        ts_int = int(wh_ts)
    except ValueError as e:
        raise WebhookVerificationError("webhook-timestamp inválido") from e

    now = int(time.time())
    if tolerance_seconds > 0 and abs(now - ts_int) > tolerance_seconds:
        raise WebhookVerificationError("webhook-timestamp fuera de tolerancia")

    raw_secret = secret[6:] if secret.startswith("whsec_") else secret
    try:
        key_bytes = base64.b64decode(raw_secret)
    except Exception as e:
        raise WebhookVerificationError("Formato inválido de secreto whsec_") from e

    signed_content = f"{wh_id}.{wh_ts}.{raw_body}".encode("utf-8")
    expected_sig = base64.b64encode(
        hmac.new(key_bytes, signed_content, hashlib.sha256).digest()
    ).decode("utf-8")

    # webhook-signature puede contener múltiples firmas separadas por espacio: "v1,abc v1,def"
    for part in wh_sig.split():
        if "," not in part:
            continue
        version, sig_val = part.split(",", 1)
        if version == "v1" and hmac.compare_digest(expected_sig, sig_val):
            return {"webhook_id": wh_id, "timestamp": wh_ts}

    raise WebhookVerificationError("Firma v1 de webhook inválida")
