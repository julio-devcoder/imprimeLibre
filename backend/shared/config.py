import hmac
import json
import os
from typing import Any, Dict, Optional

import boto3


def get_env(name: str, default: str = "") -> str:
    return os.environ.get(name, default).strip()


def get_dynamodb_table():
    table_name = get_env("TABLE_NAME", "ImprimeLibreData")
    dynamodb = boto3.resource("dynamodb")
    return dynamodb.Table(table_name)


def get_s3_client():
    return boto3.client("s3")


def json_response(status_code: int, body: Dict[str, Any]) -> Dict[str, Any]:
    return {
        "statusCode": status_code,
        "headers": {
            "Content-Type": "application/json",
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Headers": "Content-Type,Authorization,X-Internal-Secret,X-Station-Token",
        },
        "body": json.dumps(body, ensure_ascii=False, default=str),
    }


def parse_json_body(event: Dict[str, Any]) -> Dict[str, Any]:
    raw = event.get("body") or "{}"
    if event.get("isBase64Encoded"):
        import base64
        raw = base64.b64decode(raw).decode("utf-8")
    return json.loads(raw)


def get_header(event: Dict[str, Any], name: str) -> Optional[str]:
    headers = event.get("headers") or {}
    target = name.lower()
    for k, v in headers.items():
        if k.lower() == target:
            return v
    return None


def verify_internal_secret(event: Dict[str, Any]) -> bool:
    expected = get_env("INTERNAL_SECRET")
    if not expected:
        return True
    provided = get_header(event, "x-internal-secret") or ""
    return hmac.compare_digest(expected, provided)


def verify_station_token(event: Dict[str, Any]) -> bool:
    expected = get_env("STATION_TOKEN")
    if not expected:
        return True
    provided = get_header(event, "x-station-token") or ""
    return hmac.compare_digest(expected, provided)
