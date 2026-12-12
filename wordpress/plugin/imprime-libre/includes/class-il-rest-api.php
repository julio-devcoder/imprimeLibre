<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Imprime_Libre_REST_API {

    public function __construct() {
        add_action( 'rest_api_init', array( $this, 'register_routes' ) );
    }

    public function register_routes() {
        register_rest_route( 'imprime-libre/v1', '/quote', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_quote' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/upload-url', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_upload_url' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/order', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_create_order' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/status/(?P<order_id>[a-zA-Z0-9_-]+)', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'handle_status' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/stations', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'handle_stations' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/station-jobs/(?P<station_id>[a-zA-Z0-9_-]+)', array(
            'methods'             => 'GET',
            'callback'            => array( $this, 'handle_station_jobs' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/verify/(?P<order_id>[a-zA-Z0-9_-]+)', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_verify' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/cancel/(?P<order_id>[a-zA-Z0-9_-]+)', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_cancel' ),
            'permission_callback' => '__return_true',
        ) );

        register_rest_route( 'imprime-libre/v1', '/webhook-sync', array(
            'methods'             => 'POST',
            'callback'            => array( $this, 'handle_webhook_sync' ),
            'permission_callback' => '__return_true',
        ) );
    }

    public static function calculate_price( int $pages, int $copies, string $color_mode ): float {
        $pages  = max( 1, $pages );
        $copies = max( 1, $copies );
        $unit   = ( 'color' === $color_mode )
            ? floatval( get_option( 'il_price_color', 5.00 ) )
            : floatval( get_option( 'il_price_bw', 2.00 ) );
        return round( $pages * $copies * $unit, 2 );
    }

    public function handle_quote( WP_REST_Request $req ) {
        $pages      = intval( $req->get_param( 'pages' ) ?: 1 );
        $copies     = intval( $req->get_param( 'copies' ) ?: 1 );
        $color_mode = sanitize_text_field( $req->get_param( 'colorMode' ) ?: 'bw' );
        $total      = self::calculate_price( $pages, $copies, $color_mode );

        return rest_ensure_response( array(
            'pages'     => max( 1, $pages ),
            'copies'    => max( 1, $copies ),
            'colorMode' => $color_mode,
            'currency'  => 'MXN',
            'total'     => $total,
        ) );
    }

    public function handle_upload_url( WP_REST_Request $req ) {
        $api_url = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        if ( empty( $api_url ) ) {
            return new WP_Error( 'no_aws_api', 'AWS API URL no configurada', array( 'status' => 500 ) );
        }
        $res = wp_remote_post( $api_url . '/documents/upload-url', array(
            'timeout' => 15,
            'headers' => array( 'Content-Type' => 'application/json' ),
            'body'    => wp_json_encode( array( 'filename' => sanitize_file_name( $req->get_param( 'filename' ) ?: 'documento.pdf' ) ) ),
        ) );
        if ( is_wp_error( $res ) ) {
            return new WP_Error( 'aws_error', $res->get_error_message(), array( 'status' => 502 ) );
        }
        $code = wp_remote_retrieve_response_code( $res );
        $body = json_decode( wp_remote_retrieve_body( $res ), true );
        if ( $code < 200 || $code >= 300 || ! empty( $body['error'] ) ) {
            return new WP_Error( 'upload_url_error', $body['error'] ?? 'Error preparando la subida del PDF', array( 'status' => $code >= 400 ? $code : 400 ) );
        }
        return rest_ensure_response( $body );
    }

    public function handle_create_order( WP_REST_Request $req ) {
        if ( ! function_exists( 'wc_create_order' ) ) {
            return new WP_Error( 'no_wc', 'WooCommerce no está activo', array( 'status' => 500 ) );
        }

        $pages      = max( 1, intval( $req->get_param( 'pages' ) ?: 1 ) );
        $copies     = max( 1, intval( $req->get_param( 'copies' ) ?: 1 ) );
        $color_mode = sanitize_text_field( $req->get_param( 'colorMode' ) ?: 'bw' );
        $station_id = sanitize_text_field( $req->get_param( 'stationId' ) ?: get_option( 'il_default_station_id', 'estacion-01' ) );
        $s3_key     = sanitize_text_field( $req->get_param( 's3Key' ) ?: '' );
        $filename   = sanitize_file_name( $req->get_param( 'filename' ) ?: 'documento.pdf' );
        $duplex     = ! empty( $req->get_param( 'duplex' ) );
        $mode       = ( 'pn' === $req->get_param( 'mode' ) ) ? 'pn' : 'qr';
        $phone      = preg_replace( '/\D+/', '', (string) $req->get_param( 'phoneNumber' ) );
        $total      = self::calculate_price( $pages, $copies, $color_mode );

        $order = wc_create_order();
        $item  = new WC_Order_Item_Fee();
        $item->set_name( sprintf( 'Impresión (%d pág. × %d copias, %s, %s)', $pages, $copies, 'color' === $color_mode ? 'Color' : 'B/N', $duplex ? 'Doble cara' : 'Una cara' ) );
        $item->set_total( $total );
        $order->add_item( $item );
        $order->set_currency( 'MXN' );
        $order->set_payment_method( 'imprime_libre_pey' );
        $order->set_payment_method_title( 'CoDi vía Pey' );
        $order->update_meta_data( '_il_station_id', $station_id );
        $order->update_meta_data( '_il_s3_key', $s3_key );
        $order->update_meta_data( '_il_pages', $pages );
        $order->update_meta_data( '_il_copies', $copies );
        $order->update_meta_data( '_il_color_mode', $color_mode );
        $order->update_meta_data( '_il_duplex', $duplex ? 'yes' : 'no' );
        $order->calculate_totals();
        $order->save();

        $api_url = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $secret  = get_option( 'il_internal_secret', '' );
        $endpoint = ( 'pn' === $mode ) ? '/payments/codi/pn' : '/payments/codi/qr';

        $res = wp_remote_post( $api_url . $endpoint, array(
            'timeout' => 15,
            'headers' => array(
                'Content-Type'      => 'application/json',
                'X-Internal-Secret' => $secret,
            ),
            'body'    => wp_json_encode( array(
                'orderId'     => (string) $order->get_id(),
                'stationId'   => $station_id,
                's3Key'       => $s3_key,
                'filename'    => $filename,
                'amount'      => $total,
                'copies'      => $copies,
                'pages'       => $pages,
                'colorMode'   => $color_mode,
                'duplex'      => $duplex,
                'concept'     => 'Imprime Libre #' . $order->get_id(),
                'phoneNumber' => $phone,
            ) ),
        ) );

        if ( is_wp_error( $res ) ) {
            return new WP_Error( 'pey_error', $res->get_error_message(), array( 'status' => 502 ) );
        }
        $code = wp_remote_retrieve_response_code( $res );
        $body = json_decode( wp_remote_retrieve_body( $res ), true );
        if ( $code < 200 || $code >= 300 ) {
            return new WP_Error(
                'pey_api_error',
                $body['error'] ?? 'Error al generar cobro CoDi',
                array(
                    'status'    => $code,
                    'errorType' => $body['errorType'] ?? 'PEY_API_ERROR',
                )
            );
        }

        $order->update_meta_data( '_il_codi_qr_id', $body['codiQrId'] ?? '' );
        $order->update_meta_data( '_il_codi_num_ref', $body['numRef'] ?? '' );
        $order->save();

        return rest_ensure_response( array(
            'orderId'    => (string) $order->get_id(),
            'amount'     => $total,
            'mode'       => $mode,
            'qrString'   => $body['qrString'] ?? null,
            'numRef'     => $body['numRef'] ?? null,
            'expiresAt'  => $body['expiresAt'] ?? null,
            'expiration' => $body['expiration'] ?? 600,
            'filename'   => $body['filename'] ?? $filename,
        ) );
    }

    public function handle_status( WP_REST_Request $req ) {
        $order_id = sanitize_text_field( $req->get_param( 'order_id' ) );
        $api_url  = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $res      = wp_remote_get( $api_url . '/payments/status/' . rawurlencode( $order_id ), array( 'timeout' => 10 ) );
        if ( is_wp_error( $res ) ) {
            return new WP_Error( 'aws_error', $res->get_error_message(), array( 'status' => 502 ) );
        }
        $code = wp_remote_retrieve_response_code( $res );
        $body = json_decode( wp_remote_retrieve_body( $res ), true );
        if ( $code < 200 || $code >= 300 || ! empty( $body['error'] ) ) {
            return new WP_Error( 'status_error', $body['error'] ?? 'Orden no encontrada', array( 'status' => $code >= 400 ? $code : 404 ) );
        }
        if ( ! empty( $body['paymentStatus'] ) && 'EXPIRED' === $body['paymentStatus'] && function_exists( 'wc_get_order' ) ) {
            $order = wc_get_order( intval( $order_id ) );
            if ( $order && ! $order->is_paid() && 'cancelled' !== $order->get_status() ) {
                $order->update_status( 'cancelled', 'Cobro CoDi expirado sin pago.' );
                $order->save();
            }
        }
        return rest_ensure_response( $body );
    }

    public function handle_cancel( WP_REST_Request $req ) {
        $order_id = sanitize_text_field( $req->get_param( 'order_id' ) );
        $api_url  = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $secret   = get_option( 'il_internal_secret', '' );
        $res      = wp_remote_post( $api_url . '/payments/cancel/' . rawurlencode( $order_id ), array(
            'timeout' => 10,
            'headers' => array(
                'Content-Type'      => 'application/json',
                'X-Internal-Secret' => $secret,
            ),
        ) );
        if ( is_wp_error( $res ) ) {
            return new WP_Error( 'aws_error', $res->get_error_message(), array( 'status' => 502 ) );
        }
        $code = wp_remote_retrieve_response_code( $res );
        $body = json_decode( wp_remote_retrieve_body( $res ), true );
        if ( $code < 200 || $code >= 300 || ! empty( $body['error'] ) ) {
            return new WP_Error( 'cancel_error', $body['error'] ?? 'No se pudo cancelar la orden', array( 'status' => $code >= 400 ? $code : 400 ) );
        }
        if ( function_exists( 'wc_get_order' ) ) {
            $order = wc_get_order( intval( $order_id ) );
            if ( $order && ! $order->is_paid() && 'cancelled' !== $order->get_status() ) {
                $order->update_status( 'cancelled', 'Orden cancelada por el usuario antes del pago CoDi.' );
                $order->save();
            }
        }
        return rest_ensure_response( $body );
    }

    public function handle_stations() {
        $api_url = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $res     = wp_remote_get( $api_url . '/stations', array( 'timeout' => 10 ) );
        if ( is_wp_error( $res ) ) {
            return rest_ensure_response( array( 'stations' => array() ) );
        }
        return rest_ensure_response( json_decode( wp_remote_retrieve_body( $res ), true ) );
    }

    public function handle_station_jobs( WP_REST_Request $req ) {
        $station_id = sanitize_text_field( $req->get_param( 'station_id' ) );
        $api_url    = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $res        = wp_remote_get( $api_url . '/stations/' . rawurlencode( $station_id ) . '/jobs', array( 'timeout' => 10 ) );
        if ( is_wp_error( $res ) ) {
            return rest_ensure_response( array( 'jobs' => array() ) );
        }
        return rest_ensure_response( json_decode( wp_remote_retrieve_body( $res ), true ) );
    }

    public function handle_verify( WP_REST_Request $req ) {
        $order_id = sanitize_text_field( $req->get_param( 'order_id' ) );
        $api_url  = rtrim( get_option( 'il_aws_api_url', '' ), '/' );
        $res      = wp_remote_post( $api_url . '/payments/verify/' . rawurlencode( $order_id ), array( 'timeout' => 15 ) );
        if ( is_wp_error( $res ) ) {
            return new WP_Error( 'aws_error', $res->get_error_message(), array( 'status' => 502 ) );
        }
        $code = wp_remote_retrieve_response_code( $res );
        $data = json_decode( wp_remote_retrieve_body( $res ), true );
        if ( $code < 200 || $code >= 300 || ! empty( $data['error'] ) ) {
            return new WP_Error( 'verify_error', $data['error'] ?? 'No se pudo verificar la orden', array( 'status' => $code >= 400 ? $code : 404 ) );
        }
        if ( ! empty( $data['paymentStatus'] ) && 'PAID' === $data['paymentStatus'] && function_exists( 'wc_get_order' ) ) {
            $order = wc_get_order( intval( $order_id ) );
            if ( $order && ! $order->is_paid() ) {
                $order->payment_complete( $data['transactionId'] ?? '' );
                $order->save();
            }
        }
        return rest_ensure_response( $data );
    }

    public function handle_webhook_sync( WP_REST_Request $req ) {
        $expected = get_option( 'il_internal_secret', '' );
        $provided = $req->get_header( 'x-internal-secret' ) ?: '';
        if ( ! empty( $expected ) && ! hash_equals( $expected, $provided ) ) {
            return new WP_Error( 'unauthorized', 'Secret inválido', array( 'status' => 401 ) );
        }

        $order_id = intval( $req->get_param( 'orderId' ) );
        $txn_id   = sanitize_text_field( $req->get_param( 'transactionId' ) ?: '' );
        $order    = wc_get_order( $order_id );
        if ( ! $order ) {
            return new WP_Error( 'not_found', 'Orden no encontrada', array( 'status' => 404 ) );
        }

        if ( ! $order->is_paid() ) {
            $order->payment_complete( $txn_id );
            $order->add_order_note( 'Pago CoDi confirmado vía Pey Webhook. Txn: ' . $txn_id );
            $order->save();
        }

        return rest_ensure_response( array( 'ok' => true, 'orderId' => $order_id ) );
    }
}
