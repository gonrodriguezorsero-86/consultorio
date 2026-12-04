# Secretaría WhatsApp IA · puesta en marcha

Archivos nuevos:
- `whatsapp.sql`: tablas de conversaciones y mensajes, y la configuración del bot.
- `functions/whatsapp/index.ts`: la Edge Function que recibe los mensajes, contesta y usa la agenda.
- Este archivo.

## Qué hace

- Contesta las 24 horas desde el número actual del consultorio (WhatsApp Business en modo **Coexistence**). Nancy sigue usando la app en el celular como siempre.
- **Si Nancy contesta a mano un chat, el bot se calla en ese chat** durante 12 h (`pausa_horas`).
- Reconoce al paciente por su teléfono y ve sus próximos turnos.
- **Agenda directo** los motivos de `agenda_directa` (primera consulta, control, limpieza, reprogramar). Solo ofrece horarios libres reales y valida el horario de nuevo antes de guardar.
- Mueve, cancela y confirma turnos del propio paciente.
- **El resto lo pre-agenda**: crea un pendiente tipo "turno" en Pendientes de la secretaria con motivo, preferencias y un resumen.
- **Urgencias**: hace un triaje corto, te manda un WhatsApp a tu celular con el resumen y le da al paciente pautas básicas. Ante señales de alarma lo manda a una guardia o al 107.
- Quejas, pagos y casos que no entiende: los deriva con un pendiente para el equipo.
- Si el paciente manda varios mensajes seguidos, espera 5 segundos y contesta todo junto.
- Los turnos que da quedan con `origen = 'whatsapp'`.

## Paso 1 · Base de datos (5 min)

1. En Supabase → SQL Editor, pegá y corré `whatsapp.sql`.
2. En Table editor → `config` → fila `bot`, completá:
   - `solo_numeros`: **tu número** (ej. `5491155556666`). Mientras tenga números, el bot **solo** les contesta a ellos. Esto es el modo prueba.
   - `telefono_urgencias`: tu celular, a donde llegan los avisos de urgencia.
   - `profesional_por_defecto`: el `id` de tu fila en `profesionales`.
   - `horarios_profesional`: tus días y horas reales, por ejemplo `{"<tu id>": {"dias":[1,2,4], "desde":"13:30", "hasta":"19:00"}}`. Los días van de 0 a 6, con 0 = domingo. Así no ofrece los miércoles, que estás en Berazategui.
   - `info`: dirección exacta, cómo llegar, obras sociales, medios de pago y todo lo que preguntan siempre.

## Paso 2 · Subir la función (5 min)

Supabase → Edge Functions → Deploy new function, con el nombre **`whatsapp`** y el código de `functions/whatsapp/index.ts`. **Verify JWT: apagado.**

En Secrets cargá `BOT_TEST_TOKEN`, que puede ser cualquier texto largo. `ANTHROPIC_API_KEY` ya está cargada.

## Paso 3 · Probarlo sin WhatsApp

En esta prueba no se guardan turnos ni se avisa a nadie; las búsquedas de agenda sí son reales.

```bash
curl -X POST https://mzdqypyjudzjcywfzrvu.supabase.co/functions/v1/whatsapp \
  -H "x-bot-test: TU_BOT_TEST_TOKEN" -H "Content-Type: application/json" \
  -d '{"telefono":"5491155556666","texto":"Hola, quiero un turno para una limpieza"}'
```

Usá el mismo teléfono en cada llamada para seguir la conversación. Probá estos casos: turno de limpieza, implante, "me duele mucho una muela desde ayer", cancelar un turno y "quiero hablar con alguien".

## Paso 4 · Conectar el número (Coexistence)

Requisitos: el número tiene que estar en la app **WhatsApp Business** actualizada y el celular principal tiene que estar a mano para escanear el QR. Después de conectar, los dispositivos vinculados (WhatsApp Web de la PC) se desvinculan y hay que volver a vincularlos. Además, la app se tiene que abrir al menos una vez cada 13 días.

Hay dos caminos:

**A · Con 360dialog (recomendado para arrancar).** El alta de Coexistence de Meta está pensada para proveedores. Con un proveedor sale en una tarde. Con app propia de Meta hay que registrarse como Tech Provider, que lleva verificación y revisión.
1. Crear cuenta en 360dialog → Add channel → elegir que el número ya usa WhatsApp Business app (Coexistence) → seguir el QR.
2. Generar la API key del canal.
3. Secrets de la función: `WA_PROVEEDOR=360dialog`, `WA_TOKEN=<API key>` y `WA_WEBHOOK_KEY=<un texto largo inventado>`.
4. Configurar el webhook del canal en `https://mzdqypyjudzjcywfzrvu.supabase.co/functions/v1/whatsapp?k=<WA_WEBHOOK_KEY>`, con los eventos de mensajes y los ecos de la app (`smb_message_echoes`).

**B · App propia de Meta (más adelante, sin abono mensual).** Secrets: `WA_TOKEN` (token permanente de un usuario de sistema), `WA_PHONE_ID`, `WA_APP_SECRET` y `WA_VERIFY_TOKEN`. El webhook va en `.../functions/v1/whatsapp`, suscripto a `messages` y `smb_message_echoes`. El código ya soporta los dos caminos: para pasar de uno a otro se cambian los secrets.

## Paso 5 · Aviso de urgencias a tu celular

WhatsApp solo deja mandar texto libre si escribiste a ese número en las últimas 24 h. Para que el aviso llegue siempre, creá una **plantilla de utilidad**:
- Nombre: `aviso_urgencia` · Idioma: Español (ARG)
- Texto: `Urgencia por WhatsApp: {{1}} ({{2}}). {{3}}`
- Cuando esté aprobada, cargá el secret `WA_TEMPLATE_URGENCIA=aviso_urgencia`.

Hasta que esté aprobada, mandá un "hola" al número del consultorio desde tu celular cada día. El aviso además siempre queda en Pendientes.

## Paso 6 · Pasar a todos los pacientes

Probalo unos días con tu número y el de Nancy. Cuando estés conforme, vaciá `solo_numeros` (`[]`). Para apagar el bot, poné `activo` en `false`.

## Pendiente para la versión 2

- Transcribir audios.
- Bloqueos de agenda (congresos, vacaciones). Por ahora hay que cargar un turno "bloqueo" para tapar el hueco.
- Recordatorios automáticos de turnos con plantilla.
- Una pantalla en RN Consultorio para ver las conversaciones y pausar o reactivar el bot.
