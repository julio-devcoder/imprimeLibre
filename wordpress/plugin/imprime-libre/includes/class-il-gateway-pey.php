<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class WC_Gateway_Imprime_Libre_Pey extends WC_Payment_Gateway {

    public function __construct() {
        $this->id                 = 'imprime_libre_pey';
        $this->has_fields         = true;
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
        $qr_string = $order->get_meta( '_il_codi_qr_string' );
        $mode      = $order->get_meta( '_il_codi_mode' );
        echo '<div class="il-thankyou-codi">';
        if ( $order->is_paid() ) {
            echo '<h3>Pago CoDi confirmado</h3><p>Tu orden #' . esc_html( $order_id ) . ' ya fue pagada.</p>';
        } else {
            echo '<h3>Autoriza tu pago CoDi ($' . esc_html( $order->get_total() ) . ' MXN)</h3>';
            if ( 'pn' === $mode ) {
                echo '<p>Revisa las notificaciones de tu app bancaria para aprobar el cobro CoDi.</p>';
            } elseif ( $qr_string ) {
                echo '<p>Escanea este código QR con tu app bancaria:</p>';
                echo '<div id="il-wc-qr" data-qr="' . esc_attr( $qr_string ) . '"></div>';
            }
        }
        echo '</div>';
    }
}
