// =====================================================================
// leer-factura — Supabase Edge Function
// Lee los datos de una factura (foto o primera página del PDF) con Claude.
//
// Por qué existe: la clave de Anthropic vive SOLO acá, como secreto del
// servidor (ANTHROPIC_API_KEY). Nunca viaja al navegador ni a config.js.
//
// Seguridad:
//   1. Solo responde a usuarios con sesión iniciada (Verify JWT activado).
//   2. Además exige permiso de edición en Compras o Pagos: usa la misma
//      función de la base (puede_editar) que aplican las políticas RLS.
//   3. No es un "proxy libre": el modelo, el prompt y el tamaño están
//      fijos acá. El navegador solo manda la imagen (el proveedor no se
//      lee: lo elige el operador a mano).
//
// Secretos (Edge Functions > Secrets):
//   ANTHROPIC_API_KEY        obligatorio
//   ANTHROPIC_MODEL          opcional (por defecto claude-sonnet-4-5)
//   ANTHROPIC_WORKSPACE_ID   opcional (solo si tu clave lo exige)
// =====================================================================
import { createClient } from 'npm:@supabase/supabase-js@2';

const CORS = {
  'Access-Control-Allow-Origin': '*',
  'Access-Control-Allow-Headers': 'authorization, x-client-info, apikey, content-type',
  'Access-Control-Allow-Methods': 'POST, OPTIONS',
};

const MEDIA_TYPES = ['image/png', 'image/jpeg', 'image/webp', 'image/gif', 'application/pdf'];
const MAX_BASE64_CHARS = 7_000_000; // ~5 MB de imagen o PDF
const MAX_PROVEEDORES = 1500;

// Clave pública del proyecto. Supabase tiene dos generaciones de claves: las nuevas
// (SUPABASE_PUBLISHABLE_KEYS) y las viejas (SUPABASE_ANON_KEY). Se prueba en ese orden y,
// como último recurso, se usa la que manda el propio navegador en el encabezado "apikey".
// Es una clave pública: la seguridad real la da el chequeo de permisos más abajo.
function publicKey(req: Request): string {
  try {
    const keys = JSON.parse(Deno.env.get('SUPABASE_PUBLISHABLE_KEYS') ?? '{}');
    if (keys && typeof keys.default === 'string' && keys.default) return keys.default;
  } catch (_) { /* sigue */ }
  return Deno.env.get('SUPABASE_ANON_KEY') || req.headers.get('apikey') || '';
}

function json(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { ...CORS, 'Content-Type': 'application/json' },
  });
}

// Si la respuesta se cortó (muchas facturas en un PDF), rescata las facturas
// que llegaron completas dentro de "facturas": [ {...}, {...}, {... (cortada)
function rescatarFacturas(text: string): Record<string, unknown> | null {
  const i = text.indexOf('"facturas"');
  if (i < 0) return null;
  const a = text.indexOf('[', i);
  if (a < 0) return null;
  const out: unknown[] = [];
  let prof = 0, ini = -1, enStr = false, esc = false;
  for (let k = a + 1; k < text.length; k++) {
    const c = text[k];
    if (enStr) { if (esc) esc = false; else if (c === '\\') esc = true; else if (c === '"') enStr = false; continue; }
    if (c === '"') { enStr = true; continue; }
    if (c === '{') { if (prof === 0) ini = k; prof++; }
    else if (c === '}') { prof--; if (prof === 0 && ini >= 0) { try { out.push(JSON.parse(text.slice(ini, k + 1))); } catch (_) { /* sigue */ } ini = -1; } }
    else if (c === ']' && prof === 0) break;
  }
  return out.length ? { facturas: out, incompleto: true } : null;
}

export function extractJson(text: string | undefined): Record<string, unknown> | null {
  if (!text) return null;
  try { return JSON.parse(text); } catch (_) { /* sigue */ }
  const fence = text.match(/```(?:json)?\s*([\s\S]*?)```/i);
  if (fence) { try { return JSON.parse(fence[1]); } catch (_) { /* sigue */ } }
  const start = text.search(/[{[]/);
  const end = Math.max(text.lastIndexOf('}'), text.lastIndexOf(']'));
  if (start >= 0 && end > start) {
    try { return JSON.parse(text.slice(start, end + 1)); } catch (_) { /* sigue */ }
  }
  return rescatarFacturas(text);
}

// Lo que devolvió Anthropic → {facturas:[...]} o null. Primero la herramienta
// (respuesta estructurada); si no, el texto de todos los bloques juntos.
// deno-lint-ignore no-explicit-any
export function interpretar(out: any): Record<string, unknown> | null {
  const bloques: any[] = Array.isArray(out?.content) ? out.content : [];
  const tool = bloques.find((b) => b && b.type === 'tool_use' && b.input && typeof b.input === 'object');
  if (tool && (Array.isArray(tool.input.facturas) || tool.input.numero !== undefined || tool.input.monto !== undefined)) return tool.input;
  const text = bloques.filter((b) => b && b.type === 'text' && typeof b.text === 'string').map((b) => b.text).join('');
  return extractJson(text);
}

const atender = async (req: Request): Promise<Response> => {
  if (req.method === 'OPTIONS') return new Response('ok', { headers: CORS });
  if (req.method !== 'POST') return json({ error: 'Método no permitido' }, 405);

  // 1) ¿Quién llama? Usuario logueado con permiso de edición en Compras o Pagos.
  const authHeader = req.headers.get('Authorization') ?? '';
  const supabase = createClient(
    Deno.env.get('SUPABASE_URL') ?? '',
    publicKey(req),
    { global: { headers: { Authorization: authHeader } } },
  );
  const { data: permitido, error: errPermiso } = await supabase.rpc('puede_editar', {
    secciones: ['compras', 'pagos'],
  });
  if (errPermiso || permitido !== true) {
    return json({ error: 'No tenés permiso para leer facturas.' }, 403);
  }

  // 2) Validar lo que manda el navegador
  let body: { imagen?: unknown; mediaType?: unknown; proveedores?: unknown } | null = null;
  try { body = await req.json(); } catch (_) { body = null; }
  if (!body) return json({ error: 'Pedido inválido.' }, 400);

  const { imagen, mediaType } = body;
  if (typeof imagen !== 'string' || imagen.length === 0) return json({ error: 'Falta la imagen.' }, 400);
  if (typeof mediaType !== 'string' || !MEDIA_TYPES.includes(mediaType)) {
    return json({ error: 'Formato no soportado (usá PDF, PNG, JPG, WEBP o GIF).' }, 400);
  }
  if (imagen.length > MAX_BASE64_CHARS) {
    return json({ error: 'La imagen es demasiado grande (máximo 5 MB).' }, 413);
  }
  // (body.proveedores ya no se usa: el proveedor lo elige el operador)

  // 3) Clave y modelo: solo del servidor
  const apiKey = Deno.env.get('ANTHROPIC_API_KEY');
  if (!apiKey) return json({ error: 'La lectura automática no está configurada en el servidor.' }, 500);
  // Modelo: el del secreto ANTHROPIC_MODEL o, si no hay, el primero disponible de esta lista
  // (si un modelo se da de baja, Anthropic responde 404 y se prueba el siguiente).
  const modelos = (Deno.env.get('ANTHROPIC_MODEL') || '').trim()
    ? [Deno.env.get('ANTHROPIC_MODEL')!.trim(), 'claude-sonnet-5-5', 'claude-sonnet-4-5']
    : ['claude-sonnet-5-5', 'claude-sonnet-4-5', 'claude-opus-5-5'];

  const esPdf = mediaType === 'application/pdf';
  const prompt =
    (esPdf ? 'Este PDF tiene una o varias facturas de proveedor (puede haber una por página). '
           : 'Esta imagen es una foto o escaneo de una factura de proveedor. ') +
    'Leé TODAS las facturas y registralas con la herramienta "facturas" (si no podés usarla, devolvé SOLO un objeto JSON con esta forma exacta, sin texto adicional):\n' +
    '{"facturas": [{"pagina": number o null, "numero": string o null, "fecha": "YYYY-MM-DD" o null, "monto": number o null, ' +
    '"neto": number o null, "iva": number o null, "no_gravado": number o null, "percepciones": number o null, ' +
    '"tipo_comprobante": string o null, "alicuotas": [{"tasa": number, "neto": number, "iva": number}] o null, "exento": number o null, ' +
    '"perc_iva": number o null, "perc_iibb": number o null, "perc_nac": number o null, "perc_mun": number o null, "imp_int": number o null, "notas": string o null, ' +
    '"combustible": null o {"movil": string o null, "patente": string o null, "chofer": string o null, "km": number o null, "litros": number o null, "otros": string o null}}]}\n' +
    'Una entrada por factura, en el orden en que aparecen; "pagina" es la página del PDF donde está (1 = la primera). ' +
    'No hace falta leer el nombre del proveedor: lo elige el operador. ' +
    '"numero" como figura (ej. 0043-00045379). "monto" es el TOTAL de la factura, como número (sin separador de miles, con punto decimal, sin símbolo de moneda). ' +
    '"neto" = neto gravado (sin IVA); "iva" = el IVA total; "no_gravado" = conceptos no gravados / exentos / impuestos internos que no llevan IVA; "percepciones" = percepciones de IVA/IIBB/Ganancias. ' +
    'En las facturas de COMBUSTIBLE con "Régimen de Transparencia Fiscal al Consumidor (Ley 27.743)": "neto" = "Precio sin impuestos"; "iva" = "IVA contenido"; ' +
    '"no_gravado" = la SUMA de los "Otros impuestos nacionales indirectos" (ICL / Imp. comb. líq. / imp. int. + IDC / Imp. dióx. carb / Tasas); "percepciones" = Percepciones + Impuestos municipales + Tasa vial. ' +
    'Tiene que cumplirse neto + iva + no_gravado + percepciones = monto (total). Todos como número con punto decimal. ' +
    '"tipo_comprobante" = código ARCA de 3 dígitos según la letra y el tipo (Factura A "001", Nota de débito A "002", Nota de crédito A "003", Factura B "006", ND B "007", NC B "008", ' +
    'Factura C "011", ND C "012", NC C "013", Factura M "051", ND M "052", NC M "053"); el "COD." impreso junto a la letra suele ser ese código. ' +
    '"alicuotas" = una entrada por cada alícuota de IVA discriminada (tasa 21, 10.5, 27, 5, 2.5 o 0) con su neto gravado y su IVA; si hay una sola, una entrada. Facturas B y C: null. ' +
    '"exento" = operaciones exentas; "perc_iva" = percepciones de IVA; "perc_iibb" = percepciones de Ingresos Brutos; "perc_nac" = otras percepciones nacionales (ej. Ganancias); ' +
    '"perc_mun" = percepciones o impuestos municipales y tasa vial; "imp_int" = impuestos internos (no los de combustible, que van en "no_gravado"). "percepciones" = la suma de todas las percepciones. ' +
    'Si es una factura de COMBUSTIBLE (estación de servicio, YPF, diesel, nafta, Infinia), completá "combustible": ' +
    '"movil" = el número de vehículo o interno (ej. "INT 41" → "41", "Vehículo 36" → "36"); "patente" tal como está impresa; "chofer" = el nombre del chofer; ' +
    '"km" = el kilometraje u odómetro; "litros" = la suma de las cantidades de COMBUSTIBLE (diesel, Infinia, nafta, súper, GNC) SIN contar AdBlue/Azul 32/urea ni lubricantes; ' +
    '"otros" = otros productos de la misma factura que no son combustible, con su cantidad (ej. "20,90 L Azul 32"). Si no es de combustible, "combustible": null. ' +
    'Si algún dato no se puede leer con confianza, devolvé null en ese campo en vez de inventarlo.';

  const headers: Record<string, string> = {
    'Content-Type': 'application/json',
    'x-api-key': apiKey,
    'anthropic-version': '2023-06-01',
  };
  const workspace = Deno.env.get('ANTHROPIC_WORKSPACE_ID');
  if (workspace) headers['anthropic-workspace-id'] = workspace;

  // Respuesta estructurada: se obliga a contestar con la herramienta "facturas",
  // así siempre vuelve un objeto válido (antes, con muchas facturas, el texto
  // a veces se cortaba o no se podía interpretar).
  const num = { type: ['number', 'null'] }, str = { type: ['string', 'null'] };
  const herramienta = {
    name: 'facturas',
    description: 'Registra los datos de todas las facturas leídas del archivo, una entrada por factura.',
    input_schema: {
      type: 'object', required: ['facturas'],
      properties: { facturas: { type: 'array', items: { type: 'object', properties: {
        pagina: num, numero: str, fecha: str, monto: num, neto: num, iva: num, no_gravado: num, percepciones: num,
        tipo_comprobante: str, alicuotas: { type: ['array', 'null'], items: { type: 'object', properties: { tasa: { type: 'number' }, neto: { type: 'number' }, iva: { type: 'number' } } } },
        exento: num, perc_iva: num, perc_iibb: num, perc_nac: num, perc_mun: num, imp_int: num, notas: str,
        combustible: { type: ['object', 'null'], properties: { movil: str, patente: str, chofer: str, km: num, litros: num, otros: str } },
      } } } },
    },
  };
  // simple = el pedido de antes (texto JSON, 8192 de salida): se usa si Anthropic
  // rechaza el estructurado (por ejemplo, con un modelo viejo en ANTHROPIC_MODEL)
  const cuerpo = (model: string, simple = false) => JSON.stringify({
    model,
    max_tokens: simple ? 8192 : 16000,
    ...(simple ? {} : { tools: [herramienta], tool_choice: { type: 'tool', name: 'facturas' } }),
    messages: [{
      role: 'user',
      content: [
        esPdf
          ? { type: 'document', source: { type: 'base64', media_type: 'application/pdf', data: imagen } }
          : { type: 'image', source: { type: 'base64', media_type: mediaType, data: imagen } },
        { type: 'text', text: prompt },
      ],
    }],
  });

  let resp: Response | null = null;
  let detalle = '';
  for (const model of [...new Set(modelos)]) {
    let simple = false;
    for (let intento = 0; intento < 2; intento++) {
      try {
        resp = await fetch('https://api.anthropic.com/v1/messages', { method: 'POST', headers, body: cuerpo(model, simple) });
      } catch (e) {
        console.error('leer-factura: no se pudo contactar a Anthropic', e);
        return json({ error: 'No se pudo contactar al servicio de lectura.' }, 502);
      }
      if (resp.ok) break;
      detalle = await resp.text();
      console.error('leer-factura: Anthropic respondió', resp.status, 'modelo', model, simple ? '(pedido simple)' : '(estructurado)', detalle);
      // 400 con el pedido estructurado: se reintenta con el de antes
      if (resp.status === 400 && !simple && !/credit balance|billing/i.test(detalle) && !(/model/i.test(detalle) && /not.?found|does not exist/i.test(detalle))) { simple = true; continue; }
      break;
    }
    if (resp && resp.ok) break;
    // modelo dado de baja o inexistente: probar el siguiente
    if (resp && (resp.status === 404 || (resp.status === 400 && /model/i.test(detalle) && /not.?found|invalid|does not exist/i.test(detalle)))) continue;
    break;
  }

  if (!resp || !resp.ok) {
    // al navegador va un motivo claro (sin datos sensibles); el detalle completo queda en los logs
    const st = resp ? resp.status : 0;
    // el mensaje de error de Anthropic (no tiene datos sensibles) ayuda a saber qué pasó
    let msgAnthropic = '';
    try { msgAnthropic = String(JSON.parse(detalle)?.error?.message || '').slice(0, 300); } catch (_) { msgAnthropic = detalle.slice(0, 200); }
    let motivo = 'El servicio de lectura no pudo procesar la factura (código ' + st + (msgAnthropic ? ': ' + msgAnthropic : '') + ').';
    if (st === 429) return json({ error: 'Demasiados pedidos por ahora. Probá en un minuto.' }, 429);
    if (st === 401 || st === 403) motivo = 'La clave de Anthropic del servidor no es válida (ANTHROPIC_API_KEY en Supabase → Edge Functions → Secrets).';
    else if (/credit balance|billing|insufficient/i.test(detalle)) motivo = 'La cuenta de Anthropic se quedó sin saldo: hay que cargar crédito en console.anthropic.com → Plans & Billing.';
    else if (st === 404 || /model/i.test(detalle) && /not.?found/i.test(detalle)) motivo = 'El modelo de lectura no está disponible. Revisá el secreto ANTHROPIC_MODEL (o borralo para usar el de siempre).';
    else if (st === 529 || /overloaded/i.test(detalle)) motivo = 'El servicio de lectura está saturado en este momento. Probá de nuevo en unos minutos.';
    else if (st === 413 || /request.{0,20}too large|too many pages|pdf.{0,40}(too large|exceeds)|exceeds.{0,30}(size|pages)/i.test(detalle)) motivo = 'El archivo es muy grande para leerlo. Probá con una foto o un PDF más chico.';
    else if (st === 400 && /pdf|document|image/i.test(detalle)) motivo = 'El archivo no se pudo abrir (¿está dañado o protegido con contraseña?).';
    return json({ error: motivo }, 502);
  }

  const out = await resp.json();
  const leido = interpretar(out);
  if (!leido) {
    console.error('leer-factura: respuesta sin interpretar', out?.stop_reason, JSON.stringify(out?.content ?? '').slice(0, 2000));
    return json({ error: out?.stop_reason === 'max_tokens'
      ? 'El archivo tiene demasiadas facturas para leerlas juntas: probá separándolo en archivos más chicos.'
      : 'No se pudo interpretar la respuesta.' }, 422);
  }
  // "facturas": todas las del archivo; "data": la primera (la app vieja lee solo esa)
  const facturas = Array.isArray(leido.facturas) ? leido.facturas.filter((f: unknown) => f && typeof f === 'object') : [leido];
  if (!facturas.length) return json({ error: 'No se encontró ninguna factura en el archivo.' }, 422);
  return json({ data: facturas[0], facturas });
};
if (!Deno.env.get('LEER_FACTURA_SIN_SERVIDOR')) Deno.serve(atender);
