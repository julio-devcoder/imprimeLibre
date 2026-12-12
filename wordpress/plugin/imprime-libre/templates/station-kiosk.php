<?php if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<script>window.ImprimeLibreConfig = <?php echo wp_json_encode( $il_config ); ?>;</script>
<div class="il-shell" id="il-station-app">
    <nav class="il-topbar">
        <div class="il-brand">
            <span class="il-logo-mark">IL</span>
            <div>
                <strong>Imprime Libre</strong>
                <small>Autoservicio CoDi · 0% comisión</small>
            </div>
        </div>
        <div class="il-nav-links">
            <a href="<?php echo esc_url( home_url( '/' ) ); ?>" class="il-nav-link is-active">Imprimir</a>
            <a href="<?php echo esc_url( home_url( '/monitor-estacion/' ) ); ?>" target="_blank" rel="noopener" class="il-nav-link">Monitor en vivo ↗</a>
        </div>
    </nav>

    <div class="il-kiosk">
        <div class="il-hero-bar">
            <div>
                <span class="il-badge">WooCommerce + Pey CoDi + AWS Serverless</span>
                <h1>Imprime tu PDF al instante</h1>
                <p class="il-subtitle">Sube tu documento, paga directo desde tu banco sin efectivo y recoge tu impresión.</p>
            </div>
            <div class="il-station-chip">
                <span class="il-chip-label">Estación</span>
                <strong id="il-station-label"><?php echo esc_html( $atts['station_id'] ); ?></strong>
                <span id="il-station-status" class="il-dot-status">Verificando...</span>
            </div>
        </div>

        <div class="il-card" id="il-step-upload">
            <div class="il-step-title">
                <span class="il-step-num">1</span>
                <h3>Sube tu PDF y elige tus opciones</h3>
            </div>

            <label class="il-dropzone" id="il-dropzone" for="il-pdf-file">
                <input type="file" id="il-pdf-file" accept="application/pdf" />
                <div class="il-dropzone-icon">📄</div>
                <div class="il-dropzone-text">
                    <strong id="il-file-name">Toca para seleccionar un archivo PDF</strong>
                    <small id="il-file-meta">Formato PDF · Almacenamiento privado con borrado automático</small>
                </div>
            </label>

            <div class="il-row">
                <label class="il-field">
                    <span>Páginas</span>
                    <input type="number" id="il-pages" min="1" value="1" />
                </label>
                <label class="il-field">
                    <span>Copias</span>
                    <input type="number" id="il-copies" min="1" max="50" value="1" />
                </label>
                <label class="il-field">
                    <span>Impresión</span>
                    <select id="il-color">
                        <option value="bw">Blanco y Negro</option>
                        <option value="color">Color</option>
                    </select>
                </label>
            </div>

            <div class="il-quote-box">
                <div>
                    <span class="il-quote-label">Total calculado en servidor</span>
                    <small id="il-quote-breakdown">1 pág. × 1 copia</small>
                </div>
                <strong id="il-total-mxn">$0.01 MXN</strong>
            </div>

            <div class="il-step-title" style="margin-top:18px;">
                <span class="il-step-num">2</span>
                <h3>Método de cobro CoDi (Pey)</h3>
            </div>

            <div class="il-pay-modes">
                <label class="il-radio-card is-selected" id="il-card-pn">
                    <input type="radio" name="il_mode" value="pn" checked />
                    <span>
                        <strong>Push CoDi a tu celular</strong>
                        <small>Ideal si pagas desde este mismo teléfono</small>
                    </span>
                </label>
                <label class="il-radio-card" id="il-card-qr">
                    <input type="radio" name="il_mode" value="qr" />
                    <span>
                        <strong>Código QR CoDi</strong>
                        <small>Escanea desde otra app bancaria</small>
                    </span>
                </label>
            </div>

            <label class="il-field" id="il-phone-wrap">
                <span>Número celular registrado en CoDi (10 dígitos)</span>
                <input type="tel" id="il-phone" placeholder="Ej. 5512345678" maxlength="10" inputmode="numeric" />
            </label>

            <button type="button" id="il-btn-pay" class="il-btn-primary">Generar orden WooCommerce y cobrar con CoDi</button>
            <p id="il-error-msg" class="il-error" style="display:none;"></p>
        </div>

        <div class="il-card" id="il-step-payment" style="display:none;">
            <div class="il-order-head">
                <div>
                    <span class="il-badge">Orden WooCommerce #<span id="il-order-id"></span></span>
                    <h3 style="margin:6px 0 0;" id="il-payment-heading">Autoriza tu pago CoDi</h3>
                    <small id="il-order-file" style="color:#475569;display:block;margin-top:3px;"></small>
                </div>
                <div class="il-order-amount-box">
                    <strong id="il-order-amount"></strong>
                    <small>Ref: <code id="il-order-ref"></code></small>
                    <small id="il-order-timer" style="display:block;color:#0f766e;font-weight:600;margin-top:2px;"></small>
                </div>
            </div>

            <div class="il-progress-steps" id="il-progress-steps">
                <div class="il-pstep is-done" data-step="created">1. Orden</div>
                <div class="il-pstep is-active" data-step="payment">2. Pago CoDi</div>
                <div class="il-pstep" data-step="queued">3. Cola</div>
                <div class="il-pstep" data-step="done">4. Impreso</div>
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
                    <span id="il-receipt-txn"></span>
                    <span id="il-receipt-privacy"></span>
                </div>
            </div>

            <div class="il-status-pill" id="il-live-status">Esperando confirmación de pago CoDi vía webhook de Pey...</div>

            <div class="il-action-row">
                <button type="button" id="il-btn-verify" class="il-btn-secondary">Ya pagué, verificar ahora</button>
                <button type="button" id="il-btn-cancel" class="il-btn-secondary">Cancelar / Nuevo archivo</button>
                <button type="button" id="il-btn-stay" class="il-btn-secondary" style="display:none;flex:0 0 auto;">Pausar</button>
                <a href="<?php echo esc_url( home_url( '/monitor-estacion/' ) ); ?>" target="_blank" rel="noopener" class="il-btn-ghost">Ver monitor en vivo ↗</a>
            </div>
        </div>
    </div>

    <footer class="il-footer">Imprime Libre · Hackatón México 2026 · Pagos CoDi 0% comisión con Pey + WooCommerce + AWS</footer>
</div>
