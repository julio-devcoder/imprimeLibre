import time
from typing import Any, Dict

from boto3.dynamodb.conditions import Key
from botocore.exceptions import ClientError

from shared.config import (
    get_dynamodb_table,
    get_env,
    get_s3_client,
    json_response,
    parse_json_body,
    verify_station_token,
)


def _list_stations() -> Dict[str, Any]:
    table = get_dynamodb_table()
    res = table.query(
        IndexName="GSI1",
        KeyConditionExpression=Key("GSI1PK").eq("STATIONS"),
    )
    now = int(time.time())
    stations = []
    for item in res.get("Items") or []:
        last_seen = int(item.get("lastSeen", 0))
        stations.append(
            {
                "stationId": item.get("stationId"),
                "name": item.get("name", item.get("stationId")),
                "printerName": item.get("printerName", ""),
                "mode": item.get("mode", "spooler"),
                "online": (now - last_seen) <= 45,
                "lastSeen": last_seen,
            }
        )
    return json_response(200, {"stations": stations})


def _heartbeat(event: Dict[str, Any], station_id: str) -> Dict[str, Any]:
    if not verify_station_token(event):
        return json_response(401, {"error": "Station token inválido"})
    body = parse_json_body(event)
    now = int(time.time())
    table = get_dynamodb_table()
    table.put_item(
        Item={
            "PK": f"STATION#{station_id}",
            "SK": "META",
            "GSI1PK": "STATIONS",
            "GSI1SK": station_id,
            "stationId": station_id,
            "name": str(body.get("name") or station_id),
            "printerName": str(body.get("printerName") or "Microsoft Print to PDF"),
            "mode": str(body.get("mode") or "spooler"),
            "lastSeen": now,
            "ttl": now + 86400 * 7,
        }
    )
    return json_response(200, {"ok": True, "stationId": station_id, "lastSeen": now})


def _next_job(event: Dict[str, Any], station_id: str) -> Dict[str, Any]:
    if not verify_station_token(event):
        return json_response(401, {"error": "Station token inválido"})

    table = get_dynamodb_table()
    res = table.query(
        IndexName="GSI1",
        KeyConditionExpression=Key("GSI1PK").eq(f"STATION#{station_id}#QUEUED"),
        ScanIndexForward=True,
        Limit=5,
    )
    now = int(time.time())
    for candidate in res.get("Items") or []:
        try:
            table.update_item(
                Key={"PK": candidate["PK"], "SK": "META"},
                UpdateExpression="SET #st = :claimed, GSI1PK = :new_gsi, claimedAt = :u, updatedAt = :u ADD attempts :one",
                ConditionExpression="#st = :queued",
                ExpressionAttributeNames={"#st": "status"},
                ExpressionAttributeValues={
                    ":claimed": "CLAIMED",
                    ":queued": "QUEUED",
                    ":new_gsi": f"STATION#{station_id}#CLAIMED",
                    ":u": now,
                    ":one": 1,
                },
            )
            return json_response(
                200,
                {
                    "job": {
                        "jobId": candidate["jobId"],
                        "orderId": candidate["orderId"],
                        "stationId": candidate["stationId"],
                        "s3Key": candidate.get("s3Key", ""),
                        "copies": int(candidate.get("copies", 1)),
                        "pages": int(candidate.get("pages", 1)),
                        "colorMode": candidate.get("colorMode", "bw"),
                        "duplex": bool(candidate.get("duplex", False)),
                    }
                },
            )
        except ClientError as e:
            if e.response["Error"]["Code"] == "ConditionalCheckFailedException":
                continue
            raise

    return json_response(200, {"job": None})


def _job_document(event: Dict[str, Any], job_id: str) -> Dict[str, Any]:
    if not verify_station_token(event):
        return json_response(401, {"error": "Station token inválido"})
    table = get_dynamodb_table()
    res = table.get_item(Key={"PK": f"JOB#{job_id}", "SK": "META"})
    job = res.get("Item")
    if not job:
        return json_response(404, {"error": "Trabajo no encontrado"})
    if job.get("status") not in ("CLAIMED", "PRINTING"):
        return json_response(403, {"error": "Trabajo no autorizado para descarga"})
    s3_key = job.get("s3Key")
    if not s3_key:
        return json_response(404, {"error": "El trabajo no tiene PDF asociado"})

    s3 = get_s3_client()
    url = s3.generate_presigned_url(
        "get_object",
        Params={"Bucket": get_env("DOCS_BUCKET"), "Key": s3_key},
        ExpiresIn=120,
    )
    return json_response(200, {"jobId": job_id, "downloadUrl": url, "expiresIn": 120})


def _job_status(event: Dict[str, Any], job_id: str) -> Dict[str, Any]:
    if not verify_station_token(event):
        return json_response(401, {"error": "Station token inválido"})
    body = parse_json_body(event)
    new_status = str(body.get("status") or "").upper()
    if new_status not in ("PRINTING", "SENT_TO_SPOOLER", "COMPLETED", "ERROR"):
        return json_response(400, {"error": "Estado inválido"})

    now = int(time.time())
    table = get_dynamodb_table()
    res = table.get_item(Key={"PK": f"JOB#{job_id}", "SK": "META"})
    job = res.get("Item")
    if not job:
        return json_response(404, {"error": "Trabajo no encontrado"})

    file_deleted = False
    if new_status == "COMPLETED" and job.get("s3Key"):
        bucket = get_env("DOCS_BUCKET")
        if bucket:
            try:
                get_s3_client().delete_object(Bucket=bucket, Key=job["s3Key"])
                file_deleted = True
            except Exception as e:
                print(f"Aviso borrando S3 {job.get('s3Key')}: {e}")

    station_id = job.get("stationId", "estacion-01")
    table.update_item(
        Key={"PK": f"JOB#{job_id}", "SK": "META"},
        UpdateExpression="SET #st = :st, GSI1PK = :gsi, detail = :det, fileDeleted = :fd, updatedAt = :u",
        ExpressionAttributeNames={"#st": "status"},
        ExpressionAttributeValues={
            ":st": new_status,
            ":gsi": f"STATION#{station_id}#{new_status}",
            ":det": str(body.get("detail") or "")[:300],
            ":fd": file_deleted,
            ":u": now,
        },
    )
    order_id = job.get("orderId")
    if order_id:
        table.update_item(
            Key={"PK": f"ORDER#{order_id}", "SK": "META"},
            UpdateExpression="SET jobStatus = :st, updatedAt = :u",
            ExpressionAttributeValues={":st": new_status, ":u": now},
        )

    return json_response(200, {"ok": True, "jobId": job_id, "status": new_status, "fileDeleted": file_deleted})


def _station_jobs(station_id: str) -> Dict[str, Any]:
    table = get_dynamodb_table()
    jobs = []
    for st in ("QUEUED", "CLAIMED", "PRINTING", "SENT_TO_SPOOLER", "COMPLETED", "ERROR"):
        res = table.query(
            IndexName="GSI1",
            KeyConditionExpression=Key("GSI1PK").eq(f"STATION#{station_id}#{st}"),
            ScanIndexForward=False,
            Limit=10,
        )
        for item in res.get("Items") or []:
            jobs.append(
                {
                    "jobId": item.get("jobId"),
                    "orderId": item.get("orderId"),
                    "status": item.get("status"),
                    "pages": int(item.get("pages", 1)),
                    "copies": int(item.get("copies", 1)),
                    "colorMode": item.get("colorMode", "bw"),
                    "duplex": bool(item.get("duplex", False)),
                    "amount": float(item.get("amount", 0)),
                    "transactionId": item.get("transactionId"),
                    "detail": item.get("detail", ""),
                    "updatedAt": int(item.get("updatedAt", 0)),
                }
            )
    jobs.sort(key=lambda j: j["updatedAt"], reverse=True)
    return json_response(200, {"stationId": station_id, "jobs": jobs[:20]})


def handler(event, context):
    raw_path = event.get("rawPath") or ""
    method = (event.get("requestContext") or {}).get("http", {}).get("method", "GET")
    path_params = event.get("pathParameters") or {}

    if method == "GET" and raw_path == "/stations":
        return _list_stations()
    if method == "GET" and "/jobs" in raw_path and "/stations/" in raw_path:
        return _station_jobs(str(path_params.get("station_id") or ""))
    if method == "POST" and "/heartbeat" in raw_path:
        return _heartbeat(event, str(path_params.get("station_id") or ""))
    if method == "GET" and "/next-job" in raw_path:
        return _next_job(event, str(path_params.get("station_id") or ""))
    if method == "GET" and "/document" in raw_path:
        return _job_document(event, str(path_params.get("job_id") or ""))
    if method == "POST" and "/status" in raw_path:
        return _job_status(event, str(path_params.get("job_id") or ""))

    return json_response(404, {"error": "Ruta de estación no encontrada"})
