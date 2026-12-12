import time
from shared.config import get_env, json_response


def handler(event, context):
    return json_response(
        200,
        {
            "ok": True,
            "service": "imprime-libre-api",
            "timestamp": int(time.time()),
            "peyConfigured": bool(get_env("PEY_API_KEY")),
            "webhookSecretConfigured": bool(get_env("PEY_WEBHOOK_SECRET")),
        },
    )
