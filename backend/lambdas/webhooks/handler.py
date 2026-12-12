import json
import time
import urllib.request
import uuid
from decimal import Decimal
from typing import Any, Dict, Optional

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from shared.config import get_dynamodb_table, get_env, json_response
from shared.webhook_verifier import WebhookVerificationError, verify_standard_webhook


def _find_order(table, body: Dict[str, Any]) -> Optional[Dict[str, Any]]:
    meta = body.get("metadata") or {}
    ext = meta.get("externalMetadata") or {}
    order_id = ext.get("orderId")
    if order_id:
        res = table.get_item(Key={"PK": f"ORDER#{order_id}", "SK": "META"})
        if res.get("Item"):
            return res["Item"]

    codi_qr_id = body.get("codiQrId")
    if codi_qr_id:
        res = table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(f"CODI_QR#{codi_qr_id}"),
            Limit=1,
        )
        items = res.get("Items") or []
        if items:
            return items[0]

    num_ref = body.get("numRef")
    if num_ref:
        res = table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(f"NUMREF#{num_ref}"),
            Limit=1,
        )
        items = res.get("Items") or []
        if items:
            return items[0]

    return None


def _notify_wordpress(payload: Dict[str, Any]) -> None:
    wp_url = get_env("WP_SITE_URL").rstrip("/")
    if not wp_url:
        return
    secret = get_env("INTERNAL_SECRET")
    url = f"{wp_url}/wp-json/imprime-libre/v1/webhook-sync"
    req = urllib.request.Request(
        url,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Content-Type": "application/json",
            "X-Internal-Secret": secret,
            "User-Agent": "ImprimeLibre-Webhook/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(req, timeout=8) as resp:
            resp.read()
    except Exception as e:
        print(f"Aviso: no se pudo notificar a WordPress ({url}): {e}")


def handler(event, context):
    raw_body = event.get("body") or ""
    if event.get("isBase64Encoded"):
        import base64
        raw_body = base64.b64decode(raw_body).decode("utf-8")

    headers = event.get("headers") or {}
    secret = get_env("PEY_WEBHOOK_SECRET")

    try:
        verified = verify_standard_webhook(raw_body, headers, secret)
    except WebhookVerificationError as e:
        print(f"Webhook rechazado: {e}")
        return json_response(401, {"error": str(e)})

    try:
        body = json.loads(raw_body)
    except Exception:
        return json_response(400, {"error": "JSON inválido"})

    event_type = body.get("type", "")
    if event_type not in ("codi.qr.payment_received", "codi.pn.payment_received"):
        # Confirmamos recepción de otros eventos informativos sin crear trabajos
        return json_response(200, {"ok": True, "ignored": event_type})

    table = get_dynamodb_table()
    txn_id = str(body.get("transactionId") or verified["webhook_id"])
    now = int(time.time())

    # 1. Idempotencia estricta por transactionId (evita doble impresión si Pey reintenta o un QR se paga dos veces)
    try:
        table.put_item(
            Item={
                "PK": f"TXN#{txn_id}",
                "SK": "DEDUP",
                "webhookId": verified["webhook_id"],
                "createdAt": now,
                "ttl": now + 86400 * 30,
            },
            ConditionExpression="attribute_not_exists(PK)",
        )
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return json_response(200, {"ok": True, "duplicate": True, "transactionId": txn_id})
        raise

    order = _find_order(table, body)
    if not order:
        print(f"Pago recibido sin orden asociada: txn={txn_id}")
        return json_response(200, {"ok": True, "unmatched": True, "transactionId": txn_id})

    expected_amount = float(order.get("amount", 0))
    received_amount = float(body.get("amount") or 0)
    if received_amount + 0.01 < expected_amount:
        table.update_item(
            Key={"PK": order["PK"], "SK": "META"},
            UpdateExpression="SET paymentStatus = :st, updatedAt = :u, transactionId = :tx",
            ExpressionAttributeValues={":st": "AMOUNT_MISMATCH", ":u": now, ":tx": txn_id},
        )
        return json_response(200, {"ok": True, "status": "AMOUNT_MISMATCH"})

    # 2. Una sola autorización de impresión por orden
    if order.get("paymentStatus") == "PAID" and order.get("jobId"):
        return json_response(200, {"ok": True, "alreadyPaid": True, "jobId": order["jobId"]})

    order_id = order["orderId"]
    station_id = order.get("stationId", "estacion-01")
    job_id = uuid.uuid4().hex[:12]

    # Actualiza orden condicionalmente y crea trabajo de impresión en cola
    try:
        table.update_item(
            Key={"PK": order["PK"], "SK": "META"},
            UpdateExpression="SET paymentStatus = :paid, transactionId = :tx, jobId = :jid, jobStatus = :jst, updatedAt = :u",
            ConditionExpression="attribute_not_exists(jobId)",
            ExpressionAttributeValues={
                ":paid": "PAID",
                ":tx": txn_id,
                ":jid": job_id,
                ":jst": "QUEUED",
                ":u": now,
            },
        )
    except ClientError as e:
        if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
            return json_response(200, {"ok": True, "alreadyQueued": True})
        raise

    table.put_item(
        Item={
            "PK": f"JOB#{job_id}",
            "SK": "META",
            "GSI1PK": f"STATION#{station_id}#QUEUED",
            "GSI1SK": f"{now:012d}#{job_id}",
            "entityType": "JOB",
            "jobId": job_id,
            "orderId": order_id,
            "stationId": station_id,
            "s3Key": order.get("s3Key", ""),
            "copies": int(order.get("copies", 1)),
            "pages": int(order.get("pages", 1)),
            "colorMode": order.get("colorMode", "bw"),
            "duplex": bool(order.get("duplex", False)),
            "amount": Decimal(str(round(received_amount, 2))),
            "transactionId": txn_id,
            "status": "QUEUED",
            "attempts": 0,
            "createdAt": now,
            "updatedAt": now,
            "ttl": now + 86400 * 7,
        }
    )

    _notify_wordpress(
        {
            "orderId": order_id,
            "paymentStatus": "PAID",
            "transactionId": txn_id,
            "jobId": job_id,
            "jobStatus": "QUEUED",
            "amount": received_amount,
        }
    )

    return json_response(200, {"ok": True, "orderId": order_id, "jobId": job_id, "status": "QUEUED"})
