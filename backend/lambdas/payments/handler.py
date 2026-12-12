import re
import time
import uuid
from decimal import Decimal
from typing import Any, Dict

from shared.config import (
    get_dynamodb_table,
    get_env,
    get_s3_client,
    json_response,
    parse_json_body,
    verify_internal_secret,
)
from shared.pey_client import PeyApiError, PeyClient


def _handle_upload_url(event: Dict[str, Any]) -> Dict[str, Any]:
    body = parse_json_body(event)
    filename = str(body.get("filename") or "documento.pdf")
    if not filename.lower().endswith(".pdf"):
        return json_response(400, {"error": "Solo se permiten archivos PDF"})

    doc_id = uuid.uuid4().hex[:16]
    safe_name = re.sub(r"[^a-zA-Z0-9._-]", "_", filename)[:80]
    s3_key = f"uploads/{doc_id}/{safe_name}"
    bucket = get_env("DOCS_BUCKET")
    s3 = get_s3_client()

    upload_url = s3.generate_presigned_url(
        "put_object",
        Params={
            "Bucket": bucket,
            "Key": s3_key,
            "ContentType": "application/pdf",
        },
        ExpiresIn=600,
    )
    return json_response(
        200,
        {
            "docId": doc_id,
            "s3Key": s3_key,
            "uploadUrl": upload_url,
            "expiresIn": 600,
        },
    )


def _inspect_s3_pdf_pages(s3_key: str) -> int:
    """Valida encabezado %PDF- y cuenta páginas reales del objeto en S3."""
    bucket = get_env("DOCS_BUCKET")
    if not bucket or not s3_key:
        return 0
    s3 = get_s3_client()
    obj = s3.get_object(Bucket=bucket, Key=s3_key)
    raw = obj["Body"].read(25 * 1024 * 1024)
    if not raw.startswith(b"%PDF-"):
        raise ValueError("El archivo en S3 no es un PDF válido")
    pages = len(re.findall(rb"/Type\s*/Page[^s]", raw))
    return max(1, pages)


def _create_codi_payment(event: Dict[str, Any], mode: str) -> Dict[str, Any]:
    if not verify_internal_secret(event):
        return json_response(401, {"error": "No autorizado"})

    body = parse_json_body(event)
    order_id = str(body.get("orderId") or "").strip()
    station_id = str(body.get("stationId") or "estacion-01").strip()
    s3_key = str(body.get("s3Key") or "").strip()
    amount = float(body.get("amount") or 0)
    copies = int(body.get("copies") or 1)
    pages = int(body.get("pages") or 1)
    if s3_key:
        try:
            detected_pages = _inspect_s3_pdf_pages(s3_key)
            if detected_pages > pages:
                pages = detected_pages
        except ValueError as e:
            return json_response(400, {"error": str(e)})
        except Exception:
            pass
    color_mode = str(body.get("colorMode") or "bw")
    duplex = bool(body.get("duplex", False))
    concept = str(body.get("concept") or f"Impresion #{order_id}").strip()
    expiration = max(360, int(body.get("expiration") or 600))

    if not order_id or amount <= 0:
        return json_response(400, {"error": "orderId y amount > 0 son obligatorios"})

    # Referencia numérica de hasta 7 dígitos requerida por CoDi / Banxico
    digits_only = "".join(ch for ch in order_id if ch.isdigit())
    num_ref = (digits_only[-7:] if digits_only else str(int(time.time()))[-7:]).zfill(5)

    pey = PeyClient()
    ext_meta = {
        "orderId": order_id,
        "stationId": station_id,
    }

    try:
        if mode == "qr":
            pey_resp = pey.create_codi_qr(
                amount=amount,
                concept=concept,
                num_ref=num_ref,
                expiration=expiration,
                external_metadata=ext_meta,
            )
        else:
            phone = str(body.get("phoneNumber") or "").strip()
            if len("".join(c for c in phone if c.isdigit())) < 10:
                return json_response(400, {"error": "phoneNumber de 10 dígitos requerido para Push CoDi"})
            pey_resp = pey.create_codi_push(
                phone_number=phone,
                amount=amount,
                concept=concept,
                num_ref=num_ref,
                expiration=expiration,
                external_metadata=ext_meta,
            )
    except PeyApiError as e:
        err_obj = e.body.get("error", {}) if isinstance(e.body, dict) else {}
        raw_msg = str(err_obj.get("message") or str(e))
        err_type = str(err_obj.get("type") or "PEY_API_ERROR")
        status = e.status_code if 400 <= e.status_code < 600 else 502

        if err_type == "CREATE_CODI_PN_ERROR" or "no está registrado en Banxico" in raw_msg:
            friendly_msg = (
                "Este número celular no está registrado en CoDi ante Banxico. "
                "Activa CoDi en tu app bancaria o elige la opción Código QR CoDi."
            )
        elif status == 429:
            friendly_msg = "Se alcanzó el límite temporal de solicitudes a Pey. Intenta de nuevo en unos segundos."
        elif status in (502, 503):
            friendly_msg = "El servicio de pagos CoDi está temporalmente ocupado. Intenta nuevamente en un momento."
        else:
            friendly_msg = raw_msg

        return json_response(status, {"error": friendly_msg, "errorType": err_type, "rawMessage": raw_msg})

    now = int(time.time())
    expires_at = now + expiration
    ttl = now + 86400 * 7
    filename = str(body.get("filename") or "documento.pdf")[:120]
    codi_qr_id = str(pey_resp.get("id") or "")
    table = get_dynamodb_table()

    item: Dict[str, Any] = {
        "PK": f"ORDER#{order_id}",
        "SK": "META",
        "GSI1PK": f"CODI_QR#{codi_qr_id}" if codi_qr_id else f"NUMREF#{num_ref}",
        "GSI1SK": f"ORDER#{order_id}",
        "entityType": "ORDER",
        "orderId": order_id,
        "stationId": station_id,
        "s3Key": s3_key,
        "filename": filename,
        "copies": copies,
        "pages": pages,
        "colorMode": color_mode,
        "duplex": duplex,
        "amount": Decimal(str(round(amount, 2))),
        "currency": "MXN",
        "paymentMethod": f"codi_{mode}",
        "paymentStatus": "PENDING",
        "numRef": num_ref,
        "codiQrId": codi_qr_id,
        "qrString": pey_resp.get("qrString", ""),
        "expiresAt": expires_at,
        "createdAt": now,
        "updatedAt": now,
        "ttl": ttl,
    }
    table.put_item(Item=item)

    return json_response(
        201,
        {
            "orderId": order_id,
            "mode": mode,
            "amount": round(amount, 2),
            "numRef": num_ref,
            "codiQrId": codi_qr_id,
            "qrString": pey_resp.get("qrString"),
            "expiresAt": expires_at,
            "expiration": expiration,
            "filename": filename,
            "peyResponse": pey_resp,
        },
    )


def _get_status(event: Dict[str, Any]) -> Dict[str, Any]:
    path_params = event.get("pathParameters") or {}
    order_id = str(path_params.get("order_id") or "").strip()
    if not order_id:
        return json_response(400, {"error": "order_id requerido"})

    table = get_dynamodb_table()
    res = table.get_item(Key={"PK": f"ORDER#{order_id}", "SK": "META"})
    item = res.get("Item")
    if not item:
        return json_response(404, {"error": "Orden no encontrada"})

    now = int(time.time())
    payment_status = item.get("paymentStatus") or "PENDING"
    expires_at = int(item.get("expiresAt") or 0)
    job_status = item.get("jobStatus")
    job_id = item.get("jobId")

    if payment_status == "PENDING" and expires_at > 0 and now >= expires_at:
        from botocore.exceptions import ClientError

        try:
            table.update_item(
                Key={"PK": f"ORDER#{order_id}", "SK": "META"},
                UpdateExpression="SET paymentStatus = :st, jobStatus = :jst, updatedAt = :u",
                ConditionExpression="paymentStatus = :pending",
                ExpressionAttributeValues={
                    ":st": "EXPIRED",
                    ":jst": "EXPIRED",
                    ":pending": "PENDING",
                    ":u": now,
                },
            )
            payment_status = "EXPIRED"
            job_status = "EXPIRED"
        except ClientError:
            pass

    if job_id:
        job_res = table.get_item(Key={"PK": f"JOB#{job_id}", "SK": "META"})
        if job_res.get("Item"):
            job_status = job_res["Item"].get("status", job_status)

    return json_response(
        200,
        {
            "orderId": order_id,
            "stationId": item.get("stationId"),
            "paymentStatus": payment_status,
            "amount": float(item.get("amount", 0)),
            "transactionId": item.get("transactionId"),
            "jobId": job_id,
            "jobStatus": job_status or "WAITING_PAYMENT",
            "expiresAt": expires_at,
            "filename": item.get("filename", "documento.pdf"),
            "pages": int(item.get("pages", 1)),
            "copies": int(item.get("copies", 1)),
            "colorMode": item.get("colorMode", "bw"),
            "duplex": bool(item.get("duplex", False)),
            "mode": str(item.get("paymentMethod", "codi_qr")).replace("codi_", ""),
            "numRef": item.get("numRef", ""),
            "updatedAt": int(item.get("updatedAt", now)),
        },
    )


def _cancel_payment(event: Dict[str, Any]) -> Dict[str, Any]:
    if not verify_internal_secret(event):
        return json_response(401, {"error": "No autorizado"})

    path_params = event.get("pathParameters") or {}
    order_id = str(path_params.get("order_id") or "").strip()
    if not order_id:
        return json_response(400, {"error": "order_id requerido"})

    table = get_dynamodb_table()
    res = table.get_item(Key={"PK": f"ORDER#{order_id}", "SK": "META"})
    item = res.get("Item")
    if not item:
        return json_response(404, {"error": "Orden no encontrada"})

    current_status = item.get("paymentStatus") or "PENDING"
    if current_status == "PAID":
        return json_response(409, {"error": "La orden ya fue pagada y no puede cancelarse."})

    if current_status == "PENDING":
        from botocore.exceptions import ClientError

        now = int(time.time())
        try:
            table.update_item(
                Key={"PK": f"ORDER#{order_id}", "SK": "META"},
                UpdateExpression="SET paymentStatus = :st, jobStatus = :jst, updatedAt = :u",
                ConditionExpression="paymentStatus = :pending",
                ExpressionAttributeValues={
                    ":st": "CANCELLED",
                    ":jst": "CANCELLED",
                    ":pending": "PENDING",
                    ":u": now,
                },
            )
            current_status = "CANCELLED"
        except ClientError:
            refreshed = table.get_item(Key={"PK": f"ORDER#{order_id}", "SK": "META"}).get("Item") or {}
            current_status = refreshed.get("paymentStatus", current_status)

    return json_response(200, {"orderId": order_id, "paymentStatus": current_status})


def _verify_payment_fallback(event: Dict[str, Any]) -> Dict[str, Any]:
    """Consulta directa a Pey (GET /transaction/codi/qr/{id}) por si el webhook aún no llega."""
    path_params = event.get("pathParameters") or {}
    order_id = str(path_params.get("order_id") or "").strip()
    if not order_id:
        return json_response(400, {"error": "order_id requerido"})

    table = get_dynamodb_table()
    res = table.get_item(Key={"PK": f"ORDER#{order_id}", "SK": "META"})
    item = res.get("Item")
    if not item:
        return json_response(404, {"error": "Orden no encontrada"})

    if item.get("paymentStatus") in ("PAID", "EXPIRED", "CANCELLED"):
        return _get_status(event)

    codi_qr_id = str(item.get("codiQrId") or "")
    if not codi_qr_id:
        return json_response(
            200,
            {
                "orderId": order_id,
                "paymentStatus": item.get("paymentStatus"),
                "verified": False,
                "message": "Aún no se registra el pago en Pey. Si elegiste Push CoDi, autorízalo desde tu app bancaria.",
            },
        )

    pey = PeyClient()
    try:
        tx_res = pey.get_codi_qr_transactions(codi_qr_id)
    except PeyApiError as e:
        return json_response(502, {"error": "No se pudo consultar Pey en este momento. Intenta de nuevo en unos segundos.", "details": str(e)})

    txs = tx_res.get("transactions") or tx_res.get("items") or tx_res.get("data") or []
    if not txs:
        now = int(time.time())
        expires_at = int(item.get("expiresAt") or 0)
        if expires_at > 0 and now >= expires_at:
            return _get_status(event)
        return json_response(
            200,
            {
                "orderId": order_id,
                "paymentStatus": "PENDING",
                "verified": False,
                "message": "Aún no recibimos el pago en Pey. Completa la transferencia CoDi en tu banco e intenta de nuevo.",
            },
        )

    tx = txs[0]
    txn_id = str(tx.get("id") or tx.get("transactionId") or "")
    received_amount = float(tx.get("amount") or 0)
    expected_amount = float(item.get("amount", 0))
    if not txn_id or received_amount + 0.01 < expected_amount:
        return json_response(200, {"orderId": order_id, "paymentStatus": "PENDING", "verified": False})

    from botocore.exceptions import ClientError

    now = int(time.time())
    job_id = uuid.uuid4().hex[:12]
    try:
        table.put_item(
            Item={"PK": f"TXN#{txn_id}", "SK": "DEDUP", "source": "fallback", "createdAt": now, "ttl": now + 86400 * 30},
            ConditionExpression="attribute_not_exists(PK)",
        )
        table.update_item(
            Key={"PK": f"ORDER#{order_id}", "SK": "META"},
            UpdateExpression="SET paymentStatus = :paid, transactionId = :tx, jobId = :jid, jobStatus = :jst, updatedAt = :u",
            ConditionExpression="attribute_not_exists(jobId)",
            ExpressionAttributeValues={":paid": "PAID", ":tx": txn_id, ":jid": job_id, ":jst": "QUEUED", ":u": now},
        )
        station_id = item.get("stationId", "estacion-01")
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
                "s3Key": item.get("s3Key", ""),
                "copies": int(item.get("copies", 1)),
                "pages": int(item.get("pages", 1)),
                "colorMode": item.get("colorMode", "bw"),
                "duplex": bool(item.get("duplex", False)),
                "amount": Decimal(str(round(received_amount, 2))),
                "transactionId": txn_id,
                "status": "QUEUED",
                "attempts": 0,
                "createdAt": now,
                "updatedAt": now,
                "ttl": now + 86400 * 7,
            }
        )
    except ClientError:
        pass

    return _get_status(event)


def handler(event, context):
    route_key = event.get("routeKey") or ""
    raw_path = event.get("rawPath") or ""
    method = (event.get("requestContext") or {}).get("http", {}).get("method", "GET")

    if route_key == "POST /documents/upload-url" or (method == "POST" and raw_path.endswith("/documents/upload-url")):
        return _handle_upload_url(event)
    if route_key == "POST /payments/codi/qr" or (method == "POST" and raw_path.endswith("/payments/codi/qr")):
        return _create_codi_payment(event, "qr")
    if route_key == "POST /payments/codi/pn" or (method == "POST" and raw_path.endswith("/payments/codi/pn")):
        return _create_codi_payment(event, "pn")
    if method == "POST" and "/payments/verify/" in raw_path:
        return _verify_payment_fallback(event)
    if method == "POST" and "/payments/cancel/" in raw_path:
        return _cancel_payment(event)
    if method == "GET" and "/payments/status/" in raw_path:
        return _get_status(event)

    return json_response(404, {"error": "Ruta no encontrada"})
