<?php
if ( ! defined( 'ABSPATH' ) ) {
    exit;
}

class Imprime_Libre_Admin {

    public function __construct() {
        add_action( 'admin_menu', array( $this, 'add_menu' ) );
        add_action( 'admin_init', array( $this, 'register_settings' ) );
    }

    public function add_menu() {
        add_menu_page(
            'Imprime Libre',
            'Imprime Libre',
            'manage_options',
            'imprime-libre',
            array( $this, 'render_page' ),
            'dashicons-printer',
            56
        );
    }

    public function register_settings() {
        register_setting( 'il_settings_group', 'il_aws_api_url' );
        register_setting( 'il_settings_group', 'il_internal_secret' );
        register_setting( 'il_settings_group', 'il_default_station_id' );
        register_setting( 'il_settings_group', 'il_price_bw' );
        register_setting( 'il_settings_group', 'il_price_color' );
    }

    public function render_page() {
        $station_url = home_url( '/estacion-impresion/' );
        $monitor_url = home_url( '/monitor-estacion/' );
        ?>
        <div class="wrap">
            <h1>Imprime Libre — Panel de Estación y Pasarela CoDi</h1>
            <p>Configura la conexión con AWS API Gateway (CDK + Lambda Python + DynamoDB) y las tarifas por página.</p>

            <form method="post" action="options.php">
                <?php settings_fields( 'il_settings_group' ); ?>
                <table class="form-table">
                    <tr>
                        <th scope="row">AWS API Gateway URL</th>
                        <td>
                            <input type="url" name="il_aws_api_url" value="<?php echo esc_attr( get_option( 'il_aws_api_url', '' ) ); ?>" class="regular-text" placeholder="https://xxxxxx.execute-api.us-east-2.amazonaws.com" />
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Internal Secret (WP ↔ Lambda)</th>
                        <td>
                            <input type="password" name="il_internal_secret" value="<?php echo esc_attr( get_option( 'il_internal_secret', '' ) ); ?>" class="regular-text" />
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">ID de Estación por defecto</th>
                        <td>
                            <input type="text" name="il_default_station_id" value="<?php echo esc_attr( get_option( 'il_default_station_id', 'estacion-01' ) ); ?>" class="regular-text" />
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Precio por página B/N (MXN)</th>
                        <td>
                            <input type="number" step="0.01" min="0.01" name="il_price_bw" value="<?php echo esc_attr( get_option( 'il_price_bw', '2.00' ) ); ?>" />
                        </td>
                    </tr>
                    <tr>
                        <th scope="row">Precio por página Color (MXN)</th>
                        <td>
                            <input type="number" step="0.01" min="0.01" name="il_price_color" value="<?php echo esc_attr( get_option( 'il_price_color', '5.00' ) ); ?>" />
                        </td>
                    </tr>
                </table>
                <?php submit_button( 'Guardar configuración' ); ?>
            </form>

            <hr />
            <h2>Páginas de Demo y Shortcodes</h2>
            <ul>
                <li><strong>Estación móvil (clientes):</strong> <code>[imprime_libre_station]</code> → <a href="<?php echo esc_url( $station_url ); ?>" target="_blank"><?php echo esc_html( $station_url ); ?></a></li>
                <li><strong>Monitor Kiosko (pantalla de estación / jurado):</strong> <code>[imprime_libre_monitor]</code> → <a href="<?php echo esc_url( $monitor_url ); ?>" target="_blank"><?php echo esc_html( $monitor_url ); ?></a></li>
            </ul>
        </div>
        <?php
    }
}
