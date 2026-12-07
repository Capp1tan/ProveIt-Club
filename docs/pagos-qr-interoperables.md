# Pagos QR interoperables de ProveIt

## Decisión

Usar Mercado Pago para generar un QR dinámico por solicitud, con importe y referencia exactos. El titular quiere operar con Mercado Pago y su soporte oficial confirmó por WhatsApp que no encontró un requisito general de tener un local físico para mostrar un QR en el sitio y que lo escaneen desde otro dispositivo.

La app nueva de Mercado Pago corresponde al producto Código QR con Orders API. La consulta de la caja existente `1769452` respondió HTTP 200 y devolvió `external_id: default` con estado `active`. Se creó una orden dinámica de ARS 500, Mercado Pago devolvió el contenido del QR y la orden se canceló sin pagarla.

## Comportamiento de la integración

- El QR solo se prepara desde el servidor; el access token nunca se envía al navegador.
- Cada orden se crea en `POST /v1/orders` con `config.qr.mode: dynamic`, idempotencia, importe ARS, referencia interna y vencimiento.
- El QR que se representa en pantalla sale de `type_response.qr_data`.
- Las notificaciones de órdenes se deben activar en la aplicación de Mercado Pago con el tópico `order`. El webhook no se toma como prueba de pago: el servidor encuentra el ID en su propio registro y vuelve a consultar la orden a Mercado Pago. La página también consulta periódicamente mientras está abierta.
- Solo se confirma si Mercado Pago informa `processed` y coinciden referencia, importe, moneda y orden guardada. Un reembolso total revierte la confirmación; un reembolso parcial no se trata como si fuera total.
- Mercado Pago Checkout sigue disponible como opción alternativa dentro del mismo proveedor.
- El QR de pago debe escanearse desde otro dispositivo si se está viendo ProveIt en un teléfono.
- La configuración de cobros se mantiene en modo gratuito hasta que el titular decida habilitar cargos. El código local no está desplegado ni procesó pagos.

## Estado y próximo paso

Para desplegar el código en `main`, configurá la variable de Amplify `MERCADOPAGO_QR_POS_ID=default` y el secreto `MERCADOPAGO_QR_PRODUCTION_ACCESS_TOKEN` con el Access Token de producción de la app de Código QR. Checkout Pro usa su secreto independiente. Después del despliegue, configurá las notificaciones de órdenes de la app QR con la URL del webhook del entorno publicado y verificá el flujo desde ProveIt. No pegar credenciales en el chat ni guardarlas en Git.

Antes de habilitar cobros reales, probar una orden desde otra billetera interoperable y verificar acreditación, vencimiento, importe, repetición/idempotencia y devolución. No declarar el flujo listo hasta observar esas pruebas en la cuenta del titular.

## Fuentes

- [Documentación oficial: procesamiento de pagos QR](https://www.mercadopago.com.ar/developers/es/docs/qr-code/payment-processing)
- [Referencia oficial: crear una orden QR](https://www.mercadopago.com.ar/developers/es/reference/in-person-payments/qr-code/orders/create-order/post)
- [Migración oficial de Dynamic QR a Orders API](https://www.mercadopago.com.ar/developers/es/docs/qr-code/resources/migrate-dynamic-qr-model-to-orders?scope=prod)
- [Documentación oficial de notificaciones de órdenes](https://www.mercadopago.com.ar/developers/es/docs/checkout-api-orders/notifications)
- Confirmación del soporte de Mercado Pago por WhatsApp, compartida por el titular en esta conversación (sin URL pública).
