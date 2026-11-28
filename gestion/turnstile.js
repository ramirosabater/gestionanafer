// "No soy un robot" de Cloudflare (Turnstile) para las pantallas de ingreso.
//
// Se activa solo si config.js tiene la clave del sitio:
//   window.TURNSTILE_SITE_KEY = "0x4AAAA...";      (es pública, no es secreta)
// La clave SECRETA va solo en Supabase → Authentication → Attack Protection
// (Captcha protection → Turnstile). Con eso, Supabase rechaza cualquier
// ingreso con email y contraseña que no traiga el control resuelto.
//
// Uso:
//   var c = CaptchaAnafer.montar(document.getElementById('login-captcha'));
//   c.token()   → el token del control resuelto, o '' si todavía no está
//   c.reset()   → pide uno nuevo (el token sirve para un solo intento)
//   c.activo    → false si no hay clave del sitio (no se muestra nada)
(function () {
  var URL_API = 'https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit';
  var cargando = null;
  function cargar() {
    if (window.turnstile) return Promise.resolve(window.turnstile);
    if (cargando) return cargando;
    cargando = new Promise(function (ok, mal) {
      var s = document.createElement('script');
      s.src = URL_API; s.async = true; s.defer = true;
      s.onload = function () { window.turnstile ? ok(window.turnstile) : mal(new Error('Turnstile no cargó')); };
      s.onerror = function () { cargando = null; mal(new Error('No se pudo cargar el control de Cloudflare.')); };
      document.head.appendChild(s);
    });
    return cargando;
  }
  function clave() { return String(window.TURNSTILE_SITE_KEY || '').trim(); }

  function montar(contenedor, opciones) {
    opciones = opciones || {};
    var ctl = { activo: !!clave() && !!contenedor, _token: '', _id: null, error: '' };
    ctl.token = function () { return ctl._token; };
    ctl.reset = function () { ctl._token = ''; if (window.turnstile && ctl._id != null) { try { window.turnstile.reset(ctl._id); } catch (e) {} } };
    if (!ctl.activo) { if (contenedor) contenedor.hidden = true; return ctl; }
    contenedor.hidden = false;
    cargar().then(function (ts) {
      ctl._id = ts.render(contenedor, {
        sitekey: clave(), language: 'es', size: 'flexible', theme: opciones.tema || 'light', action: 'login',
        callback: function (t) { ctl._token = t; ctl.error = ''; if (opciones.alResolver) opciones.alResolver(t); },
        'expired-callback': function () { ctl._token = ''; },
        'error-callback': function () { ctl._token = ''; ctl.error = 'No se pudo verificar que no sos un robot. Recargá la página.'; }
      });
    }, function (e) { ctl.error = e.message; });
    return ctl;
  }
  // Mensaje claro cuando Supabase rechaza por el control
  function esErrorCaptcha(err) { return /captcha/i.test(String(err && (err.message || err.msg || err.error_description || err) || '')); }

  window.CaptchaAnafer = { montar: montar, activo: function () { return !!clave(); }, esErrorCaptcha: esErrorCaptcha };
})();
