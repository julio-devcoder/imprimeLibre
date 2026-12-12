<?php if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<script>window.ImprimeLibreConfig = <?php echo wp_json_encode( $il_config ); ?>;</script>
<div class="il-shell il-shell-wide">
    <nav class="il-topbar">
        <div class="il-brand">
            <span class="il-logo-mark">IL</span>
            <div>
                <strong>Imprime Libre — Monitor Kiosko</strong>
                <small>Cola de impresión en tiempo real · DynamoDB + Pey CoDi</small>
            </div>
        </div>
        <div class="il-nav-links">
            <a href="<?php echo esc_url( home_url( '/' ) ); ?>" class="il-nav-link">Imprimir</a>
            <a href="<?php echo esc_url( home_url( '/monitor-estacion/' ) ); ?>" class="il-nav-link is-active">Monitor en vivo</a>
        </div>
    </nav>

    <div class="il-monitor-grid">
        <div class="il-card il-monitor-left">
            <span class="il-badge">QR Fijo de Estación</span>
            <h2 style="margin:10px 0 4px;">Estación <?php echo esc_html( $atts['station_id'] ); ?></h2>
            <p class="il-subtitle" style="margin-bottom:14px;">Escanea desde tu celular para subir un PDF y pagar con CoDi al instante.</p>
            <div id="il-monitor-qr" class="il-qr-box" data-station-url="<?php echo esc_url( home_url( '/?station=' . $atts['station_id'] ) ); ?>"></div>
            <p class="il-url-caption">
                <a href="<?php echo esc_url( home_url( '/?station=' . $atts['station_id'] ) ); ?>"><?php echo esc_html( home_url( '/?station=' . $atts['station_id'] ) ); ?></a>
            </p>

            <h3 class="il-section-sub">Estaciones conectadas</h3>
            <div id="il-monitor-stations-list" class="il-stack">
                <div class="il-empty">Consultando estaciones en AWS DynamoDB...</div>
            </div>
        </div>

        <div class="il-card il-monitor-right">
            <div class="il-monitor-head">
                <div>
                    <span class="il-badge">Actualización cada 4s</span>
                    <h2 style="margin:8px 0 0;">Cola de trabajos en vivo</h2>
                </div>
                <span class="il-live-pulse">● EN VIVO</span>
            </div>
            <div id="il-monitor-jobs-list" class="il-jobs-list">
                <div class="il-empty">Cargando trabajos recientes...</div>
            </div>
        </div>
    </div>

    <footer class="il-footer">Imprime Libre · Hackatón México 2026 · Pagos CoDi 0% comisión con Pey + WooCommerce + AWS</footer>
</div>
