# Imprime Libre — Contexto maestro para el agente de desarrollo

## 1. Contexto y objetivo
Proyecto para Hackatón México 2026 (Pey), orientado al bounty de WordPress. El equipo también desarrolla Ruta Cero y Encore, pero este documento se limita a Imprime Libre. El objetivo es competir por el premio, no únicamente entregar una integración mínima. Fecha de planificación: 10 de diciembre de 2026. Fecha límite reportada en conversaciones previas: 15 de diciembre; premio WordPress reportado: $60,000 MXN. **Verificar ambos datos y las condiciones vigentes antes de implementar.**

Fuentes que el agente debe consultar primero:
- https://pey.build/
- https://pey.build/faq
- https://developer.woocommerce.com/docs/
- https://developer.wordpress.org/

Localizar reglamento, documentación API, términos del bounty y documentación MCP oficial aplicable a las versiones instaladas. Registrar enlaces, requisitos textuales, fecha y evidencias. No asumir que sandbox sustituye producción, que WooCommerce por sí solo satisface el bounty, ni que se permiten múltiples entregas. El usuario ya indicó que dispone de claves API de Pey; no incluirlas en repositorios, videos ni archivos de contexto.

## 2. Concepto
Imprime Libre convierte una tienda WordPress/WooCommerce en una estación física de impresión autónoma. Una persona puede imprimir sin efectivo, terminal bancaria ni empleado presente. Público inicial: estudiantes, universidades, papelerías y espacios compartidos. Ejemplo: una papelería podría habilitar una estación de autoservicio, incluso fuera de su horario habitual, siempre que el acceso físico sea viable y autorizado.

El pago no es accesorio: autoriza la ejecución de un servicio físico. WooCommerce gestiona el comercio, Pey permite cobrar mediante CoDi, y un agente local ejecuta la impresión. No se requiere una app bancaria nueva: el cliente usa una institución compatible con CoDi.

## 3. Experiencia principal
1. El usuario escanea el QR fijo de una estación (URL, no QR de pago).
2. Abre una interfaz móvil, sube un PDF y elige copias, color o blanco y negro, tamaño y páginas.
3. El servidor valida el documento, cuenta páginas y calcula el precio con reglas configuradas por el negocio.
4. WooCommerce crea una orden pendiente, vinculada al documento y estación.
5. El plugin solicita a Pey un cobro CoDi con importe y referencia de orden.
6. El cliente autoriza el pago desde su app bancaria compatible. Prever alternativa documentada para el caso de usar el mismo teléfono donde se muestra el QR; no inventar mecanismos de deep link o solicitudes push.
7. El servidor verifica la confirmación auténtica del pago, importe y referencia mediante los mecanismos documentados por Pey.
8. WooCommerce registra el pago y se crea un trabajo de impresión de forma idempotente.
9. El agente local reclama el trabajo, descarga el PDF autorizado y lo envía a la impresora.
10. La interfaz muestra el estado y el comercio conserva un historial de ventas y trabajos. El archivo se elimina según una política de retención breve.

Ejemplo de demo: PDF de tres páginas, dos copias, blanco y negro, tarifa ilustrativa de $2 por página impresa: total $12 MXN. Los precios son configurables, no tarifas reales verificadas.

## 4. Papel de WordPress y WooCommerce
WordPress aloja la experiencia web, configuración y panel administrativo. WooCommerce es el motor transaccional, no un elemento decorativo: productos/servicios, precios, órdenes, referencias de pago, estados, historial y reportes. Implementar un plugin instalable propio, provisionalmente `imprime-libre`, que gestione estaciones, documentos, cotizaciones y trabajos, e integre Pey mediante una pasarela compatible con WooCommerce. Usar APIs CRUD de WooCommerce, verificar compatibilidad HPOS y checkout elegido. No modificar el núcleo. Evaluar si el bounty exige un plugin genérico reutilizable de pagos CoDi; si es así, separar la pasarela de la extensión de impresión.

## 5. Arquitectura propuesta (decisiones técnicas iniciales, ajustables)
```mermaid
flowchart TD
 U[Cliente móvil] --> W[WordPress / WooCommerce]
 W --> P[Plugin Imprime Libre]
 P --> API[API Pey / CoDi]
 API --> V[Verificación de pago]
 V --> W
 V --> Q[Cola persistente de impresión]
 Q --> A[Agente local Python]
 A --> I[Impresora física]
 A --> Q
 M[Agente IA opcional vía MCP] --> P
```
- WordPress + WooCommerce + PHP para backend y plugin.
- Interfaz responsive, HTML/CSS/JS o tecnología compatible con WordPress.
- Agente local Python en Windows, Linux o Raspberry Pi, según impresora disponible. Windows: evaluar controlador y método de impresión PDF fiable; Linux: CUPS. No asumir que enviar PDF crudo funciona con cualquier impresora.
- Comunicación saliente HTTPS desde agente local, mediante polling autenticado para evitar abrir puertos en la red de la impresora.
- Docker o instalación local para desarrollo; demo pública según exigencias del concurso. WordPress, WooCommerce y el agente local deben estar operativos antes de la demo.

## 6. Datos y estados
Entidades: estación (ID, nombre, capacidades, disponibilidad, última conexión); documento (ID opaco, hash, páginas, ubicación privada, expiración); orden WooCommerce (importe MXN, referencia, estación, opciones); pago (ID proveedor, estado, importe); trabajo (ID, order_id, estado, intentos, timestamps, identificador de spooler).

Estados de pago: pendiente, confirmado, expirado, fallido (mapear a estados reales del proveedor). Estados de trabajo: en espera de pago, en cola, reclamado, enviado a impresora, completado si existe confirmación fiable, error, revisión manual. No equiparar aceptación del spooler con impresión física confirmada. Una orden pagada no equivale necesariamente a una impresión completada.

Endpoints internos sugeridos (no son endpoints de Pey): cotizar, crear orden, consultar estado, recibir notificación de pago si está soportada, reclamar trabajo, descargar documento autorizado, reportar estado. Definir contratos y permisos. No inventar endpoints, headers ni formatos del proveedor.

## 7. Seguridad y robustez
- Validar PDFs por contenido, tamaño y páginas; limitar recursos y rechazar archivos cifrados/no compatibles en MVP. No ejecutar contenido embebido ni concatenar parámetros del usuario en comandos shell.
- Guardar archivos fuera de rutas públicas; enlaces temporales y autorización por trabajo. Evitar exponer nombres o documentos de otros clientes.
- Calcular precio en servidor, en centavos; comprobar importe, moneda, orden y estado del pago. Nunca confiar en un botón de cliente que diga «ya pagué».
- Verificar notificaciones conforme a documentación; si no hay mecanismo fiable de webhook, consultar el estado directamente al proveedor. Manejar duplicados y eventos fuera de orden.
- Una sola autorización de impresión por orden. Usar restricciones únicas y reclamación atómica de trabajos. Ante caída después de enviar al spooler, reconciliar antes de reintentar; no prometer exactamente una impresión física en todos los fallos.
- Autenticación de estaciones, HTTPS, secretos por variables de entorno/configuración protegida, permisos mínimos y logs sin información sensible.
- Detectar estación desconectada antes de cobrar cuando sea posible. Si falla después del pago, informar y habilitar resolución manual. No prometer reembolsos automáticos sin verificar soporte real de Pey.
- Política de privacidad y retención configurable; limpieza automática de documentos.

## 8. MCP e inteligencia artificial (diferenciador opcional)
El usuario preguntó por conectar WordPress/WooCommerce con agentes de IA mediante Model Context Protocol. Investigar compatibilidad oficial, versiones, permisos y transporte; no asumir que cualquier instalación ya trae MCP habilitado. Si existe soporte adecuado, registrar capacidades propias del plugin o implementar un servidor MCP pequeño y autenticado.

Experiencia: «Imprime este PDF, dos copias en blanco y negro en la estación de la facultad». El agente consulta disponibilidad, cotiza, prepara una orden y devuelve la solicitud de pago. El humano autoriza CoDi en su banco. Solo el backend verificado libera el trabajo. El agente consulta el progreso y responde al usuario.

Herramientas conceptuales: `list_stations`, `quote_print`, `create_print_order`, `get_payment_request`, `get_print_status`. No permitir al modelo marcar órdenes como pagadas, ejecutar comandos arbitrarios ni imprimir sin autorización. La subida de PDF debe realizarse por un mecanismo autenticado explícito, no asumir transferencia de archivos por MCP. La IA no es necesaria para imprimir y no debe bloquear el flujo convencional. Implementarla únicamente después de completar la integración principal y verificar su relevancia para el bounty.

## 9. Alcance MVP y exclusiones
Imprescindible: una estación real, PDF, conteo de páginas, cotización, orden WooCommerce, cobro CoDi, verificación, cola persistente, impresión física, estados y panel básico. Ideal: copias y color si el hardware lo admite, historial, estación offline, instalación reproducible. Diferenciador adicional: MCP funcional y demostrable.

Fuera del MVP: múltiples formatos de oficina, marketplace, app móvil nativa, hardware personalizado, flota masiva, inventario avanzado, reembolsos automáticos no documentados. No gastar tiempo en funciones que no mejoran la demo o criterios del concurso.

## 10. Estrategia para competir
Criterios reportados anteriormente, pendientes de cotejar con reglamento vigente: CoDi/Pey 30%, impacto 25%, ejecución técnica 15%, experiencia/diseño 15%, originalidad 15%. El argumento central: convertir comercio electrónico en autoservicio físico accesible mediante pagos bancarios sin terminal. Demostrar que WordPress es indispensable en la arquitectura y que la pasarela podría reutilizarse en otros servicios autónomos.

Impacto: reducción de dependencia de personal para trabajos repetitivos, mayor disponibilidad del servicio, trazabilidad de ventas, opción de pago digital para pequeños comercios. Validar con una papelería o usuarios reales si es posible; no inventar estadísticas, entrevistas, ahorro o métricas. Medir tiempo desde confirmación hasta envío a impresora, tasa de éxito de trabajos y manejo de duplicados. Comparar con el proceso manual y alternativas existentes sin afirmar que somos los primeros del mercado.

## 11. Demo y video
Propuesta de video de 2–3 minutos, sujeto a límite oficial:
- 0:00–0:20: estudiante necesita imprimir y la papelería está cerrada o no dispone de atención.
- 0:20–0:45: escanea QR fijo, sube PDF, elige opciones y ve precio.
- 0:45–1:15: orden WooCommerce, cobro Pey/CoDi y confirmación auténtica.
- 1:15–1:40: toma continua de la impresora física ejecutando el trabajo y estado actualizado.
- 1:40–2:05: panel del comercio y arquitectura.
- 2:05–2:25: MCP si ya funciona; de lo contrario mostrar robustez y reutilización.
- Cierre: impacto, WordPress y posibilidad de escalar.
No presentar animaciones IA como evidencia de pagos o impresiones reales. Si se usa sandbox, etiquetarlo y verificar que las bases lo aceptan. Usar un documento de prueba sin datos personales.

## 12. Plan de trabajo propuesto
- 10 dic: verificar reglas y API, elegir impresora, montar WordPress/WooCommerce, probar un cobro y una impresión local por separado.
- 11 dic: plugin, carga privada, cotización, orden y pasarela.
- 12 dic: verificación de pago, cola y agente local; primer flujo completo.
- 13 dic: pruebas de fallos, UX, panel, seguridad y compatibilidad.
- 14 dic: MCP solo si MVP estable; documentación, grabación y ensayo.
- 15 dic: entrega con margen; no reservar el último día para integración crítica.

## 13. Pruebas de aceptación
- PDF válido produce cotización correcta y orden pendiente.
- Orden no pagada, expirada o con importe incorrecto no imprime.
- Confirmación auténtica genera exactamente un trabajo lógico; eventos repetidos no crean trabajos adicionales.
- Trabajo válido llega a la impresora real; estado refleja evidencia disponible.
- Estación desconectada, sin papel o fallo del agente tiene manejo visible, sin duplicación automática insegura.
- Usuario no autorizado no descarga documentos ni modifica pagos.
- Instalación del plugin y agente reproducible con instrucciones y configuración de ejemplo sin secretos.
- Si se incluye MCP, el agente prepara orden pero no puede saltarse el pago.

## 14. Entregables
Repositorio con plugin, agente local, README, `.env.example` sin secretos, documentación de instalación, diagrama, pruebas, datos de demo, guía de operación y video. ZIP instalable del plugin si corresponde. Entregar enlaces y formulario según reglas oficiales. Mantener un registro de decisiones, requisitos verificados y limitaciones reales.

## 15. Instrucción inicial para Codex / Antigravity
Actúa como responsable técnico de Imprime Libre. Lee este documento completo. Antes de generar código, revisa el reglamento oficial, requisitos exactos del bounty WordPress, documentación Pey y disponibilidad de MCP. Identifica contradicciones y preguntas bloqueantes. Inspecciona el repositorio existente antes de modificarlo. Propón estructura, dependencias y plan de implementación mínimo. Prioriza el flujo vertical pago confirmado → impresión física. Usa las credenciales que el usuario proporcione de forma segura. No simules éxito de pago en producción. No desarrolles Ruta Cero ni Encore en este repositorio. Implementa incrementalmente, ejecuta pruebas y documenta resultados reales. Si falta hardware o acceso, deja claro qué está probado y qué no. No publiques ni despliegues servicios externos sin autorización cuando corresponda.
