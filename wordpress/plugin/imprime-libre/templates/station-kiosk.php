<?php if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<div class="il-kiosk" id="il-station-app">
    <div class="il-header">
        <span class="il-badge">CoDi 0% Comisión · Pey + WooCommerce</span>
        <h2>Imprime Libre — Estación de Autoservicio</h2>
        <p class="il-subtitle">Estación: <strong id="il-station-label"><?php echo esc_html( $atts['station_id'] ); ?></strong> <span id="il-station-status" class="il-dot-status">Verificando...</span></p>
    </div>

    <div class="il-card" id="il-step-upload">
        <h3>1. Sube tu PDF y configura tu impresión</h3>
        <label class="il-field">
            <span>Archivo PDF</span>
            <input type="file" id="il-pdf-file" accept="application/pdf" />
        </label>
        <div class="il-row">
            <label class="il-field">
                <span>Páginas detectadas</span>
                <input type="number" id="il-pages" min="1" value="1" />
            </label>
            <label class="il-field">
                <span>Copias</span>
                <input type="number" id="il-copies" min="1" max="50" value="1" />
            </label>
            <label class="il-field">
                <span>Modo</span>
                <select id="il-color">
                    <option value="bw">Blanco y Negro</option>
                    <option value="color">Color</option>
                </select>
            </label>
        </div>

        <div class="il-quote-box">
            <span>Total a pagar:</span>
            <strong id="il-total-mxn">$2.00 MXN</strong>
        </div>

        <h3>2. Elige cómo pagar con CoDi</h3>
        <div class="il-pay-modes">
            <label class="il-radio-card">
                <input type="radio" name="il_mode" value="pn" checked />
                <span><strong>Notificación Push CoDi</strong><small>Ideal si estás usando tu propio celular</small></span>
            </label>
            <label class="il-radio-card">
                <input type="radio" name="il_mode" value="qr" />
                <span><strong>Código QR CoDi</strong><small>Escanea desde otra app o teléfono</small></span>
            </label>
        </div>

        <label class="il-field" id="il-phone-wrap">
            <span>Teléfono registrado en tu banco CoDi (10 dígitos)</span>
            <input type="tel" id="il-phone" placeholder="5512345678" maxlength="10" />
        </label>

        <button type="button" id="il-btn-pay" class="il-btn-primary">Generar orden y cobrar con CoDi</button>
        <p id="il-error-msg" class="il-error" style="display:none;"></p>
    </div>

    <div class="il-card" id="il-step-payment" style="display:none;">
        <h3>Orden WooCommerce #<span id="il-order-id"></span></h3>
        <p>Importe: <strong id="il-order-amount"></strong> · Ref: <code id="il-order-ref"></code></p>
        <div id="il-qr-container" class="il-qr-box" style="display:none;"></div>
        <p id="il-push-msg" style="display:none;">Se envió una solicitud de cobro CoDi a tu celular. Autorízala en tu app bancaria.</p>
        <div class="il-status-pill" id="il-live-status">Esperando confirmación de pago CoDi...</div>
        <button type="button" id="il-btn-verify" class="il-btn-secondary" style="margin-top:10px;width:100%;padding:10px;border-radius:10px;border:1px solid #cbd5e1;background:#f8fafc;cursor:pointer;">Ya pagué, verificar estado</button>
    </div>
</div>
