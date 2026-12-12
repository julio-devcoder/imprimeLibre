import base64
import hashlib
import hmac
import io
import json
import os
import sys
import tempfile
import time
import types
import unittest
from pathlib import Path
from unittest.mock import MagicMock, patch

ROOT = Path(__file__).resolve().parent.parent
sys.path.insert(0, str(ROOT / "backend"))
sys.path.insert(0, str(ROOT / "agent"))

# Stub mínimo de boto3/botocore cuando las pruebas corren fuera de Lambda
if "boto3" not in sys.modules:
    boto3_mod = types.ModuleType("boto3")
    boto3_mod.resource = MagicMock()
    boto3_mod.client = MagicMock()
    ddb_mod = types.ModuleType("boto3.dynamodb")
    cond_mod = types.ModuleType("boto3.dynamodb.conditions")

    class _Key:
        def __init__(self, name):
            self.name = name

        def eq(self, val):
            return ("eq", self.name, val)

    cond_mod.Key = _Key
    sys.modules["boto3"] = boto3_mod
    sys.modules["boto3.dynamodb"] = ddb_mod
    sys.modules["boto3.dynamodb.conditions"] = cond_mod

if "botocore.exceptions" not in sys.modules:
    botocore_mod = types.ModuleType("botocore")
    exc_mod = types.ModuleType("botocore.exceptions")

    class ClientError(Exception):
        def __init__(self, error_response, operation_name):
            super().__init__(str(error_response))
            self.response = error_response
            self.operation_name = operation_name

    exc_mod.ClientError = ClientError
    sys.modules["botocore"] = botocore_mod
    sys.modules["botocore.exceptions"] = exc_mod

from botocore.exceptions import ClientError
from shared.webhook_verifier import WebhookVerificationError, verify_standard_webhook
from lambdas.payments import handler as payments_handler
from lambdas.webhooks import handler as webhooks_handler
from agent import PrintAgent


class FakeDynamoTable:
    """Tabla DynamoDB en memoria que soporta attribute_not_exists(PK) y attribute_not_exists(jobId)."""

    def __init__(self):
        self.items = {}

    def put_item(self, Item, ConditionExpression=None):
        pk_sk = (Item["PK"], Item["SK"])
        if ConditionExpression == "attribute_not_exists(PK)" and pk_sk in self.items:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "PutItem")
        self.items[pk_sk] = dict(Item)

    def get_item(self, Key):
        item = self.items.get((Key["PK"], Key["SK"]))
        return {"Item": dict(item)} if item else {}

    def update_item(self, Key, UpdateExpression, ExpressionAttributeValues, ConditionExpression=None):
        pk_sk = (Key["PK"], Key["SK"])
        item = self.items.get(pk_sk)
        if not item:
            return
        if ConditionExpression == "attribute_not_exists(jobId)" and "jobId" in item:
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if ConditionExpression == "paymentStatus = :pending" and item.get("paymentStatus") != ExpressionAttributeValues.get(":pending"):
            raise ClientError({"Error": {"Code": "ConditionalCheckFailedException"}}, "UpdateItem")
        if ":paid" in ExpressionAttributeValues:
            item["paymentStatus"] = ExpressionAttributeValues[":paid"]
        if ":tx" in ExpressionAttributeValues:
            item["transactionId"] = ExpressionAttributeValues[":tx"]
        if ":jid" in ExpressionAttributeValues:
            item["jobId"] = ExpressionAttributeValues[":jid"]
        if ":jst" in ExpressionAttributeValues:
            item["jobStatus"] = ExpressionAttributeValues[":jst"]
        if ":st" in ExpressionAttributeValues:
            item["paymentStatus"] = ExpressionAttributeValues[":st"]
        if ":u" in ExpressionAttributeValues:
            item["updatedAt"] = ExpressionAttributeValues[":u"]

    def query(self, **kwargs):
        return {"Items": []}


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


class TestRobustnessAndEdgeCases(unittest.TestCase):
    def setUp(self):
        raw_key = b"robust-secret-key-for-pey-tests1"
        self.secret = "whsec_" + base64.b64encode(raw_key).decode("utf-8")
        self.key_bytes = raw_key

    def _sign_headers(self, wh_id: str, body: str) -> dict:
        ts = str(int(time.time()))
        msg = f"{wh_id}.{ts}.{body}".encode("utf-8")
        sig = base64.b64encode(hmac.new(self.key_bytes, msg, hashlib.sha256).digest()).decode("utf-8")
        return {
            "webhook-id": wh_id,
            "webhook-timestamp": ts,
            "webhook-signature": f"v1,{sig}",
        }

    def test_invalid_pdf_extension_rejected(self):
        res = payments_handler._handle_upload_url({"body": json.dumps({"filename": "malware.exe"})})
        self.assertEqual(res["statusCode"], 400)
        self.assertIn("PDF", res["body"])

    def test_invalid_pdf_magic_bytes_rejected(self):
        fake_s3 = MagicMock()
        fake_s3.get_object.return_value = {"Body": io.BytesIO(b"MZ_NOT_A_PDF_FILE")}
        with patch.dict(os.environ, {"DOCS_BUCKET": "test-bucket"}), patch.object(
            payments_handler, "get_s3_client", return_value=fake_s3
        ):
            with self.assertRaises(ValueError):
                payments_handler._inspect_s3_pdf_pages("uploads/abc/fake.pdf")

    def test_duplicate_webhook_is_idempotent(self):
        table = FakeDynamoTable()
        table.put_item(
            Item={
                "PK": "ORDER#101",
                "SK": "META",
                "orderId": "101",
                "stationId": "estacion-01",
                "s3Key": "uploads/doc/test.pdf",
                "amount": 0.01,
                "paymentStatus": "PENDING",
            }
        )
        payload = json.dumps(
            {
                "type": "codi.qr.payment_received",
                "amount": 0.01,
                "transactionId": "txn_dup_001",
                "metadata": {"externalMetadata": {"orderId": "101"}},
            }
        )
        event = {"body": payload, "headers": self._sign_headers("wh_1", payload)}

        with patch.dict(os.environ, {"PEY_WEBHOOK_SECRET": self.secret, "WP_SITE_URL": ""}), patch.object(
            webhooks_handler, "get_dynamodb_table", return_value=table
        ):
            first = webhooks_handler.handler(event, None)
            second = webhooks_handler.handler(event, None)

        self.assertEqual(first["statusCode"], 200)
        first_body = json.loads(first["body"])
        self.assertEqual(first_body["status"], "QUEUED")

        self.assertEqual(second["statusCode"], 200)
        second_body = json.loads(second["body"])
        self.assertTrue(second_body.get("duplicate"))

        jobs = [v for (pk, _), v in table.items.items() if pk.startswith("JOB#")]
        self.assertEqual(len(jobs), 1)

    def test_insufficient_amount_does_not_queue_job(self):
        table = FakeDynamoTable()
        table.put_item(
            Item={
                "PK": "ORDER#102",
                "SK": "META",
                "orderId": "102",
                "stationId": "estacion-01",
                "amount": 10.00,
                "paymentStatus": "PENDING",
            }
        )
        payload = json.dumps(
            {
                "type": "codi.pn.payment_received",
                "amount": 1.00,
                "transactionId": "txn_short_002",
                "metadata": {"externalMetadata": {"orderId": "102"}},
            }
        )
        event = {"body": payload, "headers": self._sign_headers("wh_2", payload)}

        with patch.dict(os.environ, {"PEY_WEBHOOK_SECRET": self.secret, "WP_SITE_URL": ""}), patch.object(
            webhooks_handler, "get_dynamodb_table", return_value=table
        ):
            res = webhooks_handler.handler(event, None)

        self.assertEqual(res["statusCode"], 200)
        self.assertEqual(json.loads(res["body"]).get("status"), "AMOUNT_MISMATCH")
        jobs = [v for (pk, _), v in table.items.items() if pk.startswith("JOB#")]
        self.assertEqual(len(jobs), 0)

    def test_verify_fallback_unpaid_stays_pending(self):
        table = FakeDynamoTable()
        table.put_item(
            Item={
                "PK": "ORDER#103",
                "SK": "META",
                "orderId": "103",
                "stationId": "estacion-01",
                "codiQrId": "qr_abc",
                "amount": 0.01,
                "paymentStatus": "PENDING",
            }
        )
        fake_pey = MagicMock()
        fake_pey.get_codi_qr_transactions.return_value = {"transactions": []}
        with patch.object(payments_handler, "get_dynamodb_table", return_value=table), patch.object(
            payments_handler, "PeyClient", return_value=fake_pey
        ):
            res = payments_handler._verify_payment_fallback({"pathParameters": {"order_id": "103"}})

        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertEqual(body["paymentStatus"], "PENDING")
        self.assertFalse(body["verified"])

    def test_pending_order_expires_after_deadline(self):
        table = FakeDynamoTable()
        table.put_item(
            Item={
                "PK": "ORDER#104",
                "SK": "META",
                "orderId": "104",
                "stationId": "estacion-01",
                "amount": 0.01,
                "paymentStatus": "PENDING",
                "expiresAt": int(time.time()) - 10,
            }
        )
        with patch.object(payments_handler, "get_dynamodb_table", return_value=table):
            res = payments_handler._get_status({"pathParameters": {"order_id": "104"}})

        self.assertEqual(res["statusCode"], 200)
        body = json.loads(res["body"])
        self.assertEqual(body["paymentStatus"], "EXPIRED")
        self.assertEqual(body["jobStatus"], "EXPIRED")

    def test_cancel_pending_order_succeeds_and_paid_rejected(self):
        table = FakeDynamoTable()
        table.put_item(
            Item={
                "PK": "ORDER#105",
                "SK": "META",
                "orderId": "105",
                "stationId": "estacion-01",
                "amount": 0.01,
                "paymentStatus": "PENDING",
            }
        )
        table.put_item(
            Item={
                "PK": "ORDER#106",
                "SK": "META",
                "orderId": "106",
                "stationId": "estacion-01",
                "amount": 0.01,
                "paymentStatus": "PAID",
            }
        )
        with patch.dict(os.environ, {"INTERNAL_SECRET": "sec-123"}), patch.object(
            payments_handler, "get_dynamodb_table", return_value=table
        ):
            res_ok = payments_handler._cancel_payment(
                {"headers": {"x-internal-secret": "sec-123"}, "pathParameters": {"order_id": "105"}}
            )
            res_paid = payments_handler._cancel_payment(
                {"headers": {"x-internal-secret": "sec-123"}, "pathParameters": {"order_id": "106"}}
            )

        self.assertEqual(res_ok["statusCode"], 200)
        self.assertEqual(json.loads(res_ok["body"])["paymentStatus"], "CANCELLED")
        self.assertEqual(res_paid["statusCode"], 409)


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

    def test_virtual_mode_duplex_detail(self):
        agent = PrintAgent()
        agent.mode = "virtual"
        with tempfile.TemporaryDirectory() as tmpdir:
            agent.output_dir = Path(tmpdir)
            pdf_file = Path(tmpdir) / "sample.pdf"
            pdf_file.write_bytes(b"%PDF-1.4\n1 0 obj\n<<>>\nendobj\n%%EOF\n")
            detail_duplex = agent.dispatch_print(
                pdf_file, {"jobId": "job1", "orderId": "10", "copies": 1, "duplex": True}
            )
            detail_single = agent.dispatch_print(
                pdf_file, {"jobId": "job2", "orderId": "11", "copies": 1, "duplex": False}
            )
            self.assertIn("Doble cara", detail_duplex)
            self.assertIn("Una cara", detail_single)


if __name__ == "__main__":
    unittest.main()
