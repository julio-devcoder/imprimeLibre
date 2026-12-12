import base64
import hashlib
import hmac
import json
import sys
import tempfile
import time
import unittest
from pathlib import Path

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "agent"))

from shared.webhook_verifier import WebhookVerificationError, verify_standard_webhook
from agent import PrintAgent


class TestStandardWebhooks(unittest.TestCase):
    def setUp(self):
        raw_key = b"super-secret-key-for-pey-tests-32"
        self.secret = "whsec_" + base64.b64encode(raw_key).decode("utf-8")
        self.key_bytes = raw_key

    def _sign(self, wh_id: str, ts: str, body: str) -> str:
        msg = f"{wh_id}.{ts}.{body}".encode("utf-8")
        sig = base64.b64encode(hmac.new(self.key_bytes, msg, hashlib.sha256).digest()).decode("utf-8")
        return f"v1,{sig}"

    def test_valid_webhook_signature(self):
        wh_id = "msg_01TEST"
        ts = str(int(time.time()))
        body = json.dumps({"type": "codi.qr.payment_received", "amount": 0.01, "transactionId": "txn_1"})
        headers = {
            "Webhook-Id": wh_id,
            "Webhook-Timestamp": ts,
            "Webhook-Signature": self._sign(wh_id, ts, body),
        }
        res = verify_standard_webhook(body, headers, self.secret)
        self.assertEqual(res["webhook_id"], wh_id)

    def test_tampered_body_fails(self):
        wh_id = "msg_01TEST"
        ts = str(int(time.time()))
        body = json.dumps({"amount": 0.01})
        headers = {
            "webhook-id": wh_id,
            "webhook-timestamp": ts,
            "webhook-signature": self._sign(wh_id, ts, body),
        }
        with self.assertRaises(WebhookVerificationError):
            verify_standard_webhook('{"amount": 999}', headers, self.secret)

    def test_expired_timestamp_fails(self):
        wh_id = "msg_01TEST"
        ts = str(int(time.time()) - 900)
        body = '{"amount": 0.01}'
        headers = {
            "webhook-id": wh_id,
            "webhook-timestamp": ts,
            "webhook-signature": self._sign(wh_id, ts, body),
        }
        with self.assertRaises(WebhookVerificationError):
            verify_standard_webhook(body, headers, self.secret, tolerance_seconds=300)


class TestPrintAgentDispatch(unittest.TestCase):
    def test_virtual_mode_saves_verified_pdf(self):
        agent = PrintAgent()
        agent.mode = "virtual"
        with tempfile.TemporaryDirectory() as tmpdir:
            agent.output_dir = Path(tmpdir)
            pdf_file = Path(tmpdir) / "sample.pdf"
            pdf_file.write_bytes(b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
            detail = agent.dispatch_print(pdf_file, {"jobId": "job123", "orderId": "42", "copies": 2})
            self.assertIn("job123_order_42.pdf", detail)
            self.assertTrue((Path(tmpdir) / "job123_order_42.pdf").exists())


if __name__ == "__main__":
    unittest.main()
