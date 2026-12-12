#!/usr/bin/env python3
import os
import aws_cdk as cdk
from imprime_libre_stack import ImprimeLibreStack


def load_dotenv_if_present(path: str) -> None:
    if not os.path.exists(path):
        return
    with open(path, encoding="utf-8") as f:
        for line in f:
            line = line.strip()
            if not line or line.startswith("#") or "=" not in line:
                continue
            k, v = line.split("=", 1)
            k, v = k.strip(), v.strip()
            if k and k not in os.environ and v:
                os.environ[k] = v


root_dir = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
load_dotenv_if_present(os.path.join(root_dir, ".env"))

app = cdk.App()

account = os.environ.get("AWS_ACCOUNT_ID") or os.environ.get("CDK_DEFAULT_ACCOUNT")
region = os.environ.get("AWS_REGION") or os.environ.get("CDK_DEFAULT_REGION") or "us-east-2"

ImprimeLibreStack(
    app,
    "ImprimeLibreStack",
    env=cdk.Environment(account=account, region=region),
    description="Imprime Libre - WordPress/WooCommerce + Pey CoDi + Serverless Print Queue (Hackaton Mexico 2026)",
)

app.synth()
