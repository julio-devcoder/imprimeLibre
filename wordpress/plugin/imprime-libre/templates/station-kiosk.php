<?php if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<script>window.ImprimeLibreConfig = <?php echo wp_json_encode( $il_config ); ?>;</script>
<div class="il-shell il-shell-wide" id="il-station-app">
    <div class="il-cmyk-bar" aria-hidden="true">
        <span class="cmyk-c"></span><span class="cmyk-m"></span><span class="cmyk-y"></span><span class="cmyk-k"></span>
    </div>

    <header class="il-topbar">
        <div class="il-brand">
            <div class="il-logo-mark">
                <span>IL</span>
            </div>
            <div>
                <strong>IMPRIME LIBRE</strong>
                <small>ESTACIÓN AUTÓNOMA · CODI 0% COMISIÓN</small>
            </div>
        </div>
        <div class="il-topbar-right">
            <div class="il-station-pill">
                <span class="il-mono-xs">ESTACIÓN</span>
                <strong id="il-station-label"><?php echo esc_html( $atts['station_id'] ); ?></strong>
                <span id="il-station-status" class="il-dot-status">Verificando...</span>
            </div>
            <nav class="il-nav-links">
                <a href="<?php echo esc_url( home_url( '/' ) ); ?>" class="il-nav-link is-active">Imprimir</a>
                <a href="<?php echo esc_url( home_url( '/monitor-estacion/' ) ); ?>" target="_blank" rel="noopener" class="il-nav-link">Monitor ↗</a>
            </nav>
        </div>
    </header>

    <section class="il-editorial-hero">
        <div class="il-hero-kicker">
            <span class="il-tag-codi">PAGO INSTANTÁNEO CODI</span>
            <span class="il-tag-stack">WOOCOMMERCE + PEY + AWS</span>
        </div>
        <h1>Sube tu PDF, previsualiza tu hoja y paga al instante sin efectivo.</h1>
    </section>

    <div id="il-step-upload" class="il-workspace">
        <!-- COLUMNA IZQUIERDA: MESA DE PREVISUALIZACIÓN -->
        <div class="il-panel il-preview-stage">
            <div class="il-panel-head">
                <span class="il-step-tag">01 / DOCUMENTO</span>
                <span class="il-privacy-cue">🔒 S3 privado · Borrado al imprimir</span>
            </div>

            <label class="il-dropzone" id="il-dropzone" for="il-pdf-file">
                <input type="file" id="il-pdf-file" accept="application/pdf" />
                <span class="il-crop il-crop-tl"></span><span class="il-crop il-crop-tr"></span>
                <span class="il-crop il-crop-bl"></span><span class="il-crop il-crop-br"></span>
                <div class="il-dropzone-badge">PDF</div>
                <strong id="il-file-name">Arrastra tu PDF aquí o toca para elegir</strong>
                <small id="il-file-meta">Máximo 25 MB · Conteo real de páginas en pantalla</small>
                <span class="il-dropzone-cta">Seleccionar archivo PDF</span>
            </label>

            <div id="il-pdf-stage" class="il-pdf-stage" style="display:none;">
                <div class="il-pdf-toolbar">
                    <div class="il-pdf-file-info">
                        <strong id="il-stage-filename">documento.pdf</strong>
                        <small id="il-stage-filemeta">1 página · Listo para imprimir</small>
                    </div>
                    <button type="button" id="il-btn-change-file" class="il-btn-mini">Cambiar PDF</button>
                </div>

                <div class="il-paper-desk">
                    <div class="il-paper-sheet">
                        <span id="il-preview-mode-tag" class="il-mode-stamp">BLANCO Y NEGRO</span>
                        <canvas id="il-pdf-canvas" class="is-bw"></canvas>
                        <div id="il-pdf-fallback" class="il-pdf-fallback" style="display:none;">
                            <span>📄 Vista previa lista para impresión</span>
                        </div>
                    </div>
                </div>

                <div class="il-pdf-pager">
                    <button type="button" id="il-pdf-prev" class="il-btn-mini">‹ Anterior</button>
                    <span id="il-pdf-page-ind" class="il-mono-sm">Página 1 / 1</span>
                    <button type="button" id="il-pdf-next" class="il-btn-mini">Siguiente ›</button>
                </div>
            </div>
        </div>

        <!-- COLUMNA DERECHA: CONFIGURACIÓN TÁCTIL Y TICKET -->
        <div class="il-panel il-config-panel">
            <div class="il-panel-head">
                <span class="il-step-tag">02 / CONFIGURACIÓN Y PAGO</span>
                <span class="il-mono-xs">MXN · 0% COMISIÓN</span>
            </div>

            <div class="il-controls-grid">
                <div class="il-control-box">
                    <span class="il-control-label">Páginas detectadas</span>
                    <div class="il-pages-pill">
                        <strong id="il-pages-display" class="il-pages-val">-</strong>
                        <input type="hidden" id="il-pages" value="1" />
                        <span class="il-mono-xs">PÁG.</span>
                    </div>
                </div>

                <div class="il-control-box">
                    <span class="il-control-label">Copias</span>
                    <div class="il-stepper">
                        <button type="button" id="il-copies-dec" class="il-step-btn" aria-label="Menos copias">−</button>
                        <strong id="il-copies-display" class="il-step-val">1</strong>
                        <button type="button" id="il-copies-inc" class="il-step-btn" aria-label="Más copias">+</button>
                        <input type="hidden" id="il-copies" value="1" />
                    </div>
                </div>
            </div>

            <div class="il-control-group">
                <span class="il-control-label">Modo de tinta (vista previa en vivo)</span>
                <div class="il-ink-grid">
                    <label class="il-choice-card is-selected" id="il-ink-bw">
                        <input type="radio" name="il_color_opt" value="bw" checked />
                        <span class="il-swatch il-swatch-bw"></span>
                        <span>
                            <strong>Blanco y Negro</strong>
                            <small class="il-mono-xs">$<?php echo esc_html( number_format( floatval( get_option( 'il_price_bw', 0.01 ) ), 2 ) ); ?> / pág.</small>
                        </span>
                    </label>
                    <label class="il-choice-card" id="il-ink-color">
                        <input type="radio" name="il_color_opt" value="color" />
                        <span class="il-swatch il-swatch-cmyk"><i></i><i></i><i></i><i></i></span>
                        <span>
                            <strong>Full Color</strong>
                            <small class="il-mono-xs">$<?php echo esc_html( number_format( floatval( get_option( 'il_price_color', 0.05 ) ), 2 ) ); ?> / pág.</small>
                        </span>
                    </label>
                </div>
                <select id="il-color" style="display:none;">
                    <option value="bw" selected>Blanco y Negro</option>
                    <option value="color">Color</option>
                </select>
            </div>

            <div class="il-control-group">
                <span class="il-control-label">Cobro bancario CoDi (vía Pey)</span>
                <div class="il-pay-modes">
                    <label class="il-choice-card is-selected" id="il-card-pn">
                        <input type="radio" name="il_mode" value="pn" checked />
                        <span>
                            <strong>Push CoDi</strong>
                            <small>Directo a tu celular</small>
                        </span>
                    </label>
                    <label class="il-choice-card" id="il-card-qr">
                        <input type="radio" name="il_mode" value="qr" />
                        <span>
                            <strong>Código QR CoDi</strong>
                            <small>Escanea con tu app</small>
                        </span>
                    </label>
                </div>

                <label class="il-field" id="il-phone-wrap">
                    <span>Teléfono celular registrado en CoDi (10 dígitos)</span>
                    <input type="tel" id="il-phone" placeholder="Ej. 5512345678" maxlength="10" inputmode="numeric" />
                </label>
            </div>

            <div class="il-ticket">
                <div class="il-ticket-row">
                    <span>Desglose</span>
                    <span id="il-quote-breakdown" class="il-mono-sm">1 pág. × 1 copia</span>
                </div>
                <div class="il-ticket-row">
                    <span>Comisión bancaria CoDi</span>
                    <span class="il-mono-sm il-text-green">$0.00 MXN</span>
                </div>
                <div class="il-ticket-total">
                    <span>TOTAL A PAGAR</span>
                    <strong id="il-total-mxn">$0.01 MXN</strong>
                </div>
            </div>

            <button type="button" id="il-btn-pay" class="il-btn-primary">Generar orden WooCommerce y cobrar con CoDi</button>
            <p id="il-error-msg" class="il-error" style="display:none;"></p>
        </div>
    </div>

    <!-- VISTA DE PAGO / PROGRESO / COMPROBANTE -->
    <div class="il-panel il-payment-panel" id="il-step-payment" style="display:none;">
        <div class="il-order-head">
            <div>
                <span class="il-step-tag">ORDEN WOOCOMMERCE #<span id="il-order-id"></span></span>
                <h2 style="margin:8px 0 4px;" id="il-payment-heading">Autoriza tu pago CoDi</h2>
                <small id="il-order-file" class="il-mono-sm" style="color:#52525B;display:block;"></small>
            </div>
            <div class="il-order-amount-box">
                <strong id="il-order-amount" class="il-mono-lg"></strong>
                <small class="il-mono-xs">Ref: <code id="il-order-ref"></code></small>
                <small id="il-order-timer" class="il-timer-badge"></small>
            </div>
        </div>

        <div class="il-progress-steps" id="il-progress-steps">
            <div class="il-pstep is-done" data-step="created">01. Orden</div>
            <div class="il-pstep is-active" data-step="payment">02. Pago CoDi</div>
            <div class="il-pstep" data-step="queued">03. Cola</div>
            <div class="il-pstep" data-step="done">04. Impreso</div>
        </div>

        <div id="il-qr-container" class="il-qr-box" style="display:none;"></div>
        <div id="il-push-msg" class="il-info-banner" style="display:none;">
            <strong>Notificación Push CoDi enviada</strong>
            <p>Abre tu app bancaria en tu celular y autoriza el cobro por el monto mostrado.</p>
        </div>
        <div id="il-receipt-box" class="il-receipt-card" style="display:none;">
            <div class="il-receipt-icon">✓</div>
            <strong id="il-receipt-title">Pago CoDi confirmado</strong>
            <p id="il-receipt-desc">Tu documento está en proceso de impresión.</p>
            <div class="il-receipt-meta">
                <span id="il-receipt-txn" class="il-mono-xs"></span>
                <span id="il-receipt-privacy"></span>
            </div>
        </div>

        <div class="il-status-pill" id="il-live-status">Esperando confirmación de pago CoDi vía webhook de Pey...</div>

        <div class="il-action-row">
            <button type="button" id="il-btn-verify" class="il-btn-secondary">Ya pagué, verificar ahora</button>
            <button type="button" id="il-btn-cancel" class="il-btn-secondary">Cancelar / Nuevo archivo</button>
            <button type="button" id="il-btn-stay" class="il-btn-secondary" style="display:none;flex:0 0 auto;">Pausar</button>
            <a href="<?php echo esc_url( home_url( '/monitor-estacion/' ) ); ?>" target="_blank" rel="noopener" class="il-btn-ghost">Monitor en vivo ↗</a>
        </div>
    </div>

    <footer class="il-footer">IMPRIME LIBRE · HACKATÓN MÉXICO 2026 · PAGOS CODI 0% COMISIÓN CON PEY + WOOCOMMERCE + AWS</footer>
</div>
