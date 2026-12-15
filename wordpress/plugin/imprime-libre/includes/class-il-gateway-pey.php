<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WC_Gateway_Imprime_Libre_Pey extends WC_Payment_Gateway {

    public function __construct() {
        $this->id                 = 'imprime_libre_pey';
        $this->has_fields         = true;
        $this->supports           = array( 'products' );
        $this->method_title       = 'Pey CoDi (Imprime Libre)';
        $this->method_description = 'Cobra al instante con CoDi (QR o Notificación Push) sin comisiones usando la API de Pey y AWS Serverless.';

        $this->init_form_fields();
        $this->init_settings();

        $this->title       = $this->get_option( 'title', 'Pagar con CoDi (0% comisión)' );
        $this->description = $this->get_option( 'description', 'Autoriza desde tu app bancaria con QR CoDi o Notificación Push a tu celular.' );

        add_action( 'woocommerce_update_options_payment_gateways_' . $this->id, array( $this, 'process_admin_options' ) );
        add_action( 'woocommerce_thankyou_' . $this->id, array( $this, 'thankyou_page' ) );
    }

    public function init_form_fields() {
        $this->form_fields = array(
            'enabled' => array(
                'title'   => 'Activar/Desactivar',
                'type'    => 'checkbox',
                'label'   => 'Habilitar cobros CoDi vía Pey',
                'default' => 'yes',
            ),
            'title' => array(
                'title'   => 'Título en Checkout',
                'type'    => 'text',
                'default' => 'CoDi — Transferencia inmediata sin comisión (Pey)',
            ),
            'description' => array(
                'title'   => 'Descripción',
                'type'    => 'textarea',
                'default' => 'Paga directo desde tu banco mexicano usando QR CoDi o Notificación Push.',
            ),
        );
    }

    public function payment_fields() {
        if ( $this->description ) {
            echo '<p>' . esc_html( $this->description ) . '</p>';
        }
        ?>
        <div class="il-checkout-fields">
            <label>
                <input type="radio" name="il_codi_mode" value="qr" checked />
                Generar código QR CoDi
            </label><br/>
            <label>
                <input type="radio" name="il_codi_mode" value="pn" />
                Notificación Push CoDi a mi celular (10 dígitos)
            </label>
            <p style="margin-top:8px;">
                <input type="tel" name="il_codi_phone" placeholder="Ej. 5512345678 (solo si eliges Push)" maxlength="10" style="width:100%;max-width:260px;" />
            </p>
        </div>
        <?php
    }

    public function process_payment( $order_id ) {
        $order = wc_get_order( $order_id );
        if ( ! $order ) {
            return array( 'result' => 'fail' );
        }

        $mode  = isset( $_POST['il_codi_mode'] ) ? sanitize_text_field( wp_unslash( $_POST['il_codi_mode'] ) ) : 'qr';
        $phone = isset( $_POST['il_codi_phone'] ) ? preg_replace( '/\D+/', '', wp_unslash( $_POST['il_codi_phone'] ) ) : '';

        $api_url = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $secret  = get_option( 'il_internal_secret', '' );
        if ( empty( $api_url ) ) {
            wc_add_notice( 'La URL del backend AWS no está configurada en Imprime Libre.', 'error' );
            return array( 'result' => 'fail' );
        }

        $endpoint = ( 'pn' === $mode ) ? '/payments/codi/pn' : '/payments/codi/qr';
        $payload  = array(
            'orderId'     => (string) $order->get_id(),
            'stationId'   => $order->get_meta( '_il_station_id' ) ?: get_option( 'il_default_station_id', 'estacion-01' ),
            's3Key'       => (string) $order->get_meta( '_il_s3_key' ),
            'amount'      => floatval( $order->get_total() ),
            'copies'      => intval( $order->get_meta( '_il_copies' ) ?: 1 ),
            'pages'       => intval( $order->get_meta( '_il_pages' ) ?: 1 ),
            'colorMode'   => $order->get_meta( '_il_color_mode' ) ?: 'bw',
            'concept'     => 'Orden #' . $order->get_id(),
            'phoneNumber' => $phone,
        );

        $response = wp_remote_post(
            $api_url . $endpoint,
            array(
                'timeout' => 15,
                'headers' => array(
                    'Content-Type'      => 'application/json',
                    'X-Internal-Secret' => $secret,
                ),
                'body'    => wp_json_encode( $payload ),
            )
        );

        if ( is_wp_error( $response ) ) {
            wc_add_notice( 'Error conectando con Pey/AWS: ' . $response->get_error_message(), 'error' );
            return array( 'result' => 'fail' );
        }

        $code = wp_remote_retrieve_response_code( $response );
        $body = json_decode( wp_remote_retrieve_body( $response ), true );

        if ( $code < 200 || $code >= 300 || empty( $body ) ) {
            $msg = $body['error'] ?? 'No se pudo generar el cobro CoDi.';
            wc_add_notice( esc_html( $msg ), 'error' );
            return array( 'result' => 'fail' );
        }

        $order->update_meta_data( '_il_codi_mode', $mode );
        $order->update_meta_data( '_il_codi_qr_id', $body['codiQrId'] ?? '' );
        $order->update_meta_data( '_il_codi_qr_string', $body['qrString'] ?? '' );
        $order->update_meta_data( '_il_codi_num_ref', $body['numRef'] ?? '' );
        $order->update_status( 'pending', 'Esperando confirmación de pago CoDi vía Pey.' );
        $order->save();

        WC()->cart->empty_cart();

        return array(
            'result'   => 'success',
            'redirect' => $this->get_return_url( $order ),
        );
    }

    public function thankyou_page( $order_id ) {
        $order = wc_get_order( $order_id );
        if ( ! $order ) {
            return;
        }
        $qr_string = (string) $order->get_meta( '_il_codi_qr_string' );
        $num_ref   = (string) $order->get_meta( '_il_codi_num_ref' );
        $mode      = (string) $order->get_meta( '_il_codi_mode' );

        if ( ! $order->is_paid() && $qr_string ) {
            wp_enqueue_script( 'imprime-libre-qrcode' );
        }

        $rest_base = esc_url_raw( rest_url( 'imprime-libre/v1' ) );
        ?>
        <div id="il-wc-codi-card" class="il-thankyou-codi" style="border:1.5px solid #0F172A;border-radius:14px;padding:20px;max-width:440px;background:#FFFFFF;margin:20px 0;box-shadow:3px 3px 0 #10B981;font-family:system-ui,-apple-system,sans-serif;">
        <?php if ( $order->is_paid() ) : ?>
            <h3 style="margin:0 0 6px;color:#047857;">✓ Pago CoDi confirmado</h3>
            <p style="margin:0;color:#334155;">Tu orden #<?php echo esc_html( $order_id ); ?> ya fue pagada y verificada.</p>
        <?php else : ?>
            <div style="display:flex;justify-content:space-between;align-items:baseline;gap:12px;margin-bottom:8px;">
                <h3 style="margin:0;color:#0F172A;font-size:18px;">Autoriza tu pago CoDi</h3>
                <strong style="color:#047857;font-size:17px;">$<?php echo esc_html( $order->get_total() ); ?> MXN</strong>
            </div>
            <?php if ( $num_ref ) : ?>
                <p style="margin:0 0 12px;font-size:13px;color:#475569;">Orden #<?php echo esc_html( $order_id ); ?> · Ref: <code><?php echo esc_html( $num_ref ); ?></code></p>
            <?php endif; ?>

            <?php if ( 'pn' === $mode ) : ?>
                <p style="margin:0 0 12px;color:#334155;">Revisa las notificaciones de tu app bancaria en tu celular para aprobar el cobro CoDi.</p>
            <?php elseif ( $qr_string ) : ?>
                <p style="margin:0 0 10px;color:#334155;font-size:14px;">Escanea este código QR desde tu app bancaria compatible con CoDi:</p>
                <div id="il-wc-qr" data-qr="<?php echo esc_attr( $qr_string ); ?>" style="display:inline-flex;padding:12px;background:#FFFFFF;border:1px dashed #CBD5E1;border-radius:10px;margin-bottom:12px;"></div>
            <?php endif; ?>

            <div id="il-wc-status" style="padding:10px 12px;border-radius:8px;background:#ECFDF5;color:#065F46;font-size:13px;font-weight:600;margin-bottom:12px;">
                Esperando confirmación automática vía webhook de Pey...
            </div>
            <button type="button" id="il-wc-verify" style="width:100%;padding:10px 14px;border-radius:10px;border:1.5px solid #0F172A;background:#F8FAFC;color:#0F172A;font-weight:600;cursor:pointer;">
                Ya pagué, verificar ahora
            </button>
            <script>
            (function(){
                var oid = <?php echo wp_json_encode( (string) $order_id ); ?>;
                var restBase = <?php echo wp_json_encode( rtrim( $rest_base, '/' ) ); ?>;
                var qrEl = document.getElementById('il-wc-qr');
                var statusEl = document.getElementById('il-wc-status');
                var verifyBtn = document.getElementById('il-wc-verify');
                var cardEl = document.getElementById('il-wc-codi-card');
                var timer = null;

                function drawQr() {
                    if (!qrEl || qrEl.dataset.rendered === '1') return;
                    var txt = qrEl.getAttribute('data-qr') || '';
                    if (txt && typeof window.QRCode === 'function') {
                        qrEl.innerHTML = '';
                        new window.QRCode(qrEl, { text: txt, width: 220, height: 220 });
                        qrEl.dataset.rendered = '1';
                    }
                }
                if (document.readyState === 'loading') {
                    document.addEventListener('DOMContentLoaded', drawQr);
                } else {
                    drawQr();
                }
                window.addEventListener('load', drawQr);

                function markPaid(data) {
                    if (timer) { clearInterval(timer); timer = null; }
                    if (qrEl) qrEl.style.display = 'none';
                    if (verifyBtn) verifyBtn.style.display = 'none';
                    if (cardEl) cardEl.style.background = '#ECFDF5';
                    if (statusEl) {
                        var txn = data && data.transactionId ? ' · Txn: ' + data.transactionId : '';
                        statusEl.textContent = '✓ Pago CoDi confirmado (' + (data.paymentStatus || 'PAID') + ')' + txn;
                    }
                }

                async function checkStatus() {
                    try {
                        var r = await fetch(restBase + '/status/' + encodeURIComponent(oid));
                        if (!r.ok) return;
                        var d = await r.json();
                        if (d && (d.paymentStatus === 'PAID' || d.jobStatus === 'COMPLETED')) {
                            markPaid(d);
                        }
                    } catch (e) {}
                }

                if (verifyBtn) {
                    verifyBtn.addEventListener('click', async function(){
                        verifyBtn.disabled = true;
                        verifyBtn.textContent = 'Verificando con Pey...';
                        try {
                            var r = await fetch(restBase + '/verify/' + encodeURIComponent(oid), { method: 'POST' });
                            var d = await r.json();
                            if (d && d.paymentStatus === 'PAID') {
                                markPaid(d);
                            } else if (statusEl) {
                                statusEl.textContent = (d && d.message) ? d.message : 'Aún no recibimos el pago en Pey. Completa la transferencia e intenta de nuevo.';
                            }
                        } catch (e) {
                            if (statusEl) statusEl.textContent = 'Error consultando el estado en Pey.';
                        } finally {
                            verifyBtn.disabled = false;
                            verifyBtn.textContent = 'Ya pagué, verificar ahora';
                        }
                    });
                }

                timer = setInterval(checkStatus, 3500);
            })();
            </script>
        <?php endif; ?>
        </div>
        <?php
    }
}
