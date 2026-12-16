# ApexRise — primera versión funcional

ApexRise es una aplicación web progresiva (PWA) adaptable a PC y móviles.

## Incluye
- Registro e inicio de sesión con correo y contraseña mediante Supabase Auth.
- Datos personales en la nube con reglas RLS por usuario.
- Entrenar ahora: cronómetro, bloques, series, repeticiones y notas.
- Rutina semanal y calendario mensual con estados por color.
- Biblioteca inicial de ejercicios y consejos técnicos.
- Progresión: resumen, gráfico semanal, historial y récords personales.
- Retos y hábitos con checklist y rachas.
- Diseño adaptable y base para instalación como PWA.

## Para activar las cuentas y sincronización
1. Creá un proyecto gratuito en https://supabase.com/.
2. En el panel de Supabase abrí SQL Editor y ejecutá todo el contenido de `supabase-schema.sql`.
3. En Project Settings > API copiá Project URL y la clave `anon`/publishable.
4. Pegá esos valores en `supabase-config.js`, reemplazando los textos de ejemplo.
5. Publicá la carpeta en un hosting con HTTPS (por ejemplo Netlify, Vercel o Cloudflare Pages).
6. Abrí la URL, creá una cuenta y probá iniciar sesión desde otro dispositivo.

## Desarrollo local
Se necesita servir la carpeta por HTTP (no abrir `index.html` directamente). Por ejemplo:
`python -m http.server 8000`
Luego visitar `http://localhost:8000`.

## Importante
- La sincronización real queda activa después de configurar Supabase y publicar la app.
- No compartas la clave `service_role`. La app solo debe usar la clave pública `anon`/publishable.
- Para producción conviene configurar confirmación de correo, recuperación de contraseña, copias de seguridad y pruebas adicionales.
- Esta es una primera versión funcional para validar el flujo y la interfaz; no es todavía una publicación final en tiendas.
