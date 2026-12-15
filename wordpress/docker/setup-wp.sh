#!/usr/bin/env bash
set -euo pipefail

WP_URL="${WP_SITE_URL:-http://localhost}"
WP_TITLE="${WP_TITLE:-Imprime Libre}"
WP_ADMIN_USER="${WP_ADMIN_USER:-admin}"
WP_ADMIN_PASS="${WP_ADMIN_PASS:-ImprimeLibre2026!}"
WP_ADMIN_EMAIL="${WP_ADMIN_EMAIL:-admin@imprimelibre.local}"

if ! command -v wp >/dev/null 2>&1; then
  curl -sO https://raw.githubusercontent.com/wp-cli/builds/gh-pages/phar/wp-cli.phar
  chmod +x wp-cli.phar
  mv wp-cli.phar /usr/local/bin/wp
fi

if ! wp core is-installed --allow-root; then
  wp core install --allow-root \
    --url="$WP_URL" \
    --title="$WP_TITLE" \
    --admin_user="$WP_ADMIN_USER" \
    --admin_password="$WP_ADMIN_PASS" \
    --admin_email="$WP_ADMIN_EMAIL" \
    --skip-email
fi

wp option update home "$WP_URL" --allow-root
wp option update siteurl "$WP_URL" --allow-root
wp language core install es_MX --activate --allow-root || true
wp rewrite structure '/%postname%/' --allow-root

wp plugin install woocommerce --activate --allow-root
wp plugin activate imprime-libre --allow-root

wp option update woocommerce_currency "MXN" --allow-root
wp option update woocommerce_default_country "MX:CMX" --allow-root
wp option update woocommerce_coming_soon "no" --allow-root
wp option update il_aws_api_url "${IMPRIME_LIBRE_API_URL:-}" --allow-root
wp option update il_internal_secret "${IMPRIME_LIBRE_INTERNAL_SECRET:-}" --allow-root
wp option update il_default_station_id "${STATION_ID:-estacion-01}" --allow-root
wp option update il_price_bw "${IL_PRICE_BW:-0.01}" --allow-root
wp option update il_price_color "${IL_PRICE_COLOR:-0.05}" --allow-root

# Habilitar pasarela imprime_libre_pey en WooCommerce
wp option update woocommerce_imprime_libre_pey_settings '{"enabled":"yes","title":"CoDi — Transferencia inmediata sin comisión (Pey)","description":"Paga directo desde tu banco mexicano usando QR CoDi o Notificación Push."}' --format=json --allow-root

# Crear página de estación y monitor si no existen
STATION_PAGE_ID=$(wp post list --post_type=page --name=estacion-impresion --field=ID --allow-root | head -n 1 || true)
if [ -z "$STATION_PAGE_ID" ]; then
  STATION_PAGE_ID=$(wp post create --allow-root --porcelain --post_type=page --post_status=publish --post_name=estacion-impresion \
    --post_title="Estación de Impresión" --post_content="[imprime_libre_station]")
fi

MONITOR_PAGE_ID=$(wp post list --post_type=page --name=monitor-estacion --field=ID --allow-root | head -n 1 || true)
if [ -z "$MONITOR_PAGE_ID" ]; then
  MONITOR_PAGE_ID=$(wp post create --allow-root --porcelain --post_type=page --post_status=publish --post_name=monitor-estacion \
    --post_title="Monitor de Estación" --post_content="[imprime_libre_monitor]")
fi

# Configurar Estación de Impresión como portada principal
if [ -n "$STATION_PAGE_ID" ]; then
  wp option update show_on_front page --allow-root
  wp option update page_on_front "$STATION_PAGE_ID" --allow-root
fi

# Limpiar páginas/entradas innecesarias de plantilla y WooCommerce en menú
for SLUG in sample-page hello-world; do
  PID=$(wp post list --post_type=page,post --name="$SLUG" --field=ID --allow-root | head -n 1 || true)
  if [ -n "$PID" ]; then
    wp post delete "$PID" --force --allow-root
  fi
done

for SLUG in shop cart my-account; do
  PID=$(wp post list --post_type=page --name="$SLUG" --field=ID --allow-root | head -n 1 || true)
  if [ -n "$PID" ]; then
    wp post update "$PID" --post_status=draft --allow-root
  fi
done

echo "WordPress + WooCommerce + Imprime Libre configurados en $WP_URL"
