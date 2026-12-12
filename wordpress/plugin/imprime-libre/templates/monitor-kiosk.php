<?php if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<script>window.ImprimeLibreConfig = <?php echo wp_json_encode( $il_config ); ?>;</script>
<div class="il-shell il-shell-wide">
    <div class="il-cmyk-bar" aria-hidden="true">
        <span class="cmyk-c"></span><span class="cmyk-m"></span><span class="cmyk-y"></span><span class="cmyk-k"></span>
    </div>

    <header class="il-topbar">
        <a href="<?php echo esc_url( home_url( '/' ) ); ?>" class="il-brand">
            <img src="<?php echo esc_url( IMPRIME_LIBRE_URL . 'assets/img/logo-imprime-libre.png?ver=' . IMPRIME_LIBRE_VERSION ); ?>" alt="Imprime Libre" class="il-logo-img" />
            <span class="il-brand-text">
                <span class="il-wordmark">Imprime<span class="il-wordmark-accent">Libre</span></span>
                <span class="il-wordmark-sub">Monitor en tiempo real</span>
            </span>
        </a>
        <div class="il-topbar-right">
            <span class="il-live-pulse">● EN VIVO</span>
            <nav class="il-nav-links">
                <a href="<?php echo esc_url( home_url( '/' ) ); ?>" class="il-nav-link">Imprimir</a>
                <a href="<?php echo esc_url( home_url( '/monitor-estacion/' ) ); ?>" class="il-nav-link is-active">Monitor</a>
            </nav>
        </div>
    </header>

    <div class="il-monitor-grid">
        <div class="il-panel il-monitor-left">
            <div class="il-panel-head">
                <span class="il-step-tag">QR FIJO DE ESTACIÓN</span>
                <span class="il-mono-xs"><?php echo esc_html( $atts['station_id'] ); ?></span>
            </div>
            <h2 style="margin:4px 0 6px;">Escanea para imprimir</h2>
            <p class="il-subtitle" style="margin-bottom:14px;">Apunta la cámara de tu celular para subir un PDF y pagar con CoDi al instante.</p>
            <div id="il-monitor-qr" class="il-qr-box" data-station-url="<?php echo esc_url( home_url( '/?station=' . $atts['station_id'] ) ); ?>"></div>
            <p class="il-url-caption">
                <a href="<?php echo esc_url( home_url( '/?station=' . $atts['station_id'] ) ); ?>"><?php echo esc_html( home_url( '/?station=' . $atts['station_id'] ) ); ?></a>
            </p>

            <h3 class="il-section-sub">Estaciones conectadas</h3>
            <div id="il-monitor-stations-list" class="il-stack">
                <div class="il-empty">Consultando estaciones en AWS DynamoDB...</div>
            </div>
        </div>

        <div class="il-panel il-monitor-right">
            <div class="il-panel-head">
                <span class="il-step-tag">COLA DE IMPRESIÓN</span>
                <span class="il-mono-xs">SYNC CADA 4S</span>
            </div>
            <h2 style="margin:4px 0 14px;">Trabajos recientes pagados</h2>
            <div id="il-monitor-jobs-list" class="il-jobs-list">
                <div class="il-empty">Cargando trabajos recientes...</div>
            </div>
        </div>
    </div>

    <footer class="il-footer">IMPRIME LIBRE · HACKATÓN MÉXICO 2026 · PAGOS CODI 0% COMISIÓN CON PEY + WOOCOMMERCE + AWS</footer>
</div>
