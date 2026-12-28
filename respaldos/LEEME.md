# Respaldos de RN Consultorio

Todas las noches, desde las 3, se guarda una copia completa de la base en el Google Drive que conectó el administrador. Cada 15 minutos se suman las fotos, radiografías y escaneos nuevos. No hace falta tener la app abierta.

- **Dónde:** carpeta "RN Consultorio - Respaldos (no borrar)" en ese Drive. Es privada: no compartirla.
- **Cuánto se guarda:** todas las copias de los últimos 35 días y la primera de cada mes. Los archivos de pacientes no se borran nunca de Drive, aunque se borren en la app.
- **Prueba de recuperación:** después de cada copia, la función la baja de Drive, la carga en tablas provisorias y compara tabla por tabla. Si no coincide, la descarta y hace otra.
- **Si algo falla:** a los administradores les aparece un aviso rojo al abrir la app cuando pasan 48 horas sin una copia buena.
- **Qué no se copia:** contraseñas de usuarios y conexiones con Google. Después de una recuperación, cada uno define su contraseña de nuevo y se vuelve a conectar Google.

## Instalación (una sola vez)

1. **Google Cloud**, en el mismo proyecto que usa Google Calendar (https://console.cloud.google.com):
   - APIs y servicios → Biblioteca → "Google Drive API" → Habilitar.
   - Google Auth Platform → Clientes → el cliente de la app → URI de redireccionamiento autorizados → agregar `https://mzdqypyjudzjcywfzrvu.supabase.co/functions/v1/respaldo` → Guardar.
   - Google Auth Platform → Público: tiene que decir "En producción". Si dice "Prueba", tocar "Publicar app"; en modo prueba Google corta la conexión a los 7 días.
2. **Supabase** → Edge Functions → crear la función `respaldo` con el contenido de `functions/respaldo/index.ts` y "Verify JWT" apagado. Usa las claves `GOOGLE_CLIENT_ID` y `GOOGLE_CLIENT_SECRET` que ya usa `gcal`.
3. **Supabase** → SQL Editor → pegar y correr `respaldos/instalar.sql`.
4. **La app** → Ajustes → Respaldos automáticos → Conectar Google Drive, y después "Respaldar ahora".

## Recuperar la app

1. Crear un proyecto nuevo en Supabase y correr ahí `supabase.sql` completo y `respaldos/instalar.sql` (cambiando la dirección del proyecto en `url`).
2. Descargar de Drive la copia elegida (`rn-base-AAAA-MM-DD.ndjson.gz`) y la carpeta "Archivos de pacientes".
3. Con [Deno](https://deno.com) instalado:

   ```
   DB_URL=... SUPABASE_URL=... SUPABASE_SECRET_KEY=... deno run -A respaldos/restaurar.ts rn-base-AAAA-MM-DD.ndjson.gz "Archivos de pacientes"
   ```

   Muestra tabla por tabla si quedó idéntica y avisa si falta algún archivo. Se niega a escribir en una base que ya tenga pacientes.
4. Poner la dirección y la clave pública del proyecto nuevo en `config.js`, y desplegar `functions/`.
