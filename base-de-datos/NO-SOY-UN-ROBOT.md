# "No soy un robot" (Cloudflare Turnstile) en el ingreso

Aplica a los tres ingresos con email y contraseña: Gestión, Comercial y panel de RR.HH.
(El fichaje de empleados con legajo + PIN no cambia.)

## Orden (importante)
1. **Cloudflare** (dash.cloudflare.com → Turnstile → Add widget)
   - Nombre: Gestión Anafer · Hostnames: `anafergestion.netlify.app` (y el dominio propio si hay) · Modo: Managed.
   - Copiar la **Site Key** (pública) y la **Secret Key** (secreta).
2. **config.js** (gestion/config.js, el del sitio): agregar UNA línea, sin tocar el resto:
   `window.TURNSTILE_SITE_KEY = "0x4AAAA...";`
   Subirlo y esperar que Netlify publique. Desde ahí el control aparece en las tres pantallas de ingreso.
3. **Supabase** → Authentication → Attack Protection (o Settings → Auth → Bot and Abuse Protection)
   → Enable Captcha protection → Provider: **Turnstile by Cloudflare** → pegar la **Secret Key** → Save.
   Desde ahí Supabase rechaza todo ingreso que no traiga el control resuelto.

Si se hace el paso 3 antes que el 2, nadie puede entrar hasta subir el config.js.
Para sacarlo: desactivar en Supabase y borrar la línea de config.js.

La Secret Key nunca va en config.js ni en el repositorio.
