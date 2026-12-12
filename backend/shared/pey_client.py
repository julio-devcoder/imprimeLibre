import json
import urllib.error
import urllib.request
from typing import Any, Dict, Optional

from shared.config import get_env


class PeyApiError(Exception):
    def __init__(self, status_code: int, message: str, body: Any = None):
        super().__init__(f"Pey API error {status_code}: {message}")
        self.status_code = status_code
        self.body = body


class PeyClient:
    """Cliente HTTP ligero para https://api.pey.mx (CoDi QR, Push y Transacciones)."""

    def __init__(
        self,
        api_key: Optional[str] = None,
        base_url: Optional[str] = None,
        bank_account_id: Optional[str] = None,
    ) -> None:
        self.api_key = (api_key or get_env("PEY_API_KEY")).strip()
        self.base_url = (base_url or get_env("PEY_API_BASE_URL", "https://api.pey.mx")).rstrip("/")
        self.bank_account_id = (bank_account_id or get_env("PEY_BANK_ACCOUNT_ID")).strip()

    def _request(self, method: str, path: str, payload: Optional[Dict[str, Any]] = None) -> Dict[str, Any]:
        if not self.api_key:
            raise PeyApiError(500, "PEY_API_KEY no configurada")

        url = f"{self.base_url}{path}"
        data = json.dumps(payload).encode("utf-8") if payload is not None else None
        headers = {
            "Authorization": f"Bearer {self.api_key}",
            "Content-Type": "application/json",
            "User-Agent": "ImprimeLibre/1.0",
        }
        req = urllib.request.Request(url, data=data, headers=headers, method=method)
        try:
            with urllib.request.urlopen(req, timeout=15) as resp:
                raw = resp.read().decode("utf-8")
                return json.loads(raw) if raw else {}
        except urllib.error.HTTPError as e:
            raw_err = e.read().decode("utf-8", errors="replace")
            try:
                parsed = json.loads(raw_err)
            except Exception:
                parsed = {"raw": raw_err}
            raise PeyApiError(e.code, raw_err, parsed) from e
        except urllib.error.URLError as e:
            raise PeyApiError(502, f"Error de red con Pey: {e.reason}") from e

    def create_codi_qr(
        self,
        amount: float,
        concept: str,
        num_ref: str,
        expiration: int = 600,
        external_metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Crea un QR CoDi (expiration=0 o >=360 segundos)."""
        payload: Dict[str, Any] = {
            "amount": round(float(amount), 2),
            "concept": concept[:40],
            "expiration": int(expiration),
            "numRef": str(num_ref)[:7],
        }
        if self.bank_account_id:
            payload["bankAccountId"] = self.bank_account_id
        if external_metadata:
            payload["externalMetadata"] = external_metadata
        return self._request("POST", "/codi/qr", payload)

    def create_codi_push(
        self,
        phone_number: str,
        amount: float,
        concept: str,
        num_ref: str,
        expiration: int = 600,
        external_metadata: Optional[Dict[str, Any]] = None,
    ) -> Dict[str, Any]:
        """Envía una notificación push CoDi al teléfono del cliente."""
        digits = "".join(ch for ch in str(phone_number) if ch.isdigit())
        if len(digits) > 10 and digits.startswith("52"):
            digits = digits[-10:]
        payload: Dict[str, Any] = {
            "phoneNumber": digits,
            "amount": round(float(amount), 2),
            "concept": concept[:40],
            "expiration": int(expiration),
            "numRef": str(num_ref)[:7],
        }
        if self.bank_account_id:
            payload["bankAccountId"] = self.bank_account_id
        if external_metadata:
            payload["externalMetadata"] = external_metadata
        return self._request("POST", "/codi/pn", payload)

    def get_transaction(self, transaction_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/transaction/{transaction_id}")

    def get_codi_qr_transactions(self, codi_qr_id: str) -> Dict[str, Any]:
        return self._request("GET", f"/transaction/codi/qr/{codi_qr_id}")
