# Imprime Libre — Estación de Impresión Autónoma con CoDi (Pey) + WooCommerce + AWS CDK

Proyecto participante en **Hackatón México 2026** (y **WordPress Bounty** de Pey).

Imprime Libre convierte cualquier tienda **WordPress + WooCommerce** en una estación física o virtual de impresión autónoma cobrando con **CoDi** (`0%` de comisión) mediante la API de **Pey** (`api.pey.mx`).

## Arquitectura (WordPress Bounty Stack)

- **Infraestructura como código:** `infra/` con **AWS CDK (Python)** que despliega toda la solución en `us-east-2` dentro de límites **Free Tier**.
- **APIs Serverless:** **AWS API Gateway (HTTP API v2)** + **AWS Lambda (Python 3.11)** en `backend/lambdas/`:
  - `payments`: generación de URL prefirmada S3 para PDFs privados y creación de cobros CoDi **QR** (`POST /codi/qr`) y **Notificación Push** (`POST /codi/pn`).
  - `webhooks`: recepción de webhooks de Pey (`POST /webhooks/pey`), verificación criptográfica **Standard Webhooks v1**, idempotencia por `transactionId` y creación atómica del trabajo de impresión + sincronización con WooCommerce.
  - `stations`: heartbeat de estaciones, reclamación atómica de trabajos (`GET /stations/{id}/next-job`) y descarga temporal autorizada del PDF.
- **Base de datos y almacenamiento:** **Amazon DynamoDB** (`ImprimeLibreData`, diseño single-table con TTL) y **Amazon S3** privado con expiración automática de documentos a 24 horas.
- **WordPress + WooCommerce:** Plugin instalable en `wordpress/plugin/imprime-libre/` compatible con **HPOS** que registra la pasarela `WC_Gateway_Imprime_Libre_Pey`, la REST API de cotización/órdenes y los shortcodes `[imprime_libre_station]` y `[imprime_libre_monitor]`.
- **Agente local Python:** `agent/agent.py` con polling HTTPS saliente hacia API Gateway (sin abrir puertos locales), soporte para impresora física (Windows/CUPS) y modo estación virtual/PDF para pruebas sin hardware.

## Estructura del repositorio

```text
infra/       -> App y Stack de AWS CDK (Python)
backend/     -> Lambdas Python y cliente Pey / Standard Webhooks
wordpress/   -> Plugin WooCommerce `imprime-libre` + Docker Compose local
agent/       -> Agente local Python de impresión
tests/       -> Pruebas unitarias
```

## Requisitos previos

1. Python 3.11+, Node.js 22+, `aws-cdk` (`npm install -g aws-cdk`), AWS CLI v2 y Docker (para pruebas locales de WordPress).
2. Credenciales configuradas en AWS CLI (`aws configure`) y archivo `.env` basado en `.env.example` (nunca subir `.env`).

## Pruebas rápidas

```powershell
# 1. Ejecutar pruebas unitarias del backend y agente
python -m unittest discover -s tests -v

# 2. Probar WordPress + WooCommerce en local con Docker
cd wordpress/docker
docker compose up -d
```

## Despliegue en AWS con CDK

```powershell
cd infra
pip install -r requirements.txt
cdk bootstrap
cdk deploy
```

Al finalizar `cdk deploy`:
1. Copia el `WebhookUrl` de salida y regístralo en `portal.pey.mx` → **Desarrollador** → engrane de tu API Key → **Crear Webhook**.
2. Guarda el secreto `whsec_...` en `.env` (`PEY_WEBHOOK_SECRET`) y actualiza las variables de entorno / re-despliega.
3. Configura `AWS API Gateway URL` e `IMPRIME_LIBRE_INTERNAL_SECRET` en el panel **Imprime Libre** dentro de `wp-admin`.

## Declaración de componentes previos y de terceros (Sección 9)

- **WordPress** (GPLv2+) y **WooCommerce** (GPLv3+) utilizados como plataforma CMS y motor de órdenes/pasarela.
- **QRCode.js** (MIT) vía CDN para renderizado de códigos QR CoDi en el navegador.
- **AWS CDK / boto3** para provisión de infraestructura y acceso a DynamoDB/S3.
- **API de Pey** (`api.pey.mx`) para generación y notificación de cobros CoDi.
- Todo el plugin `imprime-libre`, las funciones Lambda en Python, el stack de CDK y el agente local fueron desarrollados desde cero para Hackatón México 2026.
