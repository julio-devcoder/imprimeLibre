# Imprime Libre — Plan de Ruta y Dirección (Hackatón México 2026)

> **Meta:** Competir por el **WordPress Bounty ($60,000 MXN + 12 meses Plan MAX)** y la **Competencia General** en [Hackatón México 2026](https://hackatonmexico.com/), manteniendo el gasto en AWS en **$0.00 USD** (Free Tier).  
> **Cierre oficial de postulación y entrega:** **15 de diciembre de 2026, 23:59 h (CDMX, UTC−6)**.  
> **Anuncio de resultados:** **19 de diciembre de 2026**.

---

## 1. Reglas y Requisitos Clave Verificados
- **Stack obligatorio para WordPress Bounty (`pey.build/prizes`):**
  - **Infraestructura:** AWS CDK (`infra/`) — todo el proyecto desplegado con CDK.
  - **APIs:** AWS Lambda (Python) + API Gateway.
  - **Base de datos:** Amazon DynamoDB.
  - **CMS / E-commerce:** WordPress + WooCommerce (plugin `imprime-libre`, compatible con HPOS).
- **Ambiente productivo de Pey (`docs.pey.mx`):**
  - No existe sandbox; las pruebas reales se hacen directo en `https://api.pey.mx` con montos de **$0.01 MXN** usando `Cuenta Pruebas Pey` (CLABE `012180015826225713`).
  - Una API key solo permite **un** endpoint de webhook (firmado con *Standard Webhooks v1*).
  - Un QR CoDi puede pagarse más de una vez mientras no expire, por lo que es obligatoria la **idempotencia por `transactionId`** en DynamoDB.
- **Propiedad Intelectual del Bounty (Sección 15):**
  - Al participar como un solo proyecto unificado para el bounty, ganar y aceptar el bounty implica ceder los derechos patrimoniales del entregable del bounty a Pey.
- **Entregables obligatorios en `pey.build` (Sección 10):**
  - Nombre y descripción (≤ 500 palabras) explicando explícitamente cómo usa la API de Pey.
  - **Demo Pública** accesible sin invitación (con credenciales de prueba si hay login).
  - **Video demo de máximo 3 minutos** mostrando el flujo real completo: cobro CoDi → verificación → acción de impresión.
  - Declaración de componentes previos/terceros (WordPress, WooCommerce, QRCode.js, AWS CDK, API de Pey).
  - Instrucciones de prueba (≤ 1,000 palabras) y lista final de integrantes.
  - Si el repositorio es privado, dar acceso de lectura a `github.com/pey-review`.
  - **Importante:** Indicar explícitamente en los comentarios de la postulación que se participa en el **WordPress Bounty**.

---

## 2. Arquitectura y Flujo del Producto

```text
[Celular / Navegador]
   │  1. Escanea QR fijo o entra a /estacion-impresion/
   │  2. Sube PDF directo a S3 privado (URL prefirmada)
   ▼
[WordPress + WooCommerce (EC2 t3.micro Free Tier + CloudFront HTTPS $0)]
   │  3. Plugin `imprime-libre` calcula precio y crea Orden WooCommerce (MXN)
   │  4. Solicita cobro CoDi (Push /codi/pn o QR /codi/qr) vía AWS API Gateway
   ▼
[AWS API Gateway + Lambdas Python + DynamoDB]
   │  5. Pey envía Webhook (Standard Webhooks v1) al completarse el pago
   │  6. Lambda valida firma, deduplica por transactionId, marca Orden pagada
   │     y encola 1 trabajo de impresión (status=QUEUED)
   ▼
[Agente Local Python (agent/agent.py)]
   │  7. Polling HTTPS saliente reclama el trabajo atómicamente (CLAIMED)
   │  8. Descarga PDF autorizado (URL prefirmada 120s), valida %PDF-
   │  9. Imprime en impresora física (Windows/CUPS) o Estación Virtual (agent/printed/)
   └─ 10. Reporta COMPLETED → se refleja en vivo en la web y /monitor-estacion/
```

---

## 3. Pantallas y Experiencia de Usuario
1. **Estación Móvil (`/estacion-impresion/`, portada principal):**
   - Indicador en vivo de estación (`● En línea` / `○ En espera`).
   - Carga de PDF, copias, B/N o Color, cotización en MXN (con soporte para tarifa demo de `$0.01 MXN`).
   - Elección entre **Notificación Push CoDi** (celular a 10 dígitos, ideal desde el mismo teléfono) y **QR CoDi**.
   - Estado en tiempo real de pago + trabajo de impresión.
2. **Monitor de Estación en Vivo (`/monitor-estacion/`):**
   - Muestra el **QR fijo de la estación** apuntando a `/estacion-impresion/?station=estacion-01`.
   - Muestra la cola y estado de estaciones/trabajos en tiempo real (pieza clave en la demo web si no hay impresora física conectada).
3. **Panel Administrativo (`wp-admin` → Imprime Libre + WooCommerce):**
   - Configuración de `AWS API Gateway URL`, `Internal Secret`, ID de estación y tarifas.
   - Historial de órdenes WooCommerce pagadas con CoDi y metadatos de impresión.

---

## 4. Estado Actual vs Pendientes

### Ya completado (Base funcional)
- [x] Cuenta AWS creada (`998106020802`, `us-east-2`) en plan gratuito (`$0.00 USD`).
- [x] Cuenta CoDi de pruebas en `portal.pey.mx` + `PEY_API_KEY` validada con `POST /codi/qr` (`HTTP 201`).
- [x] `.gitignore`, `.env.example`, `.env` (con `PEY_API_KEY` y tokens internos generados).
- [x] `aws-cdk` (`2.1150.0`) y `AWS CLI` (`2.43.7`) instalados localmente.
- [x] Base de código completa (`infra/`, `backend/`, `wordpress/`, `agent/`, `tests/`) con **4/4 pruebas unitarias pasando**.

### Pendiente de configuración (usuario / conjunta)
- [ ] Crear usuario IAM en AWS Console y correr `aws configure` (`us-east-2`).
- [ ] Activar alerta gratuita **Zero spend budget** en AWS Billing (`$0.01 USD`).
- [ ] Ejecutar `cdk bootstrap` y `cdk deploy`.
- [ ] Registrar `WebhookUrl` de salida en `portal.pey.mx` y guardar `PEY_WEBHOOK_SECRET` (`whsec_...`) en `.env` y Lambdas.
- [ ] Crear proyecto en `pey.build` indicando participación en **WordPress Bounty**.

### Mejoras técnicas pendientes en código
1. **CloudFront HTTPS gratis ($0)** en `infra/imprime_libre_stack.py` delante de EC2 `t3.micro` (para tener URL `https://...cloudfront.net` sin comprar dominio).
2. **Despliegue automático de WordPress en EC2** (subida/arranque de `docker compose` + `setup-wp.sh` vía CDK/script).
3. **Conteo y validación real de páginas PDF en servidor** (desde Lambda leyendo el objeto en S3 antes de cobrar).
4. **Completar `/monitor-estacion/`** con generación del QR fijo de estación y tabla en vivo de trabajos recientes desde DynamoDB (`GET /stations/{id}/jobs`).
5. **Consulta de respaldo a Pey (`GET /transaction/codi/qr/{id}`)** para botón *"Verificar pago"* en caso de demora del webhook.
6. **Portada automática en WordPress** apuntando a `/estacion-impresion/`.

---

## 5. Cronograma de Ejecución (11 – 15 de diciembre)

| Fecha | Hito | Entregable / Verificación |
| --- | --- | --- |
| **Vie 11 dic** | Mejoras técnicas #1–#6 + prueba local Docker | WordPress + WooCommerce + plugin corriendo en local |
| **Sáb 12 dic** | `aws configure` + `cdk deploy` + Webhook Pey | 1er cobro real de `$0.01 MXN` confirmado vía webhook hasta `agent.py` |
| **Dom 13 dic** | Pruebas de fallos, seguridad, UX móvil y control `$0` | Validar duplicados, PDF inválido, estación offline y `$0.00` en AWS |
| **Lun 14 dic** | Video demo (≤ 3 min) + README + prueba en incógnito | *(Ideal: conseguir 15 min acceso a impresora física para la toma real; si no, Monitor en Vivo + Spooler real sin simular papel)* |
| **Mar 15 dic** | Entrega temprana en `pey.build` (antes de 23:59 h) | Verificar enlaces públicos, repo (`pey-review` si es privado) y mención al **WordPress Bounty** |
