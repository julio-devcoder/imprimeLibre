# Imprime Libre — Estación de Impresión Autónoma con CoDi (Pey) + WooCommerce + AWS CDK

Proyecto participante en **Hackatón México 2026** y en el **WordPress Bounty** de Pey (`v2.1.1`).

**Imprime Libre** convierte cualquier tienda **WordPress + WooCommerce** en una estación física o virtual de impresión autónoma cobrando con **CoDi** (`0%` de comisión) mediante la API de **Pey** (`api.pey.mx`).

## Enlaces en Producción y Repositorio

- **Kiosco Público (Estación de Impresión):** https://d1f33zt0ywr3uo.cloudfront.net/
- **Monitor de Estación en Vivo (Cola y QR fijo):** https://d1f33zt0ywr3uo.cloudfront.net/monitor-estacion/
- **Repositorio Oficial:** https://github.com/julio-devcoder/imprimeLibre
- **Agente 24/7:** La estación `estacion-01` opera de forma continua en modo virtual (`● En línea`) para evaluación del jurado sin requerir hardware local encendido.

---

## Funcionalidades Principales (`v2.1.1`)

- **Soporte Multi-formato en Cliente:** Carga de documentos **PDF**, **DOCX** (`mammoth.js`) y **TXT**, convertidos a PDF Letter en el navegador mediante `pdf-lib` antes de subirse al almacenamiento privado.
- **Estudio de Imágenes para Kiosco:** Carga múltiple de fotografías/imágenes (`JPG`, `PNG`, `WEBP`), composición de **1, 2, 4 o 6 imágenes por hoja**, rotación de `90°`, orientación vertical/horizontal, ajuste `contain`/`cover`, accesos rápidos (`2 en 1`, `4 Fotos`) y vista previa en tiempo real **Blanco y Negro ↔ Full Color**.
- **Impresión Una cara / Doble cara (Dúplex):** Configurado de extremo a extremo desde el kiosco y metadatos WooCommerce hasta DynamoDB y `agent/agent.py` (incluyendo parámetro CUPS `sides=two-sided-long-edge`).
- **Pagos CoDi Reales sin Comisión (`0%`) vía Pey:**
  - **Código QR CoDi** (`POST /codi/qr`) para escanear desde cualquier app bancaria en México.
  - **Notificación Push CoDi** (`POST /codi/pn`) al celular registrado en CoDi.
  - Verificación criptográfica **Standard Webhooks v1** + consulta de respaldo (`Ya pagué, verificar ahora`) + idempotencia atómica por `transactionId`.
- **Privacidad y Limpieza Automática:** Subida directa mediante URL prefirmada a **S3 privado** y borrado automático del documento tras completar la impresión (y ciclo de vida de 24 h).

---

## Arquitectura (WordPress Bounty Stack)

```mermaid
flowchart LR
    U[Celular / Navegador] -->|1. Sube PDF/DOCX/Estudio| S3[(S3 Privado 24h)]
    U -->|2. Cotiza y Paga CoDi| WP[WordPress + WooCommerce HPOS<br/>EC2 t3.micro + CloudFront HTTPS]
    WP -->|3. POST /codi/qr o /codi/pn| APIGW[API Gateway HTTP v2<br/>+ 4 Lambdas Python]
    APIGW -->|4. Solicita cobro| PEY[API de Pey CoDi]
    PEY -->|5. Standard Webhooks v1| APIGW
    APIGW <-->|Idempotencia y Cola Atómica| DDB[(Amazon DynamoDB)]
    APIGW -->|Sync Orden Pagada| WP
    AG[Agente Python 24/7] -->|6. Polling HTTPS + Descarga| APIGW
    AG -->|7. Impresión Física / Virtual| PRN[Impresora / Monitor en Vivo]
```

- **Infraestructura como código (`infra/`):** **AWS CDK (Python)** desplegado en `us-east-2` dentro de límites **Free Tier** con EC2 `t3.micro`, CloudFront HTTPS, API Gateway HTTP v2, Lambda, DynamoDB y S3.
- **APIs Serverless (`backend/lambdas/`):**
  - `payments`: URL prefirmada S3, creación de cobros CoDi **QR** y **Push**, expiración de órdenes pendientes y verificación de respaldo contra Pey.
  - `webhooks`: verificación **Standard Webhooks v1**, validación de importe/orden, idempotencia por `transactionId`, creación atómica del trabajo de impresión y sincronización de la orden WooCommerce.
  - `stations`: heartbeat de estaciones, reclamación atómica de trabajos (`GET /stations/{id}/next-job`), descarga temporal autorizada y borrado en S3 al completar.
- **Base de datos y almacenamiento:** **Amazon DynamoDB** (`ImprimeLibreData`, single-table con TTL) y **Amazon S3** privado con bloqueo de acceso público.
- **WordPress + WooCommerce (`wordpress/plugin/imprime-libre/`):** Plugin instalable compatible con **HPOS** que registra la pasarela reutilizable `WC_Gateway_Imprime_Libre_Pey` (funcional tanto en el kiosco como en cualquier checkout estándar de WooCommerce con QR CoDi, polling en vivo y verificación de respaldo), la REST API de cotización/órdenes y los shortcodes `[imprime_libre_station]` y `[imprime_libre_monitor]`.
- **Agente de Impresión Python (`agent/agent.py`):** Polling HTTPS saliente (sin abrir puertos locales), soporte para impresora física (Windows/CUPS) y modo estación virtual (`systemd` 24/7 en EC2 para la demo pública).

---

## Instrucciones de Prueba para el Jurado (Flujo Completo en Vivo)

1. **Verificar estación en línea:**
   - Abre la demo pública https://d1f33zt0ywr3uo.cloudfront.net/ y confirma en la cabecera el indicador `estacion-01 ● En línea`.
   - Opcionalmente abre en otra pestaña https://d1f33zt0ywr3uo.cloudfront.net/monitor-estacion/ para observar el QR fijo de la estación y el historial de trabajos completados en tiempo real.
2. **Subir documento o usar el Estudio de Imágenes:**
   - En la pestaña **Documentos**, sube un `PDF`, `DOCX` o `TXT` (puedes usar `docs/prueba-imprime-libre.pdf` de 1 página).
   - O cambia a la pestaña **Estudio de Imágenes**, sube 1 o más fotos (`JPG`/`PNG`/`WEBP`), prueba el botón `2 en 1` o `4 Fotos`, rota una imagen y alterna **Blanco y Negro ↔ Full Color** para ver la previsualización de hoja.
3. **Configurar impresión y tarifa de prueba (`$0.01 MXN`):**
   - El sistema detecta las páginas reales y calcula el importe en MXN (`$0.01 MXN` por página B/N para pruebas en producción sin tarifa mínima de comisión).
   - Selecciona **Una cara** o **Doble cara**, número de copias y método CoDi (**Código QR CoDi** o **Push CoDi** a 10 dígitos).
4. **Generar orden WooCommerce y pagar con CoDi real:**
   - Haz clic en **Generar orden WooCommerce y cobrar con CoDi**.
   - El plugin crea una orden WooCommerce pendiente, sube el PDF al bucket privado S3 y solicita a Pey un cobro CoDi real mostrando el **QR CoDi** y el número de referencia.
   - Escanea el QR desde tu aplicación bancaria mexicana compatible con CoDi y autoriza el pago de `$0.01 MXN` (o usa el botón **Ya pagué, verificar ahora** si deseas forzar una consulta inmediata).
5. **Confirmación automática e impresión:**
   - Al recibir el webhook firmado de Pey, AWS valida la firma criptográfica, marca la orden WooCommerce como **Completada**, encola el trabajo con idempotencia y el agente virtual `estacion-01` descarga el PDF, lo procesa y borra el archivo de S3.
   - La pantalla cambia en vivo a **`✓ Pago confirmado e impresión completada (COMPLETED)`** y el trabajo aparece en `/monitor-estacion/` con su `transactionId`.
6. **Pruebas rápidas de robustez (opcional):**
   - **Pago no realizado:** Al presionar **Ya pagué, verificar ahora** sin pagar, el sistema responde con aviso claro y mantiene la orden pendiente sin liberar la impresión.
   - **Ejecutar pruebas unitarias locales** (validación de PDF inválido, firma Standard Webhooks expirada/manipulada, webhook duplicado idempotente, cancelación y modo dúplex):
     ```powershell
     python -m unittest discover -s tests -v
     ```

---

## Estructura del Repositorio

```text
infra/       -> App y Stack de AWS CDK (Python)
backend/     -> Lambdas Python y cliente Pey / Standard Webhooks
wordpress/   -> Plugin WooCommerce `imprime-libre` v2.1.0 + Docker Compose
agent/       -> Agente Python de impresión (física Windows/CUPS y virtual 24/7)
docs/        -> Logo y documento PDF de prueba (`prueba-imprime-libre.pdf`)
tests/       -> Suite de 12 pruebas unitarias
```

---

## Despliegue Propio desde Cero (AWS CDK + `.env`)

1. Copia `.env.example` a `.env` y llena `PEY_API_KEY`, `PEY_WEBHOOK_SECRET`, `IMPRIME_LIBRE_INTERNAL_SECRET` y `STATION_TOKEN` (nunca subas `.env` al repositorio).
2. Ejecuta pruebas unitarias: `python -m unittest discover -s tests -v`.
3. Despliega infraestructura en `us-east-2`:
   ```powershell
   cd infra
   pip install -r requirements.txt
   cdk bootstrap
   cdk deploy
   ```
4. Copia `WebhookUrl` de salida y regístrala en `portal.pey.mx` → **Desarrollador** → engrane de tu API Key → **Crear Webhook**, guardando el secreto `whsec_...` en `.env` (`PEY_WEBHOOK_SECRET`).

---

## Declaración de Componentes Previos y de Terceros (Sección 9)

- **WordPress** (`GPLv2+`) y **WooCommerce** (`GPLv3+`) utilizados como CMS, administración y motor transaccional de órdenes y pasarela de pago (con compatibilidad HPOS).
- **QRCode.js** (`MIT`) vía CDN para renderizado de códigos QR CoDi y QR fijo de estación en el navegador.
- **PDF.js** (`Apache-2.0`) para renderizado seguro y conteo real de páginas PDF en cliente.
- **pdf-lib** (`MIT`) para compilación en navegador de documentos `DOCX`/`TXT` y láminas del Estudio de Imágenes a PDF estándar Letter.
- **mammoth.js** (`BSD-2-Clause`) para extracción de texto de archivos `.docx` en el navegador.
- **AWS CDK / boto3** para provisión declarativa de infraestructura serverless y acceso a DynamoDB/S3.
- **API de Pey** (`api.pey.mx`) para generación de cobros CoDi (QR y Push) y envío de notificaciones *Standard Webhooks v1*.
- El plugin `imprime-libre`, su pasarela WooCommerce, las funciones Lambda en Python, el stack de AWS CDK, el Estudio de Imágenes y el agente de impresión fueron desarrollados para **Hackatón México 2026**.
