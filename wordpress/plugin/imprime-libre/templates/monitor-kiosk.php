<?php if ( ! defined( 'ABSPATH' ) ) { exit; } ?>
<div class="il-kiosk il-monitor">
    <div class="il-header">
        <span class="il-badge">Monitor en Vivo de Estación</span>
        <h2>Imprime Libre — Estación <?php echo esc_html( $atts['station_id'] ); ?></h2>
        <p>Escanea el QR de la estación o entra desde tu móvil para enviar un PDF y ver la cola de impresión en tiempo real.</p>
    </div>
    <div class="il-card">
        <div id="il-monitor-qr" class="il-qr-box" data-station-url="<?php echo esc_url( home_url( '/estacion-impresion/?station=' . $atts['station_id'] ) ); ?>"></div>
        <p style="text-align:center;margin-top:8px;font-size:13px;color:#475569;">Escanea para abrir la estación en tu móvil</p>
        <h3 style="margin-top:18px;">Estaciones conectadas</h3>
        <pre id="il-monitor-stations" class="il-console">Cargando estaciones...</pre>
        <h3 style="margin-top:18px;">Cola de trabajos en vivo</h3>
        <pre id="il-monitor-jobs" class="il-console">Cargando trabajos...</pre>
    </div>
</div>
