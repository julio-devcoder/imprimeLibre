<?php
/**
 * Plugin Name: Imprime Libre — Estación de Impresión CoDi + Pasarela Pey
 * Description: Convierte WordPress/WooCommerce en una estación de impresión autónoma con pagos CoDi (QR y Push) mediante la API de Pey y backend serverless AWS.
 * Version: 2.1.1
 * Author: Equipo Imprime Libre (Hackatón México 2026)
 * Requires at least: 6.4
 * Requires PHP: 8.0
 * WC requires at least: 8.0
 */

if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

define( 'IMPRIME_LIBRE_VERSION', '2.1.1' );
define( 'IMPRIME_LIBRE_PATH', plugin_dir_path( __FILE__ ) );
define( 'IMPRIME_LIBRE_URL', plugin_dir_url( __FILE__ ) );

// Declarar compatibilidad HPOS (High-Performance Order Storage) en WooCommerce
add_action( 'before_woocommerce_init', function () {
    if ( class_exists( \Automattic\WooCommerce\Utilities\FeaturesUtil::class ) ) {
        \Automattic\WooCommerce\Utilities\FeaturesUtil::declare_compatibility( 'custom_order_tables', __FILE__, true );
    }
} );

require_once IMPRIME_LIBRE_PATH . 'includes/class-il-admin.php';
require_once IMPRIME_LIBRE_PATH . 'includes/class-il-rest-api.php';

add_action( 'plugins_loaded', function () {
    if ( class_exists( 'WC_Payment_Gateway' ) ) {
        require_once IMPRIME_LIBRE_PATH . 'includes/class-il-gateway-pey.php';
        add_filter( 'woocommerce_payment_gateways', function ( $gateways ) {
            $gateways[] = 'WC_Gateway_Imprime_Libre_Pey';
            return $gateways;
        } );
    }
} );

add_action( 'wp_enqueue_scripts', function () {
    wp_register_style(
        'imprime-libre-fonts',
        'https://fonts.googleapis.com/css2?family=JetBrains+Mono:wght@500;700&family=Plus+Jakarta+Sans:wght@400;500;600;700&family=Space+Grotesk:wght@600;700&display=swap',
        array(),
        null
    );
    wp_register_style(
        'imprime-libre-css',
        IMPRIME_LIBRE_URL . 'assets/css/imprime-libre.css',
        array( 'imprime-libre-fonts' ),
        IMPRIME_LIBRE_VERSION
    );
    wp_register_script(
        'imprime-libre-qrcode',
        'https://cdn.jsdelivr.net/npm/qrcodejs@1.0.0/qrcode.min.js',
        array(),
        '1.0.0',
        true
    );
    wp_register_script(
        'imprime-libre-pdfjs',
        'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.min.js',
        array(),
        '3.11.174',
        true
    );
    wp_register_script(
        'imprime-libre-pdflib',
        'https://cdn.jsdelivr.net/npm/pdf-lib@1.17.1/dist/pdf-lib.min.js',
        array(),
        '1.17.1',
        true
    );
    wp_register_script(
        'imprime-libre-mammoth',
        'https://cdn.jsdelivr.net/npm/mammoth@1.8.0/mammoth.browser.min.js',
        array(),
        '1.8.0',
        true
    );
    wp_register_script(
        'imprime-libre-js',
        IMPRIME_LIBRE_URL . 'assets/js/imprime-libre.js',
        array( 'imprime-libre-qrcode', 'imprime-libre-pdfjs', 'imprime-libre-pdflib', 'imprime-libre-mammoth' ),
        IMPRIME_LIBRE_VERSION,
        true
    );
} );

add_shortcode( 'imprime_libre_station', function ( $atts ) {
    $atts = shortcode_atts( array( 'station_id' => get_option( 'il_default_station_id', 'estacion-01' ) ), $atts );
    wp_enqueue_style( 'imprime-libre-css' );
    wp_enqueue_script( 'imprime-libre-js' );
    $il_config = array(
        'restUrl'      => esc_url_raw( rest_url( 'imprime-libre/v1' ) ),
        'stationId'    => sanitize_text_field( $atts['station_id'] ),
        'priceBw'      => floatval( get_option( 'il_price_bw', 2.00 ) ),
        'priceColor'   => floatval( get_option( 'il_price_color', 5.00 ) ),
        'pdfWorkerUrl' => 'https://cdnjs.cloudflare.com/ajax/libs/pdf.js/3.11.174/pdf.worker.min.js',
        'nonce'        => wp_create_nonce( 'wp_rest' ),
    );
    wp_add_inline_script( 'imprime-libre-js', 'window.ImprimeLibreConfig = ' . wp_json_encode( $il_config ) . ';', 'before' );
    ob_start();
    include IMPRIME_LIBRE_PATH . 'templates/station-kiosk.php';
    return ob_get_clean();
} );

add_shortcode( 'imprime_libre_monitor', function ( $atts ) {
    $atts = shortcode_atts( array( 'station_id' => get_option( 'il_default_station_id', 'estacion-01' ) ), $atts );
    wp_enqueue_style( 'imprime-libre-css' );
    wp_enqueue_script( 'imprime-libre-js' );
    $il_config = array(
        'restUrl'   => esc_url_raw( rest_url( 'imprime-libre/v1' ) ),
        'stationId' => sanitize_text_field( $atts['station_id'] ),
        'isMonitor' => true,
    );
    wp_add_inline_script( 'imprime-libre-js', 'window.ImprimeLibreConfig = ' . wp_json_encode( $il_config ) . ';', 'before' );
    ob_start();
    include IMPRIME_LIBRE_PATH . 'templates/monitor-kiosk.php';
    return ob_get_clean();
} );

add_filter( 'body_class', function ( $classes ) {
    global $post;
    if ( is_front_page() || ( $post instanceof WP_Post && ( has_shortcode( $post->post_content, 'imprime_libre_station' ) || has_shortcode( $post->post_content, 'imprime_libre_monitor' ) ) ) ) {
        $classes[] = 'il-app-page';
    }
    return $classes;
} );

add_filter( 'get_site_icon_url', function () {
    return IMPRIME_LIBRE_URL . 'assets/img/logo-imprime-libre.png?ver=' . IMPRIME_LIBRE_VERSION;
} );

add_action( 'wp_head', function () {
    $icon = esc_url( IMPRIME_LIBRE_URL . 'assets/img/logo-imprime-libre.png?ver=' . IMPRIME_LIBRE_VERSION );
    echo '<link rel="icon" type="image/png" href="' . $icon . '" />' . "\n";
    echo '<link rel="apple-touch-icon" href="' . $icon . '" />' . "\n";
}, 99 );

new Imprime_Libre_Admin();
new Imprime_Libre_REST_API();
