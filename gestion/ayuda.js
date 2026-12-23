/* =====================================================================
   Ayuda de Gestión Anafer: "Sifoncito", un sifón de soda que muestra los
   circuitos del sistema paso a paso, vestido según el área:
   logística (casco y chaleco), administración (anteojos y calculadora),
   comercial (corbata y maletín), RR.HH. (credencial y planilla) y calidad
   (guardapolvo, cofia y lupa).

   Se usa con <script src="ayuda.js" defer></script>. El área se toma de
   document.body.dataset.area (Gestión la actualiza al cambiar de área) o del
   atributo data-area del <script> (Comercial, RR.HH.).
   Cada paso puede:  ir: "selector"  → hace clic ahí antes (solo pestañas),
                     foco: "selector" o {texto:"…"} → lo marca en pantalla.
   Los circuitos nunca guardan, borran ni cambian datos.

   Sugerencias: la app (Gestión, RR.HH.) le puede pedir a Sifoncito que
   proponga algo según el historial, con AyudaAnafer.sugerir({...}). Sifoncito
   solo muestra la propuesta y los botones; lo que se hace al tocarlos (y la
   memoria de "no me lo preguntes más") lo decide la app.
   ===================================================================== */
(function () {
  if (window.__ayudaAnafer) return;
  window.__ayudaAnafer = true;
  var scriptTag = document.currentScript;

  // ---------------- Circuitos por área ----------------
  var CIRCUITOS = {
    inicio: [
      { titulo: "Cómo moverse en el sistema", pasos: [
        { t: "¡Hola! Soy Sifoncito 🫧. Te voy a mostrar cómo se usa el sistema. Tocá <b>Siguiente</b>." },
        { t: "Acá elegís el área: Logística, Administración, Calidad, Comercial o Recursos Humanos. Solo ves las que tu perfil tiene habilitadas.", foco: "#home-grid" },
        { t: "Desde cualquier área, <b>⌂ Inicio</b> te trae de vuelta a esta pantalla.", foco: "#home-btn" },
        { t: "El <b>⚙</b> abre la configuración: listas, perfiles y usuarios (si tu perfil lo permite).", foco: "#settings-btn" },
        { t: "Para dar de alta a alguien: <b>⚙ → Acceso → Usuarios y permisos → + Nuevo usuario</b>. Ponés email, nombre, perfil y una contraseña inicial (o <b>Generar</b>), y ya puede entrar. No hace falta entrar a Supabase." },
        { t: "Si a una persona le hace falta algo distinto de su perfil (por ejemplo, que además vea Tesorería), abrila en Usuarios y tocá el nivel que necesita: queda como <b>excepción</b> solo para ella, resaltada. Los <b>Perfiles</b> se arman en la otra pestaña, para todos los que comparten el mismo puesto." },
        { t: "Mientras trabajás, a veces aparezco solo con una <b>sugerencia</b>: un viaje que se repite, una factura que no llegó o que parece repetida, cómo le pagás siempre a un proveedor. Me acuerdo de lo que me contestás: si me decís <b>No me lo preguntes más</b>, no insisto." },
        { t: "En la pantalla de ingreso hay tres accesos para empleados, con su legajo y PIN: <b>Fichá acá</b>, <b>Reclamos y acciones de mejora</b> (para los que Calidad habilitó) y <b>📦 Cargar el stock de la sucursal</b> (para los empleados de sucursal)." },
        { t: "Todos los viernes a las 9 llega por mail el <b>resumen semanal</b> de cada área. A quién le llega y qué módulos incluye se elige en <b>⚙ → Acceso → 📧 Resumen semanal</b>, donde también podés mandarlo de prueba.", foco: "#settings-btn" },
        { t: "Y <b>Salir</b> cierra tu sesión y te lleva a la pantalla de ingreso, estés donde estés (también en Comercial y en el panel de RR.HH.). ¡Cuando entres a un área, tocame de nuevo y te muestro sus circuitos!", foco: "#logout-btn" },
      ] },
    ],
    logistica: [
      { titulo: "Stock de sucursales", pasos: [
        { t: "Cada sucursal carga su stock desde el <b>fichaje</b>, con su legajo y PIN: botón <b>📦 Stock de la sucursal</b>. La pantalla es como la planilla: arriba el <b>STOCK ACTUAL</b> y abajo los movimientos. Cada renglón es un movimiento (venta del día, remito, factura, revendedor, cambio de envase…) con la cantidad de cada producto: <b>+ entra, − sale</b>.", ir: "#tab-stock" },
        { t: "Arriba ves qué sucursales ya cargaron hoy (✓) y cuáles faltan.", foco: "#stk-hoy" },
        { t: "Sin sucursal elegida ves el <b>stock general</b> (todas las sucursales y los totales). Elegí una sucursal para ver su planilla del mes; desde Gestión también podés cargar un movimiento en el renglón amarillo.", foco: "#stk-f-suc" },
        { t: "La sucursal puede corregir lo de hoy y lo de ayer <b>hasta las 10 h</b>. Después el día queda <b>cerrado 🔒</b>: solo corrigen, contando el motivo, los empleados con el tilde \"Puede corregir\" y quien tiene este permiso en Editar (y los administradores)." },
        { t: "Cada corrección queda en el <b>historial</b> del movimiento (✎): quién, cuándo, qué había antes y por qué. Nada se borra: se anula con motivo.", foco: "#stk-tabla" },
        { t: "<b>Σ Autosuma</b>, como en Excel: hacé clic en una cantidad o arrastrá por la columna y abajo aparece la suma de lo marcado, por producto. Con Ctrl+clic sumás celdas sueltas; Esc limpia. En el fichaje se marcan tocándolas.", foco: "#stk-tabla" },
        { t: "<b>🚚 Reposición</b> te dice qué mandarle a cada sucursal: con lo que vendió en las últimas 4 semanas calcula la venta por día, y el mínimo es 3 días de venta (lo podés cambiar, o fijar un mínimo por producto para lo que casi no rota). En rojo lo que no llega a 1 día. <b>Armar envío</b> crea el remito; cuando la sucursal lo recibe en el fichaje (<b>Lo recibí</b>) entra solo en su planilla.", foco: "#stk-repo-btn" },
        { t: "Los empleados con un local de sucursal asignado en RR.HH. cargan solos el stock de esa sucursal: en el ingreso del fichaje tienen el botón <b>📦 Cargar stock de la sucursal</b>. En <b>👥 Personal</b> podés cambiarles la sucursal, sacarles la carga o darle a alguien el permiso de corregir días cerrados. En <b>⚙ Listas</b>, los productos (con los nombres de la planilla 2027), los tipos de movimiento y las sucursales.", foco: "#stk-personal-btn" },
      ] },
      { titulo: "Planificar los viajes de FlotaPesada", pasos: [
        { t: "La grilla de <b>FlotaPesada</b> tiene los días del mes en filas y las rutas en columnas. Arriba ves cuántos viajes lleva cada camión en el mes.", ir: "#tab-grid", foco: "#view-grid" },
        { t: "Con las flechas cambiás de mes y <b>Hoy</b> te vuelve al mes actual.", foco: "#today-btn" },
        { t: "Tocá una celda para cargar el viaje: camión, chofer, ayudante y carga. Los números punteados son <b>sugerencias del historial</b>: tocalos para confirmarlos o cambiarlos." },
        { t: "<b>✨ Planificar automáticamente</b> confirma de una vez todas las sugerencias punteadas del mes y las guarda como viajes. No toca las rutas que ya tienen un camión cargado ese día, y nunca pone el mismo camión en dos rutas el mismo día.", foco: "#autoplan-btn" },
      ] },
      { titulo: "Visitas a sucursales, empresas y eventuales", pasos: [
        { t: "En <b>Sucursales</b> se planifican las visitas a cada sucursal, igual que la grilla de viajes.", ir: "#tab-branches", foco: "#view-branches" },
        { t: "También tiene <b>✨ Planificar automáticamente</b>, que confirma las visitas sugeridas del mes.", foco: "#branch-autoplan-btn" },
        { t: "<b>Empresas</b> y <b>Eventuales</b> funcionan igual, para los clientes empresa y los pedidos ocasionales.", foco: "#tab-company" },
      ] },
      { titulo: "Ver el día y el dashboard", pasos: [
        { t: "<b>Día</b> junta todo lo planificado para una fecha: viajes y visitas, con chofer y camión.", ir: "#tab-day", foco: "#view-day" },
        { t: "El <b>Dashboard</b> muestra cuántos viajes hizo cada camión, chofer y ruta en el período.", ir: "#tab-dashboard", foco: "#view-dashboard" },
      ] },
      { titulo: "Configurar la flota", pasos: [
        { t: "En <b>⚙ → Flota y viajes</b> se cargan rutas, camiones (con su chofer y ayudante habitual), choferes, ayudantes y tipos de carga.", foco: "#settings-btn" },
        { t: "Los camiones que cargues ahí son los mismos que después aparecen como <b>móvil</b> al imputar gastos de flota en Administración." },
        { t: "Cada camión tiene un <b>alcance</b>: <b>Ambos</b>, <b>Solo FlotaPesada</b>, <b>Solo Sucursales</b> o <b>Solo gastos</b>. Los de <b>Solo gastos</b> (autoelevadores, utilitarios de administración, el acoplado) no salen para asignar viajes, pero sí para imputarles gastos. Debajo del nombre se ve la ficha: patente, modelo, año, función y flota." },
      ] },
    ],
    administracion: [
      { titulo: "Pedir una compra (solicitud)", pasos: [
        { t: "Lo que necesita cada sector se pide en <b>Solicitudes</b> (reemplaza la planilla RG-0708). Cada jefe de sector entra con su usuario.", ir: ["#tab-solicitudes", '#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]'], foco: "#sc-nueva" },
        { t: "Con <b>+ Nueva solicitud</b> elegís el sector, para cuándo se necesita (y si es 🔥 urgente) y cargás cada ítem: qué es, cuánto y la unidad. Si el insumo está en la base de artículos, te lo propongo al escribir." },
        { t: "El <b>estado</b> se actualiza solo: Pendiente → Cotizando → Comprada (ya tiene orden de compra) → Recibida parcial → Entregada. Compras también la puede marcar <b>En camino</b> o <b>Demorado</b>. Si se pasa de la fecha en que se necesitaba, aparece <b>⏰ demorada</b> con los días de atraso.", foco: "#sc-f-estado" },
        { t: "Con <b>Las mías</b> ves solo lo que pediste vos. Mientras Compras no generó la orden, podés corregir o anular tu solicitud.", foco: "#sc-f-mias" },
      ] },
      { titulo: "Comprar y recibir (Compras)", pasos: [
        { t: "Compras abre cada solicitud desde <b>Solicitudes</b>: la pasa a <b>Cotizando</b>, elige el <b>proveedor</b> de cada ítem y, si lo sabe, el precio.", ir: ["#tab-solicitudes", '#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]'], foco: "#sc-table" },
        { t: "<b>🧾 Generar orden de compra</b> arma una orden por proveedor con esos ítems y la <b>entrega prevista</b>. La orden queda en Compras → Órdenes de compra, con los ítems y la solicitud de origen. Después, en <b>Estado</b> podés marcar la solicitud <b>En camino</b> o <b>Demorado</b>; cuando registrás la recepción cambia sola." },
        { t: "Cuando llega la mercadería, en <b>Recepciones</b> (o desde la orden, <b>📦 Registrar recepción</b>) elegís la orden, el remito y cuánto llegó de cada ítem. Si llegó una parte, queda <b>parcial</b> y se espera el resto; si no va a llegar lo que falta, tildá “dar la orden por completa” y contá por qué. Lo que ya se recibió queda bloqueado y no se puede cargar más de lo que falta.", ir: '#subtabs-solicitudes .stabbtn[data-sub="recepciones"]', foco: "#rc-nueva" },
        { t: "Si vino dañado, equivocado o de más, tildá <b>⚠ Vino con diferencias</b> (recién ahí deja poner más de lo pedido) y contalo en Observaciones. Podés adjuntar la foto del remito (va a Drive)." },
        { t: "Si la recepción la hace <b>Depósito</b>, con su usuario cuenta lo que llegó y queda <b>⏳ por confirmar</b>. Compras la abre, la controla y toca <b>✔ Dar el visto final</b>: recién ahí cuenta como recibida. Si está mal, Compras la anula con el motivo.", ir: '#subtabs-solicitudes .stabbtn[data-sub="recepciones"]', foco: "#rc-table" },
        { t: "Cuando llega todo, la orden de compra pasa sola a <b>Recibida</b>. La factura se asocia a la orden como siempre (Pagos → Facturas, campo Orden de compra)." },
        { t: "En <b>Seguimiento</b> está el tablero: abiertas, demoradas, días de la solicitud a la entrega, cumplimiento por proveedor, <b>recibido sin factura</b> y <b>facturado sin recepción</b>.", ir: '#subtabs-solicitudes .stabbtn[data-sub="seguimiento"]', foco: "#sg-kpis" },
        { t: "<b>⬇ RG-0708</b> descarga las solicitudes de la lista en el formato de la planilla (se abre con Excel), con la factura asociada y el monto.", ir: '#subtabs-solicitudes .stabbtn[data-sub="solicitudes"]', foco: "#sc-exportar" },
      ] },
      { titulo: "Cargar una factura de proveedor", pasos: [
        { t: "Las facturas se cargan en <b>Pagos → Facturas</b>.", ir: ["#tab-pagos", '#subtabs-pagos .stabbtn[data-sub="facturas"]'], foco: "#new-factura-btn" },
        { t: "Con <b>+ Nueva factura</b> buscás el proveedor por nombre. Si tiene una imputación habitual, el centro de costo y el concepto se completan solos." },
        { t: "El <b>centro de costo</b> está agrupado por área. Los de Logística y de Mantenimiento › Flota vienen abiertos por <b>móvil</b>, y los de Mantenimiento › Instalaciones por <b>sucursal</b>: así se sabe cuánto cuesta cada camión y cada local. Lo ves en el Dashboard." },
        { t: "Si una factura va a varias imputaciones, usá <b>Repartir esta factura</b> y cargá una línea por cada una." },
        { t: "<b>Neto gravado</b>: si lo dejás vacío se calcula solo (total ÷ 1,21 para Responsables Inscriptos; el total para el resto). Es la base de la retención de Ganancias." },
        { t: "<b>IVA</b> y <b>No gravado</b>: en las facturas de combustible la lectura los completa sola — Neto = Precio sin impuestos, IVA = IVA contenido, No gravado = ICL + IDC (tasas) — y abajo avisa si Neto + IVA + No gravado no da el total. En las demás facturas son opcionales." },
        { t: "Si el proveedor tiene tildado <b>📦 Carga artículos</b>, aparece el bloque de artículos: elegís cada artículo, la cantidad y el precio sin IVA (te propongo el último pagado). Si no existe, lo creás ahí mismo. Va aparte de la imputación." },
        { t: "También podés <b>📄 Leer desde archivo</b> el PDF o la foto: completa los datos y vos los revisás antes de guardar." },
        { t: "Los <b>archivos adjuntos</b> se guardan en la unidad compartida <b>Gestión Anafer</b> de Google Drive, en Administración › Facturas › proveedor. Se abren desde acá, según tu perfil; si quitás uno, queda 30 días en la papelera de la unidad." },
      ] },
      { titulo: "Crear centros de costo", pasos: [
        { t: "Los centros de costo se arman en <b>⚙ → Compras → Centros de costo</b>. Están en árbol: un <b>área principal</b> (en negrita, como Ventas) y adentro los centros a los que se imputa (Insumos, Servicios…).", foco: "#settings-btn" },
        { t: "Para un área nueva: <b>+ Nuevo centro de costo</b>, en <b>Depende de</b> dejá “Ninguno (área principal)”, ponele el nombre y guardá. Al área en sí no se le imputa: solo a lo que tenga adentro." },
        { t: "Después, otra vez <b>+ Nuevo centro de costo</b>: en <b>Depende de</b> elegí el área, poné el nombre (por ejemplo <b>Insumos</b>), dejá tildado <b>Activo</b> y guardá. Repetí con <b>Servicios</b> u otros. En la lista quedan marcados “Se imputa”." },
        { t: "Si al imputar hace falta saber el camión o la sucursal, elegilo en <b>Al imputar, pedir</b>; o ligalo a uno fijo en <b>Ligado a</b>. Un centro con facturas no se borra: se desactiva destildando Activo." },
      ] },
      { titulo: "Débitos internos y combustible", pasos: [
        { t: "Lo que se paga <b>sin factura y sin impuestos</b> se carga como <b>débito interno</b>: en <b>+ Nueva factura</b> elegí arriba “Débito interno”.", ir: ["#tab-pagos", '#subtabs-pagos .stabbtn[data-sub="facturas"]'], foco: "#new-factura-btn" },
        { t: "Toma solo un número correlativo (DI-0001, DI-0002…). No lleva IVA ni retención de Ganancias; se imputa a un centro de costo como cualquier gasto y se paga con una <b>orden de pago</b>. Desde el comprobante lo podés <b>🖨 imprimir</b> para que lo firmen." },
        { t: "En Facturas, el filtro <b>Débitos internos</b> te los muestra todos.", foco: "#factura-filter-estado" },
        { t: "En las facturas de los proveedores marcados como <b>⛽ Proveedor de combustible</b> (en su ficha) aparece el bloque <b>⛽ Combustible</b>: los <b>kilómetros</b> que marca el odómetro y los <b>litros</b>. Son opcionales." },
        { t: "Al <b>📄 Leer desde archivo</b> una factura de la estación, se completan solos el <b>móvil</b> (por la patente o el número de interno), la patente, el <b>chofer</b>, los km y los litros (sin el Azul 32, que queda en las notas). Si el móvil no está en ⚙ → Camiones, te aviso y lo elegís a mano." },
        { t: "Si el PDF trae <b>varias facturas</b> (una por página), se cargan de a una: al guardar se abre la siguiente con el mismo proveedor y la vista previa en su página. El archivo se sube a Drive una sola vez." },
        { t: "Si la factura está imputada a un <b>móvil</b>, te muestro los km recorridos desde la carga anterior de ese móvil y el consumo en litros cada 100 km." },
      ] },
      { titulo: "Pagar a proveedores", pasos: [
        { t: "Empezá por la <b>Sugerencia de pagos</b>: te dice qué pagar con la plata disponible.", ir: ["#tab-pagos", '#subtabs-pagos .stabbtn[data-sub="sugerencia"]'], foco: "#sug-box" },
        { t: "Arriba ves los saldos de cada cuenta y los cheques en cartera; lo ya comprometido en órdenes pendientes se resta. Podés cambiar el <b>monto a destinar</b>.", foco: "#sug-fondos" },
        { t: "Propone primero los proveedores ★ prioritarios y después las facturas más viejas. Tildá o destildá lo que quieras.", foco: "#sug-tbody" },
        { t: "<b>Crear órdenes de pago</b> arma una orden pendiente por proveedor.", foco: "#sug-crear" },
        { t: "En <b>Órdenes de pago</b> abrís cada una, elegís <b>Pagada</b> y cargás cómo se paga: el concepto (TR1, CHE, ECS…) y el importe. La cuenta sale sola del concepto (se configura en ⚙ → Tesorería → Conceptos de caja); solo te la pido si el concepto no tiene una.", ir: '#subtabs-pagos .stabbtn[data-sub="ordenes"]', foco: "#pagos-table" },
        { t: "Se puede pagar <b>mixto</b>: con <b>+ Agregar forma de pago</b> sumás, por ejemplo, cheques de cartera y una transferencia por la diferencia. Entre todas tienen que dar el neto a pagar." },
        { t: "Al marcarla Pagada se calcula sola la <b>retención de Ganancias</b>: ves el detalle y el <b>neto a pagar</b>. En Tesorería sale el neto y queda el certificado para imprimir." },
        { t: "Si una factura u orden estaba mal, no se borra: se <b>anula</b> con un motivo. Queda tachada con quién y cuándo, las facturas de esa orden vuelven a quedar con lo que les falta pagar y el número no se reutiliza." },
      ] },
      { titulo: "Pagos parciales y pagos anticipados", pasos: [
        { t: "Una factura se puede pagar <b>en partes</b>: en la orden de pago, al tildarla te propongo lo que le falta pagar; bajá ese importe y la factura queda en <b>Pago parcial</b> con su saldo. La próxima orden te propone solo lo que falta.", ir: ["#tab-pagos", '#subtabs-pagos .stabbtn[data-sub="ordenes"]'], foco: "#new-pago-btn" },
        { t: "La retención de Ganancias se calcula sobre lo que se paga en cada orden (el neto proporcional), sumando lo pagado en el mes." },
        { t: "Para pagar <b>antes de que llegue la factura</b>: en la orden de pago elegí <b>Pago anticipado</b>, o desde la orden de compra tocá <b>💸 Pago anticipado</b>. Puede ir a cuenta de una orden de compra o ser un anticipo general." },
        { t: "Al anticipo se le retiene Ganancias al pagarlo (RG 830), sobre su neto de IVA. Sale de la cuenta como cualquier pago y queda <b>a favor del proveedor</b>: lo ves en Órdenes de pago con el filtro <b>Anticipos con saldo a favor</b>.", foco: "#pago-filter-estado" },
        { t: "Cuando llega la factura, en la orden que la paga aparecen los <b>Anticipos a favor</b>: tildalo y se descuenta. No se vuelve a retener sobre lo ya anticipado y, si el anticipo cubre todo, no hace falta forma de pago." },
        { t: "Un anticipo que ya se usó en un pago no se puede anular: primero hay que anular o corregir ese pago." },
      ] },
      { titulo: "Ganancias según la condición de IVA", pasos: [
        { t: "La retención de Ganancias sale de la <b>condición de IVA</b> del proveedor (en su ficha) y del <b>régimen</b> elegido en su ficha (sin régimen, no retiene).", ir: ["#tab-compras", '#subtabs-compras .stabbtn[data-sub="proveedores"]'], foco: "#proveedores-search" },
        { t: "<b>Responsable inscripto</b>: se retiene según el régimen, si supera el mínimo no sujeto. <b>Monotributo</b>: no se retiene." },
        { t: "<b>Exento en IVA</b>: la factura no lleva IVA (se toma el total como neto) pero <b>sí se retiene</b> Ganancias, como a un inscripto. Es el caso de médicos, institutos de enseñanza o alquileres de vivienda." },
        { t: "<b>Exento (IVA y Ganancias)</b> y <b>Consumidor final</b>: no se retiene. Si un caso puntual es distinto, en la ficha está <b>Ganancias: condición</b> para fijarla a mano." },
      ] },
      { titulo: "Retenciones del mes", pasos: [
        { t: "En <b>Pagos → Retenciones</b> están todas las retenciones practicadas del mes.", ir: ["#tab-pagos", '#subtabs-pagos .stabbtn[data-sub="retenciones"]'], foco: "#ret-table" },
        { t: "Elegí el mes acá.", foco: "#ret-mes" },
        { t: "Con 🖨 reimprimís cualquier certificado, y <b>Descargar CSV</b> te da el listado para el contador o para presentar.", foco: "#ret-csv" },
        { t: "En <b>Pagos → Libro IVA</b> elegís el período y descargás los dos archivos del Libro IVA Digital de Compras (Comprobantes y Alícuotas) para subir a ARCA. Las filas en rojo tienen algo para corregir: sin CUIT, sin punto de venta o montos que no cierran. El período de cada factura, el tipo de comprobante, varias alícuotas y las percepciones se cargan en la factura, en el recuadro <b>Libro IVA</b>.", ir: '#subtabs-pagos .stabbtn[data-sub="libroiva"]', foco: "#liva-cbte" },
        { t: "Alícuotas, mínimos y datos del agente se cambian en <b>⚙ → Tesorería → Retenciones</b>.", foco: "#settings-btn" },
      ] },
      { titulo: "Proveedores y órdenes de compra", pasos: [
        { t: "En <b>Compras → Proveedores</b> buscás por nombre, CUIT o código.", ir: ["#tab-compras", '#subtabs-compras .stabbtn[data-sub="proveedores"]'], foco: "#proveedores-search" },
        { t: "En la ficha del proveedor se define la <b>condición en Ganancias</b> y el <b>régimen</b> (sin régimen no se retiene), si es <b>★ prioritario</b>, si es <b>⛽ de combustible</b> y sus imputaciones habituales. En <b>Email</b> podés poner varios, separados con <b>;</b>.", foco: "#new-proveedor-btn" },
        { t: "En <b>Órdenes de compra</b> registrás lo que se pide; después la factura se puede asociar a la orden.", ir: '#subtabs-compras .stabbtn[data-sub="ocs"]', foco: "#new-oc-btn" },
        { t: "La columna <b>Pago</b> dice si la orden está <b>Sin pagar</b>, con <b>Pago parcial</b> o <b>Pagada</b>: suma lo pagado de sus facturas y los anticipos hechos a cuenta de ella. Adentro de la orden ves el detalle y lo que falta.", foco: "#oc-table" },
        { t: "En <b>Artículos</b> está la base de artículos (código, descripción, unidad y categoría), con cuánto se compró y el último precio. Es la base que va a usar Stock.", ir: '#subtabs-compras .stabbtn[data-sub="articulos"]', foco: "#new-articulo-btn" },
        { t: "Si en la ficha de un proveedor tildás <b>📦 Carga artículos</b>, en sus facturas aparece el bloque de artículos: elegís cada artículo, la cantidad y el precio sin IVA (te propongo el último que se pagó). Si no existe, lo creás ahí mismo. Esto va aparte de la imputación: la factura se puede seguir repartiendo en centros de costo." },
      ] },
      { titulo: "Caja, bancos y cheques", pasos: [
        { t: "En <b>Tesorería → Cuentas</b> ves, por cada caja y banco, el <b>saldo hoy</b>, lo que está <b>a debitar</b> y el <b>saldo proyectado</b>.", ir: ["#tab-tesoreria", '#subtabs-tesoreria .stabbtn[data-sub="cuentas"]'], foco: "#cuentas-table" },
        { t: "Si pagás con un cheque o echeq propio a 30 o 60 días, la plata sale del banco el <b>día de cobro</b>: hasta entonces figura \"a debitar\" y solo baja el saldo proyectado. El gasto, en cambio, cuenta en la fecha de la factura." },
        { t: "En <b>Movimientos</b> cargás entradas y salidas con su concepto de caja (CAN, TR1, CHE…).", ir: '#subtabs-tesoreria .stabbtn[data-sub="movimientos"]', foco: "#new-entrada-btn" },
        { t: "Para pasar plata de una caja o banco a otro (por ejemplo, depositar la recaudación o armar el fondo fijo de una sucursal) usá <b>⇄ Entre cuentas</b>: elegís de dónde sale, dónde entra y el importe, y queda la salida y la entrada juntas. El total de la empresa no cambia, solo dónde está la plata.", foco: "#new-transfer-btn" },
        { t: "Con <b>🏦 Importar bancos</b> subís la planilla de bancos del día (BANCOS_dd-mm.xlsx). Lo que dice Santander o Credicoop va a esa cuenta y lo demás (sucursales, echeqs) al Santander. Los echeqs quedan cargados y la plata recién se ve en el banco en la fecha de cobro. Las retenciones no se cargan, y si subís dos veces la misma planilla lo repetido se saltea.", foco: "#import-bancos-btn" },
        { t: "Los pagos de órdenes de pago generan su salida solos; esos se corrigen desde la orden, no desde acá. Un movimiento mal cargado se <b>anula</b>: queda tachado y deja de sumar al saldo." },
        { t: "En <b>Cartera de cheques</b> están los cheques de terceros: tocá uno para depositarlo o marcarlo rechazado. Los que están en fecha dicen AL COBRO.", ir: '#subtabs-tesoreria .stabbtn[data-sub="cheques"]', foco: "#cheques-table" },
      ] },
    ],
    calidad: [
      { titulo: "Cargar un reclamo de producto", pasos: [
        { t: "Los reclamos de producto terminado (la planilla RG-0802) se cargan en <b>Reclamos de PT</b>.", ir: "#tab-reclamos", foco: "#rq-nuevo" },
        { t: "El reclamo tiene dos partes. La <b>1 · Recepción</b> la carga quien recibe el reclamo: origen, cliente, producto, lote, hora, vencimiento, cantidad, desvío informado, <b>reclamo del cliente</b> y comentarios." },
        { t: "La <b>fecha</b> es siempre la del día en que se carga y no se cambia. Arriba, en gris, ves el <b>número</b> que le va a tocar: se confirma al guardar." },
        { t: "Producto, lote, hora y vencimiento van en la misma línea. Si el vencimiento no se lee, tildá <b>Ilegible / borroso</b>." },
        { t: "Los empleados que Calidad habilitó cargan esa 1ª parte desde el fichaje, con su legajo y PIN, o desde el link <b>Reclamos y acciones de mejora</b> del ingreso. Después no ven el reclamo: el seguimiento es de Calidad." },
        { t: "La <b>2 · Control en fábrica</b> la completa Calidad: desvío real (lo que se comprobó, por ejemplo SIN GUSTO o MG: plástico), envase, lote de envase, tapa, destino, quién controló, observaciones y fotos (van a Google Drive)." },
        { t: "Al terminar, el estado queda <b>Cerrado justificado</b> si el desvío se confirmó, o <b>Cerrado No justificado</b> si no. Mientras tanto queda Abierto." },
        { t: "Arriba filtrás por año, mes, producto, origen, desvío o estado, o buscás un lote. <b>⬇ CSV</b> descarga lo filtrado.", foco: "#rq-f-buscar" },
        { t: "Si un lote junta 3 reclamos o más, aparezco y te propongo abrir una <b>acción de mejora</b> con todo armado." },
      ] },
      { titulo: "Seguir una acción de mejora", pasos: [
        { t: "Las acciones de mejora (no conformidades y planes de acción, la planilla RG-0801) están en <b>Acciones de mejora</b>. De entrada ves las pendientes.", ir: "#tab-ncpac", foco: "#pq-f-estado" },
        { t: "Con <b>+ Nueva acción de mejora</b> cargás el hallazgo con su origen, clasificación y proceso. El número (ej. 12-26) se pone solo al guardar.", foco: "#pq-nuevo" },
        { t: "La ficha sigue los pasos de la planilla: 1 hallazgo, 2 riesgo y causa, 3 corrección, 4 acción correctiva, 5 seguimiento y 6 verificación de eficacia." },
        { t: "En el punto 1 elegís el <b>Responsable de la acción</b>: un empleado con ese permiso. Él completa los puntos <b>2, 3 y 4</b> desde el fichaje (Mis acciones de mejora) y le aparece un aviso con las que tiene pendientes." },
        { t: "Al guardar la acción con un responsable nuevo, <b>le llega un mail</b> con el número, el hallazgo y el link al fichaje (si tiene el email cargado en su ficha de RR.HH.; si no, te aviso para que le avises vos). Si pasa el <b>plazo para responder</b> sin que complete su parte, o vence la fecha límite de la acción, el sistema le manda un recordatorio a él y a Calidad (de lunes a viernes, una vez por semana como mucho)." },
        { t: "En la lista, <b>⏳</b> quiere decir que el responsable todavía no las completó y <b>✍</b> que ya las envió. Al abrirla ves quién y cuándo. Calidad sigue con el seguimiento y la eficacia, y puede corregir todo." },
        { t: "Las fechas límite vencidas se ven en rojo con ⚠. Para pasarla a <b>Cerrada</b> hay que cargar el resultado de la eficacia (o \"No aplica\")." },
        { t: "Desde la ficha la podés <b>🖨 Imprimir</b>. Si se cargó mal, no se borra: se <b>anula</b> con un motivo." },
      ] },
      { titulo: "Muestreo diario (RO-0206)", pasos: [
        { t: "El muestreo diario (la hoja 3 de la tabla de controles, RO-0206) se carga en <b>Muestreo diario</b>: una fila por producción, igual que en la planilla.", ir: "#tab-muestreo", foco: "#mu-nuevo" },
        { t: "Con <b>+ Nuevo muestreo</b> se ponen solos la fecha, la hora y el <b>lote</b> (el día del año). Los valores van agrupados como en la planilla: agua de red, tanque, filtro, agua tratada, lavadora de bidones, ClO₂, llenado, presiones y dispenser." },
        { t: "Lo que tiene número (temperatura, gotas, ClO₂, conductividad…) se escribe; lo que en la planilla se anotaba con la referencia (\"< 5 ppm\", \"sin fugas\", \"OK\"…) se marca <b>Conforme</b> o <b>No conforme</b>. Lo que no se midió ese día (los semanales, por ejemplo) se deja vacío." },
        { t: "Si un valor queda fuera de la referencia se pone en <b>amarillo</b> mientras lo escribís (y en <b>verde</b> si está bien). Anotá en <b>Observaciones</b> qué se hizo (ej. \"se agregan 4 L de binal, se mide una hora después y da 10 gotas\"). Si no lo anotás, te lo pregunto antes de guardar." },
        { t: "La tabla muestra los muestreos como la planilla, con lo que está bien en verde y lo que quedó fuera en amarillo. Arriba ves cuántos tuvieron desvíos y qué parámetro falla más.", foco: "#mu-kpis" },
        { t: "En <b>Por parámetro</b> ves, de cada control, cuántas veces se midió, cuántas dio fuera, el promedio, la última medición y un gráfico chiquito con la banda de referencia.", foco: "#mu-modos" },
        { t: "Los operarios que Calidad habilitó lo cargan desde el <b>fichaje</b> con su legajo y PIN (🧪 Muestreo diario). En la tabla aparecen con 📱." },
        { t: "Los valores de referencia se cambian en <b>⚙ → Calidad</b> (Muestreo diario: valores de referencia) y quién lo carga, en <b>Personal de Calidad</b> (🧪 Carga el muestreo).", foco: "#settings-btn" },
        { t: "Al entrar te aviso si falta cargar el último muestreo, si algún control semanal no se mide hace más de 8 días o si hay desvíos sin observación. <b>⬇ CSV</b> descarga lo filtrado con las columnas de la planilla." },
      ] },
      { titulo: "Reclamos a proveedores y análisis", pasos: [
        { t: "<b>Reclamos a proveedores</b> (RG-0803) reemplaza la hoja 7 de la tabla de controles: cada reclamo con su tipo, insumo, proveedor, hallazgo, la causa que da el proveedor, las acciones y el estado (En gestión / Cerrado).", foco: "#tab-recprov", ir: "#tab-recprov" },
        { t: "<b>Análisis</b> (RO-0203) reemplaza la hoja 11: fecha de envío, tipo, punto de muestreo, laboratorio, certificado, resultado y los valores (sodio, aerobias, coliformes, E. coli, pseudomonas). Filtrás por año, tipo, laboratorio o resultado, y con “Sin informe” ves los que todavía no volvieron.", foco: "#tab-analisis", ir: "#tab-analisis" },
        { t: "En los dos, <b>+ Nuevo</b> para cargar, tocá una fila para corregirla (queda el historial) y <b>⚙ Columnas</b> para cambiar columnas y listas." },
      ] },
      { titulo: "Indicadores de calidad", pasos: [
        { t: "En <b>Indicadores</b> elegís el año y los meses.", ir: "#tab-calidash", foco: "#cd-anio" },
        { t: "Ves los reclamos por mes, el desvío real, los <b>reclamos totales por tipo</b> (Mal gusto, Elemento extraño, Pierde por tapa, Pinchado…, con cuántos se confirmaron), qué reclama el cliente, por producto y los justificados por proveedor de envase y de tapa." },
        { t: "Más abajo, las acciones de mejora por clasificación, estado, proceso y origen, cuántas tienen la acción vencida y qué porcentaje resultó efectivo." },
      ] },
      { titulo: "Quién carga reclamos y acciones", pasos: [
        { t: "Los permisos del personal se dan en <b>⚙ → Calidad → Personal de Calidad</b>.", foco: "#settings-btn" },
        { t: "<b>📝 Carga reclamos</b>: el empleado ve “Cargar un reclamo” en el fichaje (solo la 1ª parte). Si le ponés un <b>origen</b> (Sucursal, Planta, Distribuidor…), sus reclamos salen con ese origen y se filtran por ahí." },
        { t: "<b>🛠 Responsable de acciones</b>: puede ser elegido como responsable de una acción de mejora y completa los puntos 2, 3 y 4 desde el fichaje." },
        { t: "<b>🧪 Carga el muestreo</b>: el operario ve “Muestreo diario” en el fichaje y carga el del día (la fecha es la de hoy)." },
        { t: "Entran con su <b>legajo y PIN</b> (los mismos del fichaje). Los que cargan reclamos no ven los reclamos después; los responsables solo ven sus acciones abiertas." },
        { t: "Los usuarios de Gestión con email que cargan solo la recepción se asignan abajo, en <b>Usuarios de Gestión que cargan reclamos</b>." },
      ] },
      { titulo: "Listas de calidad", pasos: [
        { t: "Los desplegables (productos, desvíos, proveedores de envase y tapa, procesos, responsables…) se cambian en <b>⚙ → Calidad → Listas de calidad</b>.", foco: "#settings-btn" },
        { t: "Si sacás una opción de una lista, los registros que ya la tenían no cambian." },
      ] },
    ],
    sgc: [
      { titulo: "Usar el SGC · Dirección", pasos: [
        { t: "Acá están los registros de la Dirección del sistema de gestión, adecuados a <b>ISO 9001:2026</b>: contexto y FODA (4.1), partes interesadas (4.2), riesgos y oportunidades (6.1), requisitos legales y gestión de cambios (6.3). Reemplazan la planilla SGC_DIRECCION.", foco: "#view-sgc .reg-tabs" },
        { t: "Arriba elegís el registro. Cada uno muestra su código, revisión y la cláusula de la norma que cubre, un resumen que se puede tocar para filtrar y la tabla.", foco: "#view-sgc .reg-resumen" },
        { t: "En <b>Riesgos</b> el NR (P × I) y el nivel se calculan solos, igual que la aceptabilidad residual. La <b>matriz</b> muestra cuántos riesgos hay en cada casillero: tocá uno para ver cuáles son.", foco: "#view-sgc .reg-matriz" },
        { t: "<b>+ Nuevo</b> propone el próximo número (RSG-2027-33, OPT-2027-01…). Tocá una fila para verla completa y corregirla: cada cambio guarda lo que había antes y quién lo hizo. Nada se borra: se anula con el motivo." },
        { t: "En <b>Requisitos legales</b> la columna “Días para vencer” se pone en amarillo a 30 días y en rojo cuando vence." },
        { t: "Con <b>⚙ Columnas</b> se cambian el título, el código, la revisión, las columnas y las opciones de cada lista, sin tocar nada más: sirve para corregirlo en la revisión con la Dirección. Quitar una columna solo la oculta; lo cargado no se pierde." },
        { t: "<b>⬇ CSV</b> descarga lo que se ve, con todas las columnas, para pasarlo a Excel." },
      ] },
    ],
    tableros: [
      { titulo: "Usar los Dashboards", pasos: [
        { t: "Acá están los tableros de todos los módulos. Arriba elegís <b>Resumen</b> o el tablero de cada área.", foco: "#subtabs-tableros" },
        { t: "En el <b>Resumen</b> hay una tarjeta por módulo con su número clave y cuántas alertas tiene. Tocá una tarjeta para ir a su tablero." },
        { t: "En cada tablero leo los indicadores y los comparo con <b>toda la historia</b>: el promedio de los 6 meses anteriores, el mismo mes del año pasado, las tendencias y los récords." },
        { t: "Arriba ves mi conclusión: ✅ lo que va bien, ⚠️ lo que conviene mirar e ℹ️ el contexto. Con <b>🔊 Escuchar</b> te lo explico en voz alta: salgo a caminar por la pantalla y te señalo cada gráfico o tarjeta. Con <b>⏹ Detener</b> me callo." },
        { t: "Con <b>✨ Pedile una opinión con IA</b> escribo un análisis completo de lo que está pasando, con lo bueno, lo que preocupa y qué haría. Queda guardado con la fecha." },
        { t: "En el Resumen y en el tablero de Calidad también están los <b>reclamos totales por tipo</b> de toda la historia, con cuántos van en el año." },
        { t: "El mes en curso aparece más claro en los gráficos porque todavía no terminó. <b>↻ Actualizar</b> vuelve a leer los datos." },
      ] },
    ],
    atencion: [
      { titulo: "Registrar un contacto", pasos: [
        { t: "Cada vez que un cliente llama, escribe por WhatsApp, redes o email, o viene a la oficina, lo anotamos acá, en <b>Comercial › Atención al cliente</b>. Así hay <b>seguimiento</b> y <b>estadísticas</b>. El <b>📊 Tablero comercial</b> está en la pestaña de al lado." },
        { t: "Primero tocá por dónde vino (<b>Canal</b>): queda elegido el último que usaste. Después, <b>qué es</b>: pedido, reclamo, servicio técnico, consulta, alta o baja.", foco: "#ct-carga" },
        { t: "Elegí el <b>motivo</b> y escribí el <b>cliente</b> (te sugiero los que ya están). Si ya se contactó antes, te aviso cuántas veces y si tiene algo pendiente, y completo el teléfono y la dirección." },
        { t: "En los reclamos, el motivo tiene dos grupos: <b>del servicio</b> (no pasó el repartidor, demora, facturación…) y <b>del producto</b>, que son los mismos de Calidad (MG: cloro, EE: insecto, pinchado…). Si elegís uno del producto, elegí el producto y al guardar <b>pasa solo a Calidad</b> como reclamo de PT, con su número." },
        { t: "<b>Derivado a</b>: a qué sector va (se propone solo: Reparto, Servicio técnico, Calidad…). Si queda pendiente, <b>al sector le llega un mail</b> con el caso y un link para responder sin entrar a Gestión. Los emails de cada sector se cargan en <b>✉ Sectores y avisos</b>.", foco: "#ct-derivar-f" },
        { t: "Los reclamos y los servicios técnicos quedan <b>pendientes</b> (para seguirlos); los pedidos y consultas, resueltos. Lo podés cambiar con el tilde antes de guardar." },
        { t: "Con <b>📷 Agregar fotos o archivos</b> sumás la foto del bidón, del remito o lo que mande el cliente. Se guardan en Drive (Comercial › Atención al cliente), van con el reclamo si pasa a Calidad y el sector las ve desde el link del mail. También se agregan después, abriendo el contacto." },
        { t: "Tocá <b>Guardar contacto</b> (o Enter) y queda listo para el siguiente. Si es de otro momento, tocá <b>🕑 cambiar</b> y poné la fecha y hora." },
      ] },
      { titulo: "Seguir los pendientes", pasos: [
        { t: "En <b>Pendientes</b> están los contactos abiertos, del más viejo al más nuevo, con cuánto hace que esperan: en amarillo desde 2 días, en rojo desde 7.", foco: "#ct-modos" },
        { t: "Cuando el sector responde con el link del mail (⏳ en curso o ✅ resuelto, con lo que hizo), se ve en la lista y el contacto cambia de estado solo. Si en 2 días no responde, le llega un recordatorio." },
        { t: "Tocá uno para abrirlo: ves las respuestas del sector y los mails enviados, podés <b>reenviar el aviso</b>, cambiar el estado, el sector y <b>cómo se resolvió</b>. Para resolver un reclamo o un servicio técnico hay que contar qué se hizo." },
        { t: "Si un contacto se cargó mal, abrilo y tocá <b>Anular</b> con el motivo: no se borra, pero deja de contar." },
      ] },
      { titulo: "Ver las estadísticas", pasos: [
        { t: "En <b>Estadísticas</b> elegís el período y ves: cuántos contactos hubo, cuántos reclamos, servicios técnicos, altas y bajas, y cuánto se tarda en resolver.", foco: "#ct-modos" },
        { t: "Abajo: por tipo, por canal, motivos de reclamo y de baja, problemas de los dispensers, días y horarios con más movimiento, clientes que más se contactan y los últimos 12 meses." },
        { t: "Con <b>⬇ CSV</b> te llevás lo filtrado a Excel." },
      ] },
    ],
    comercial: [
      { titulo: "Leer el tablero comercial", pasos: [
        { t: "Arriba elegís qué mirar: <b>$ Facturación</b> o <b>Unidades</b>.", foco: "#medida" },
        { t: "Filtrás por <b>unidad de negocio</b>, <b>año</b> y rango de meses.", foco: "#unidad" },
        { t: "Los indicadores resumen el período y el cumplimiento contra el presupuesto.", foco: "#kpis" },
        { t: "Más abajo: evolución mensual, participación por unidad, cumplimiento, altas y bajas, top productos y principales clientes.", foco: "#evol" },
        { t: "Al final está <b>Atención al cliente</b>: <b>Dispenser FC</b> (máquinas vendidas, repuestos y servicios, que salen solos de la facturación de los productos 32, 36/63 y 37) y las <b>Llamadas del sistema</b> de cada mes.", foco: "#atencion" },
      ] },
      { titulo: "Cargar los datos del mes", pasos: [
        { t: "<b>📄 Cargar facturación del mes</b>: subís el archivo Facturación_&lt;Mes&gt;_&lt;Año&gt; del sistema.", foco: "#factImport" },
        { t: "<b>📊 Cargar presupuesto</b>: la planilla de cumplimiento con las filas PRESUPUESTADO del año.", foco: "#presuImport" },
        { t: "Las altas y bajas de clientes y la lista de clientes se importan desde el botón de su propio cuadro.", foco: "#abImport" },
        { t: "Las <b>llamadas del sistema</b> (DP, RS, BP, NPR y pedidos por canal) salen solas del <b>registro de contactos</b> de Atención al cliente: los meses que tienen contactos cargados muestran la marca “registro”. Para los meses anteriores se cargan a mano con <b>✎ Cargar mes</b>; si el mes ya estaba cargado, se corrige.", foco: "#atCargar" },
      ] },
    ],
    rrhh: [
      { titulo: "Presentismo del día", pasos: [
        { t: "En <b>Inicio → En vivo</b> ves quién está fichado ahora, agrupado por sector, y desde qué hora.", foco: { texto: "En vivo" } },
        { t: "El <b>Dashboard</b> y los <b>Indicadores</b> resumen asistencia, llegadas tarde y horas.", foco: { texto: "Dashboard" } },
      ] },
      { titulo: "Corregir y aprobar fichadas", pasos: [
        { t: "En <b>Asistencia → Corrección de fichadas</b> buscás un empleado y corregís entradas o salidas.", foco: { texto: "Asistencia" } },
        { t: "En <b>Aprobaciones</b> autorizás fichadas fuera de zona u horario, y en <b>Ausencias</b> cargás licencias y faltas." },
        { t: "Si cambiaste un horario, usá <b>Recalcular estados</b> del mes para que se actualicen las llegadas tarde." },
      ] },
      { titulo: "Importar fichadas de los relojes", pasos: [
        { t: "En <b>Asistencia → Importar reloj</b> subís el reporte del reloj (hoja <b>Registros</b> del Sumario.xls) o la <b>planilla de E-S</b> (columnas LEG, FECHA, HORA 1…).", foco: { texto: "Asistencia" } },
        { t: "Los camioneros y la gente de sopladora a veces fichan en <b>dos relojes</b>: subí los dos archivos juntos (o uno y después <b>➕ Sumar otro archivo</b>). Las marcas del mismo legajo se juntan antes de decidir entrada y salida: si entró 8:17 en uno y salió 19:52 en el otro, queda como una jornada." },
        { t: "Cada archivo lleva su ubicación (“reloj en”) y la letra al lado de cada hora dice de qué archivo vino. Los días en amarillo tienen marcas impares: tocá una marca para cambiarla a entrada, salida o descartarla." },
        { t: "Las fichadas que ya estaban cargadas se saltean, así que podés volver a subir los mismos archivos sin duplicar." },
      ] },
      { titulo: "Empleados y horarios", pasos: [
        { t: "En <b>Personal → Empleados</b> das de alta, editás datos, asignás horario, sector y ubicaciones, y reseteás el PIN.", foco: { texto: "Personal" } },
        { t: "Los horarios se arman en <b>Personal → Horarios</b>; las ubicaciones donde se puede fichar, en <b>Configuración → Ubicaciones</b>." },
      ] },
      { titulo: "Cómo fichan los empleados", pasos: [
        { t: "Los empleados fichan desde el celular en <b>anafergestion.netlify.app/fichaje/</b> con su legajo y PIN." },
        { t: "La primera vez conviene que agreguen la página a la pantalla de inicio. Si cambian de celular, aparece como dispositivo nuevo en <b>Reportes y control → Dispositivos</b>.", foco: { texto: "Reportes y control" } },
        { t: "Los que trabajan en un escritorio pueden fichar <b>desde su computadora</b>, sin GPS: en la ficha del empleado elegís “Ficha con: Su computadora”. La primera vez que ficha desde una PC queda pendiente y la aprobás en <b>Dispositivos → Computadoras para fichar</b>. Desde otra PC no puede fichar." },
        { t: "Desde el fichaje el empleado también ve su historial, pide <b>vacaciones y ausencias</b> y, si Calidad lo habilitó, carga reclamos, el muestreo diario o completa sus acciones de mejora." },
        { t: "Los empleados de sucursal cargan además el <b>stock de su sucursal</b> (📦), en una pantalla igual a la planilla, y confirman con <b>Lo recibí</b> los envíos que les llegan de la planta. La sucursal sale sola del <b>local asignado</b> en su ficha; en Gestión › Logística › Stock de sucursales › 👥 Personal se puede cambiar." },
      ] },
      { titulo: "Horarios con horas extras propias", pasos: [
        { t: "En <b>Personal → Horarios</b> armás los horarios. Hay modelos como <b>Camioneros</b>: L a V de 8 a 16, de 16 a 21 al 50% y, si pasa las 21, todo desde las 16 al 100%; sábado de 8 a 12, de 12 a 13 al 50% y después al 100%.", foco: { texto: "Personal" } },
        { t: "Con <b>descanso</b> (por ejemplo 12 h entre jornadas), si el empleado terminó tarde, al otro día puede entrar más tarde y no figura como llegada tarde. Una jornada que cruza la medianoche cuenta para el día en que entró." },
        { t: "Con <b>Turno rotativo por semana</b> el horario cambia semana por medio (por ejemplo, una semana de 9 a 17 y la otra de 10 a 18)." },
        { t: "Las horas al 50% y al 100% salen en <b>Reportes y control → Exportar a Excel → ⏱ Jornadas y horas extras</b>." },
      ] },
      { titulo: "Vacaciones", pasos: [
        { t: "En <b>Asistencia → Vacaciones</b> cargás los días de cada empleado por período: de a uno o con la <b>subida anual</b> de la planilla (legajo, nombre y días). Antes de cargar te muestra qué coincide y qué no.", foco: { texto: "Asistencia" } },
        { t: "El empleado pide sus vacaciones desde el fichaje: ve cuántos días le quedan y no puede pedir más. Las aprueba su responsable o RR.HH. en <b>Ausencias</b>." },
        { t: "A los que no piden por la app (en la ficha: “pide vacaciones por la app” sin tildar) se las cargás vos con <b>+ Cargar vacaciones</b>." },
        { t: "En <b>Inicio → Mapa de vacaciones</b> ves de un vistazo, por sector, quién está de vacaciones el día que elijas y el calendario del mes." },
      ] },
      { titulo: "Licencias y vencimientos de documentos", pasos: [
        { t: "Para <b>enfermedad</b> o una <b>licencia especial</b>, el empleado la pide desde el fichaje y le saca una foto al certificado (o lo sube después). En <b>Ausencias</b> ves “📎 Ver certificado” o “Falta certificado”." },
        { t: "En <b>Personal → Vencimientos</b> están los documentos vencidos o por vencer, los obligatorios que faltan y las licencias sin certificado.", foco: { texto: "Personal" } },
        { t: "En <b>⚙ Obligatorios por sector</b> definís qué pide cada sector (licencia de conducir y psicofísico para Logística, carnet de manipulador para Producción, ART para todos) y con cuántos días de aviso." },
        { t: "El vencimiento se carga en la ficha del empleado al subir el documento. Cuando algo vence, te aviso al entrar al panel." },
        { t: "Los documentos y los certificados se guardan en la unidad compartida <b>Gestión Anafer</b> de Google Drive, en RR.HH. › Legajos, con una carpeta por empleado (“123 - Pérez, Juan”). Desde el panel se abren sin enlaces públicos; si se borra uno, queda 30 días en la papelera de la unidad." },
        { t: "Si en Vencimientos aparece el aviso de documentos en el <b>almacenamiento anterior de Supabase</b>, tocá <b>Pasar a Google Drive</b> y los muevo todos a sus carpetas." },
      ] },
    ],
  };
  var NOMBRES = { inicio: "Inicio", logistica: "Logística", administracion: "Administración", calidad: "Calidad", sgc: "SGC · Dirección", tableros: "Dashboards", atencion: "Comercial · Atención al cliente", comercial: "Comercial", rrhh: "Recursos Humanos" };

  // ---------------- El sifón ----------------
  var sifN = 0;
  // opts.senala: el brazo derecho estirado con un puntero (para señalar en pantalla).
  function sifon(traje, tam, opts) {
    var t = traje || "inicio";
    var senala = !!(opts && opts.senala);
    var u = "sif" + (++sifN); // ids únicos: un degradado dentro de algo oculto no se dibuja
    var accesorios = "";
    if (t === "logistica") accesorios =
      // chaleco reflectivo
      '<path d="M33 112 Q33 104 42 102 L50 102 L50 166 L36 166 Q33 166 33 160 Z" fill="#ff7a1a"/>' +
      '<path d="M87 112 Q87 104 78 102 L70 102 L70 166 L84 166 Q87 166 87 160 Z" fill="#ff7a1a"/>' +
      '<rect x="33" y="132" width="17" height="5" fill="#f4f7c4"/><rect x="70" y="132" width="17" height="5" fill="#f4f7c4"/>' +
      '<rect x="33" y="146" width="17" height="5" fill="#f4f7c4"/><rect x="70" y="146" width="17" height="5" fill="#f4f7c4"/>' +
      // casco
      '<path d="M38 22 Q60 -2 82 22 Z" fill="#ffc81e" stroke="#c99400" stroke-width="2"/><rect x="33" y="20" width="54" height="6" rx="3" fill="#ffc81e" stroke="#c99400" stroke-width="2"/><rect x="57" y="6" width="6" height="15" rx="2" fill="#e6b000"/>';
    if (t === "administracion") accesorios =
      // anteojos
      '<circle cx="50" cy="82" r="8" fill="none" stroke="#2b2b2b" stroke-width="2.5"/><circle cx="70" cy="82" r="8" fill="none" stroke="#2b2b2b" stroke-width="2.5"/><path d="M58 82 L62 82" stroke="#2b2b2b" stroke-width="2.5"/>' +
      // moño
      '<path d="M60 112 L49 106 L49 118 Z M60 112 L71 106 L71 118 Z" fill="#1472cc"/><circle cx="60" cy="112" r="3.2" fill="#0d4f91"/>' +
      // calculadora en la mano
      '<g transform="translate(92 120) rotate(8)"><rect x="0" y="0" width="20" height="26" rx="3" fill="#3a3f47"/><rect x="3" y="3" width="14" height="6" rx="1" fill="#b8e0b0"/>' +
      '<g fill="#d7dbe0"><rect x="3" y="12" width="4" height="3"/><rect x="8" y="12" width="4" height="3"/><rect x="13" y="12" width="4" height="3"/><rect x="3" y="17" width="4" height="3"/><rect x="8" y="17" width="4" height="3"/><rect x="13" y="17" width="4" height="3" fill="#e1251b"/></g></g>';
    if (t === "atencion") t = "comercial";
    if (t === "comercial") accesorios =
      // corbata
      '<path d="M55 106 L65 106 L63 114 L67 150 L60 159 L53 150 L57 114 Z" fill="#e1251b" stroke="#a5140c" stroke-width="1"/>' +
      '<path d="M48 103 L60 110 L72 103" fill="none" stroke="#fff" stroke-width="3.5" stroke-linejoin="round"/>' +
      // maletín
      '<g transform="translate(90 132)"><rect x="0" y="6" width="26" height="20" rx="3" fill="#7a4a24" stroke="#4e2f15" stroke-width="1.5"/><path d="M8 6 V2 H18 V6" fill="none" stroke="#4e2f15" stroke-width="2"/><rect x="11" y="13" width="4" height="4" fill="#e8c35a"/></g>';
    if (t === "rrhh") accesorios =
      // credencial
      '<path d="M44 102 L60 130 L76 102" fill="none" stroke="#e1251b" stroke-width="2.5"/><rect x="51" y="128" width="18" height="24" rx="3" fill="#fff" stroke="#9aa3ad" stroke-width="1.5"/>' +
      '<circle cx="60" cy="136" r="4" fill="#9aa3ad"/><rect x="54" y="143" width="12" height="2" fill="#9aa3ad"/><rect x="55" y="147" width="10" height="2" fill="#c9cfd5"/>' +
      // planilla
      '<g transform="translate(92 118) rotate(6)"><rect x="0" y="0" width="22" height="28" rx="2" fill="#f5e6c8" stroke="#a88b55" stroke-width="1.5"/><rect x="7" y="-3" width="8" height="5" rx="1" fill="#8d8f93"/>' +
      '<path d="M4 9 H18 M4 14 H18 M4 19 H14" stroke="#a88b55" stroke-width="1.5"/><path d="M4 23 l2 2 l4 -4" stroke="#16a34a" stroke-width="2" fill="none"/></g>';
    if (t === "calidad") accesorios =
      // guardapolvo blanco con solapas y bolsillo con lapicera
      '<path d="M32 112 Q32 103 44 101 L54 101 L50 170 L36 170 Q32 170 32 164 Z" fill="#fbfdff" stroke="#c9d3dc" stroke-width="1.5"/>' +
      '<path d="M88 112 Q88 103 76 101 L66 101 L70 170 L84 170 Q88 170 88 164 Z" fill="#fbfdff" stroke="#c9d3dc" stroke-width="1.5"/>' +
      '<path d="M44 101 L54 101 L50 122 Z M76 101 L66 101 L70 122 Z" fill="#e6edf3"/>' +
      '<rect x="72" y="134" width="12" height="10" rx="1.5" fill="#eef3f7" stroke="#c9d3dc"/><rect x="76" y="128" width="2.4" height="10" rx="1" fill="#1472cc"/>' +
      // cofia (gorro de red)
      '<path d="M37 25 Q60 2 83 25 Q60 31 37 25 Z" fill="#eaf4ff" stroke="#9fb7d1" stroke-width="1.5"/>' +
      '<g fill="#b9cde2"><circle cx="50" cy="17" r="1.2"/><circle cx="60" cy="13" r="1.2"/><circle cx="70" cy="17" r="1.2"/><circle cx="55" cy="22" r="1.2"/><circle cx="65" cy="22" r="1.2"/></g>' +
      // lupa en la mano
      '<g transform="translate(92 110)"><path d="M17 18 L28 31" stroke="#7a4a24" stroke-width="5" stroke-linecap="round"/><circle cx="10" cy="10" r="9.5" fill="rgba(190,225,255,.55)" stroke="#5b6670" stroke-width="3"/>' +
      '<path d="M5 7 Q8 3 12 3" stroke="#fff" stroke-width="2" fill="none" stroke-linecap="round"/></g>';
    if (t === "tableros") accesorios =
      // saco azul con corbata y un puntero señalando un gráfico
      '<path d="M32 112 Q32 103 44 101 L54 101 L50 170 L36 170 Q32 170 32 164 Z" fill="#1e3a7b"/>' +
      '<path d="M88 112 Q88 103 76 101 L66 101 L70 170 L84 170 Q88 170 88 164 Z" fill="#1e3a7b"/>' +
      '<path d="M56 104 L64 104 L62 112 L65 140 L60 147 L55 140 L58 112 Z" fill="#0d9488"/>' +
      // gorra de analista con visera y credencial "DATA"
      '<path d="M39 24 Q60 6 81 24 Z" fill="#0d9488" stroke="#0a6e66" stroke-width="1.5"/><path d="M78 23 Q92 22 98 27 L80 27 Z" fill="#0a6e66"/><circle cx="60" cy="10" r="2.6" fill="#0a6e66"/>' +
      (senala ? '' :
      '<g transform="translate(90 98)"><rect x="0" y="0" width="28" height="22" rx="3" fill="#fff" stroke="#9aa3ad" stroke-width="1.5"/>' +
      '<rect x="5" y="12" width="4" height="6" fill="#2ba9e0"/><rect x="12" y="8" width="4" height="10" fill="#0d9488"/><rect x="19" y="4" width="4" height="14" fill="#e1251b"/></g>');
    var saluda = !(t === "administracion" || t === "comercial" || t === "rrhh" || t === "calidad" || t === "tableros");
    return '<svg class="sif-svg' + (senala ? ' sif-senalando' : '') + '" viewBox="0 0 120 190" width="' + (tam || 110) + '" height="' + Math.round((tam || 110) * 190 / 120) + '" aria-hidden="true" style="overflow:visible">' +
      '<defs><linearGradient id="' + u + 'M" x1="0" x2="1"><stop offset="0" stop-color="#8e969e"/><stop offset=".45" stop-color="#eef1f4"/><stop offset="1" stop-color="#7d858d"/></linearGradient>' +
      '<linearGradient id="' + u + 'V" x1="0" x2="1"><stop offset="0" stop-color="#7fc3dc"/><stop offset=".35" stop-color="#cdeef8"/><stop offset="1" stop-color="#5fa9c6"/></linearGradient></defs>' +
      // brazo izquierdo
      '<path d="M32 118 Q16 128 18 146" fill="none" stroke="#7d858d" stroke-width="5" stroke-linecap="round"/><circle cx="18" cy="148" r="6" fill="#eef1f4" stroke="#7d858d" stroke-width="2"/>' +
      // brazo derecho (saluda o sostiene)
      (senala
        ? '<g class="sif-brazo-puntero"><path d="M88 116 Q102 112 110 104" fill="none" stroke="#7d858d" stroke-width="5" stroke-linecap="round"/>' +
          '<path d="M110 104 L150 84" stroke="#6b4a2b" stroke-width="3.2" stroke-linecap="round"/><circle cx="151" cy="83.5" r="3.6" fill="#e1251b"/>' +
          '<circle cx="110" cy="104" r="6" fill="#eef1f4" stroke="#7d858d" stroke-width="2"/></g>'
        : saluda
        ? '<g class="sif-saludo"><path d="M88 118 Q104 106 104 90" fill="none" stroke="#7d858d" stroke-width="5" stroke-linecap="round"/><circle cx="104" cy="87" r="6" fill="#eef1f4" stroke="#7d858d" stroke-width="2"/></g>'
        : '<path d="M88 118 Q100 124 98 134" fill="none" stroke="#7d858d" stroke-width="5" stroke-linecap="round"/>') +
      // botella
      '<rect x="30" y="56" width="60" height="122" rx="22" fill="url(#' + u + 'V)" stroke="#3f7f99" stroke-width="2.5"/>' +
      '<rect x="36" y="64" width="7" height="96" rx="3.5" fill="#fff" opacity=".45"/>' +
      '<g class="sif-burbujas" fill="#fff" opacity=".8"><circle cx="72" cy="160" r="2.5"/><circle cx="64" cy="168" r="1.8"/><circle cx="78" cy="150" r="1.6"/></g>' +
      // cabeza metálica, pico y palanca
      '<path d="M86 34 Q104 30 108 22 L112 26 Q106 40 86 44 Z" fill="url(#' + u + 'M)" stroke="#5f666d" stroke-width="1.5"/>' +
      '<path d="M40 26 L80 26 L84 58 L36 58 Z" fill="url(#' + u + 'M)" stroke="#5f666d" stroke-width="2"/>' +
      '<path d="M30 40 L12 46 L14 52 L36 46 Z" fill="url(#' + u + 'M)" stroke="#5f666d" stroke-width="1.5"/>' +
      '<rect x="44" y="20" width="32" height="8" rx="3" fill="url(#' + u + 'M)" stroke="#5f666d" stroke-width="1.5"/>' +
      // cara
      '<circle cx="50" cy="82" r="4.2" fill="#1f2a33"/><circle cx="70" cy="82" r="4.2" fill="#1f2a33"/>' +
      '<circle cx="51.4" cy="80.6" r="1.3" fill="#fff"/><circle cx="71.4" cy="80.6" r="1.3" fill="#fff"/>' +
      '<circle cx="43" cy="91" r="4" fill="#f59ab0" opacity=".55"/><circle cx="77" cy="91" r="4" fill="#f59ab0" opacity=".55"/>' +
      '<path class="sif-boca" d="M52 92 Q60 100 68 92" fill="none" stroke="#1f2a33" stroke-width="2.6" stroke-linecap="round"/>' +
      accesorios + "</svg>";
  }

  // ---------------- Estilos ----------------
  var css = "" +
    ".ayuda-btn{position:fixed;right:18px;bottom:18px;z-index:9000;border:none;background:#fff;border-radius:999px;box-shadow:0 8px 24px -8px rgba(0,0,0,.35);padding:6px 14px 6px 6px;display:flex;align-items:center;gap:6px;cursor:pointer;font:600 13px system-ui,-apple-system,Segoe UI,sans-serif;color:#18160f}" +
    ".ayuda-btn .sif-svg{height:46px;width:auto}" +
    ".ayuda-btn:hover{transform:translateY(-1px)}" +
    // Con una ventana abierta (factura, configuración...) el botón sube arriba
    // a la derecha y queda solo el sifón, para no tapar Guardar / Listo.
    "body:has(.overlay.show) .ayuda-btn{top:6px;bottom:auto;right:6px;padding:3px;box-shadow:0 4px 12px -4px rgba(0,0,0,.35)}" +
    "body:has(.overlay.show) .ayuda-btn span{display:none}" +
    "body:has(.overlay.show) .ayuda-btn .sif-svg{height:34px}" +
    ".ayuda-btn[hidden],.ayuda-panel[hidden]{display:none}" +
    ".ayuda-panel{position:fixed;right:18px;bottom:18px;z-index:9001;width:360px;max-width:calc(100vw - 32px);max-height:calc(100vh - 36px);overflow:auto;background:#fff;color:#18160f;border-radius:16px;box-shadow:0 18px 48px -12px rgba(0,0,0,.4);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif}" +
    ".ayuda-top{display:flex;gap:10px;align-items:flex-end;padding:14px 14px 0}" +
    ".ayuda-top .sif-svg{flex:none;animation:sifFlota 4.5s ease-in-out infinite}" +
    ".ayuda-globo{position:relative;background:#f0eee6;border-radius:12px;padding:10px 12px;margin-bottom:26px;flex:1}" +
    ".ayuda-globo:after{content:'';position:absolute;left:-8px;bottom:14px;border:8px solid transparent;border-right-color:#f0eee6;border-left:0}" +
    ".ayuda-area{font-size:11px;text-transform:uppercase;letter-spacing:.06em;color:#8d8877;font-weight:700;margin-bottom:2px}" +
    ".ayuda-x{position:absolute;top:8px;right:10px;border:none;background:none;font-size:18px;cursor:pointer;color:#8d8877}" +
    ".ayuda-cuerpo{padding:4px 14px 14px}" +
    ".ayuda-lista{display:flex;flex-direction:column;gap:6px}" +
    ".ayuda-lista button{text-align:left;border:1px solid rgba(24,22,15,.12);background:#fff;border-radius:10px;padding:9px 12px;cursor:pointer;font:inherit;color:inherit}" +
    ".ayuda-lista button:hover{border-color:#1472cc;background:#f3f8fd}" +
    ".ayuda-lista small{display:block;color:#8d8877;font-size:12px}" +
    ".ayuda-nav{display:flex;justify-content:space-between;align-items:center;gap:8px;margin-top:10px}" +
    ".ayuda-nav button{border:1px solid rgba(24,22,15,.15);background:#fff;border-radius:9px;padding:7px 12px;cursor:pointer;font:600 13px system-ui,sans-serif;color:#18160f}" +
    ".ayuda-nav button.pri{background:#1472cc;border-color:#1472cc;color:#fff}" +
    ".ayuda-nav button:disabled{opacity:.4;cursor:default}" +
    ".ayuda-puntos{display:flex;gap:4px}.ayuda-puntos i{width:7px;height:7px;border-radius:50%;background:#d8d4c8}.ayuda-puntos i.on{background:#1472cc}" +
    ".ayuda-foco{outline:3px solid #ff7a1a !important;outline-offset:3px;border-radius:6px;animation:ayudaPulso 1.2s ease-in-out infinite;position:relative;z-index:61}" +
    ".ayuda-nota{font-size:12px;color:#8d8877;margin-top:6px}" +
    ".sif-saludo{transform-origin:88px 118px;animation:sifSaludo 2.8s ease-in-out infinite}" +
    ".sif-burbujas circle{animation:sifBurbuja 3.6s linear infinite}.sif-burbujas circle:nth-child(2){animation-delay:1.2s}.sif-burbujas circle:nth-child(3){animation-delay:2.4s}" +
    ".ayuda-panel.hablando .ayuda-top .sif-boca{transform-box:fill-box;transform-origin:center top;animation:sifHabla .22s ease-in-out infinite alternate}" +
    ".ayuda-opc{display:flex;flex-wrap:wrap;align-items:center;gap:6px;margin-top:10px;padding-top:8px;border-top:1px dashed rgba(24,22,15,.12)}" +
    ".ayuda-opc button{border:1px solid rgba(24,22,15,.15);background:transparent;border-radius:999px;padding:3px 10px;font:12px system-ui,sans-serif;cursor:pointer;color:inherit}" +
    ".ayuda-opc .ayuda-nota{margin:0}" +
    ".ayuda-sug{position:fixed;right:18px;bottom:18px;z-index:9002;width:400px;max-width:calc(100vw - 32px);max-height:calc(100vh - 36px);display:flex;flex-direction:column;background:#fff;color:#18160f;border-radius:16px;box-shadow:0 18px 48px -12px rgba(0,0,0,.45);font:14px/1.45 system-ui,-apple-system,Segoe UI,sans-serif;border:2px solid #ffc81e;animation:sugEntra .35s ease-out}" +
    ".ayuda-sug[hidden]{display:none}" +
    ".ayuda-sug .ayuda-top .sif-svg{animation:sifFlota 4.5s ease-in-out infinite}" +
    ".ayuda-sug .ayuda-area{color:#b58300}" +
    ".ayuda-sug-cuerpo{padding:0 14px;overflow:auto;flex:1 1 auto;min-height:0}" +
    ".ayuda-sug-cuerpo:empty{display:none}" +
    ".ayuda-sug-btns{display:flex;flex-wrap:wrap;gap:6px;justify-content:flex-end;padding:10px 14px 14px}" +
    ".ayuda-sug-btns button{border:1px solid rgba(24,22,15,.15);background:#fff;border-radius:9px;padding:7px 12px;cursor:pointer;font:600 13px system-ui,sans-serif;color:#18160f}" +
    ".ayuda-sug-btns button.pri{background:#1472cc;border-color:#1472cc;color:#fff}" +
    ".ayuda-sug-btns button.sec{border:none;background:none;color:#8d8877;font-weight:500;padding:7px 6px}" +
    ".ayuda-sug-btns button:disabled{opacity:.5;cursor:default}" +
    ".sug-fechas{display:flex;flex-direction:column;gap:6px;margin:4px 0 6px}" +
    ".sug-mes{font-size:11px;text-transform:uppercase;letter-spacing:.05em;color:#8d8877;font-weight:700;margin-bottom:2px}" +
    ".sug-dias{display:flex;flex-wrap:wrap;gap:4px}" +
    ".sug-dias label{display:inline-flex;align-items:center;gap:3px;border:1px solid rgba(24,22,15,.15);border-radius:999px;padding:2px 8px 2px 4px;font-size:12px;cursor:pointer;user-select:none}" +
    ".sug-dias label.off{opacity:.45;text-decoration:line-through}" +
    ".sug-dias label.fer{border-color:#e1251b;color:#e1251b}" +
    ".sug-lista{margin:4px 0 6px;padding:0;list-style:none;display:flex;flex-direction:column;gap:6px}" +
    ".sug-lista li{display:flex;align-items:center;gap:8px;border:1px solid rgba(24,22,15,.1);border-radius:10px;padding:7px 10px}" +
    ".sug-lista li span{flex:1}.sug-lista li small{display:block;color:#8d8877}" +
    ".sug-lista li button{border:1px solid rgba(24,22,15,.15);background:#fff;border-radius:8px;padding:4px 9px;cursor:pointer;font:600 12px system-ui,sans-serif;color:#1472cc}" +
    ".sug-lista li button.x{color:#8d8877;font-weight:500}" +
    ".sug-nota{font-size:12px;color:#8d8877;margin:4px 0}" +
    "@keyframes sugEntra{from{transform:translateY(16px);opacity:0}to{transform:none;opacity:1}}" +
    "@keyframes sifHabla{from{transform:scaleY(1)}to{transform:scaleY(2.2)}}" +
    "@keyframes sifFlota{0%,100%{transform:translateY(0)}50%{transform:translateY(-4px)}}" +
    "@keyframes sifSaludo{0%,100%{transform:rotate(0)}50%{transform:rotate(-14deg)}}" +
    "@keyframes sifBurbuja{0%{transform:translateY(0);opacity:0}15%{opacity:.85}100%{transform:translateY(-95px);opacity:0}}" +
    "@keyframes ayudaPulso{0%,100%{outline-color:#ff7a1a}50%{outline-color:rgba(255,122,26,.25)}}" +
    "@media (prefers-reduced-motion: reduce){.ayuda-top .sif-svg,.sif-saludo,.sif-burbujas circle,.ayuda-foco,.ayuda-panel.hablando .ayuda-top .sif-boca{animation:none}}" +
    "@media (max-width:520px){.ayuda-sug{right:8px;left:8px;bottom:8px;width:auto;max-width:none}.ayuda-panel{right:8px;left:8px;bottom:8px;width:auto;max-width:none}.ayuda-btn{right:10px;bottom:10px}}" +
    "@media (prefers-color-scheme: dark){.ayuda-sug,.ayuda-sug-btns button,.sug-lista li button{background:#23211c;color:#f2efe6}.ayuda-sug .ayuda-globo{background:#2f2c25}.ayuda-panel,.ayuda-btn{background:#23211c;color:#f2efe6}.ayuda-globo{background:#2f2c25}.ayuda-globo:after{border-right-color:#2f2c25}.ayuda-lista button,.ayuda-nav button{background:#23211c;color:#f2efe6;border-color:rgba(255,255,255,.15)}.ayuda-lista button:hover{background:#2b3440}}";

  // ---------------- Lógica ----------------
  var estado = { circuito: null, paso: 0 };
  var btn, panel, focoActual = null;
  var sugEl = null, sugCola = [], sugActual = null;

  function areaActual() {
    var a = (document.body && document.body.dataset.area) || (scriptTag && scriptTag.dataset.area) || "";
    return CIRCUITOS[a] ? a : "inicio";
  }
  function loginVisible() {
    var l = document.getElementById("login-overlay");
    return !!(l && l.classList.contains("show"));
  }
  function visible(el) { return !!(el && el.offsetParent !== null && getComputedStyle(el).visibility !== "hidden"); }
  function buscar(f) {
    if (!f) return null;
    if (typeof f === "string") return document.querySelector(f);
    if (f.texto) {
      var cands = document.querySelectorAll("button, a, [role=tab], h2, h3, label");
      for (var i = 0; i < cands.length; i++) {
        var tx = (cands[i].textContent || "").replace(/\s+/g, " ").trim();
        if ((tx === f.texto || tx.indexOf(f.texto) === 0) && visible(cands[i])) return cands[i];
      }
    }
    return null;
  }
  function quitarFoco() { if (focoActual) focoActual.classList.remove("ayuda-foco"); focoActual = null; }

  // ---------------- Voz y ritmo ----------------
  // Sifoncito lee cada paso en voz alta (voz del navegador, en español) y en
  // modo "Reproducir" pasa solo al siguiente cuando termina de hablar, con una
  // pausa para mirar la pantalla. Se puede pausar, silenciar o ir a mano.
  function ls(k, def) { try { var v = localStorage.getItem(k); return v == null ? def : v; } catch (e) { return def; } }
  function lsSet(k, v) { try { localStorage.setItem(k, v); } catch (e) {} }
  var vozOn = ls("ayuda_voz", "1") === "1";
  var lento = ls("ayuda_lento", "0") === "1";
  var vozElegida = null, timers = [], hablando = false, finHablar = null;
  var hayVoz = typeof window.speechSynthesis !== "undefined" && typeof window.SpeechSynthesisUtterance !== "undefined";
  // Voz del navegador (respaldo): preferimos una voz de MUJER en español de
  // Argentina / Latinoamérica, y las "naturales" (Edge: "Elena Online (Natural)").
  var MUJERES = /elena|paloma|sabina|helena|laura|dalia|paulina|m[oó]nica|valentina|camila|isabela|isabella|lupe|penélope|penelope|conchita|lucia|lucía|marisol|soledad|salome|salomé|female|mujer|google español de estados unidos/i;
  var VARONES = /tom[aá]s|jorge|pablo|ra[uú]l|[aá]lvaro|diego|enrique|juan|carlos|gonzalo|\bmale\b|hombre/i;
  function elegirVoz() {
    if (!hayVoz) return null;
    var vs = window.speechSynthesis.getVoices() || [];
    var pref = ["es-ar", "es-419", "es-us", "es-mx", "es-co", "es-cl", "es-uy", "es-es", "es"];
    var mejor = null, puntos = -1e9;
    vs.forEach(function (v) {
      var lang = (v.lang || "").replace("_", "-").toLowerCase();
      var i = pref.findIndex(function (p) { return lang.indexOf(p) === 0; });
      if (i === -1) return;
      var n = v.name || "";
      var pts = (pref.length - i) * 10;
      if (MUJERES.test(n)) pts += 60;
      if (VARONES.test(n)) pts -= 80;
      if (/natural|online|neural|premium|enhanced|google/i.test(n)) pts += 25;
      if (pts > puntos) { puntos = pts; mejor = v; }
    });
    return mejor;
  }
  if (hayVoz) {
    vozElegida = elegirVoz();
    try { window.speechSynthesis.addEventListener("voiceschanged", function () { vozElegida = elegirVoz(); }); } catch (e) {}
  }
  function textoPlano(html) {
    var d = document.createElement("div"); d.innerHTML = html;
    return (d.textContent || "")
      .replace(/[✨💡📄📊🖨🫧★☰⌂⚙‹›→]/g, " ").replace(/÷/g, " dividido ")
      .replace(/_/g, " ").replace(/[<>]/g, " ").replace(/\s+/g, " ").trim();
  }
  function limpiarTimers() { timers.forEach(clearTimeout); timers = []; }
  function callar() {
    limpiarTimers();
    turno = null;
    if (audioActual) { try { audioActual.pause(); } catch (e) {} audioActual = null; }
    if (hayVoz) { try { window.speechSynthesis.cancel(); } catch (e) {} }
    hablando = false; if (panel) panel.classList.remove("hablando");
    var f = finHablar; finHablar = null; if (f) f(false);   // quien pidió hablar() se entera de que lo cortaron
  }
  function esperar(ms, fn) { timers.push(setTimeout(fn, ms)); }
  function tiempoLectura(txt) { return Math.max(4500, txt.length * (lento ? 85 : 65)); }
  // ---- Voz de Sifoncito ----
  // Primero la voz "de verdad" que arma el servidor (mujer, español de
  // Argentina del interior; la app la registra con AyudaAnafer.usarVozServidor).
  // Si no está configurada o falla, la voz del navegador como respaldo.
  var vozServidor = null, servidorCaidoHasta = 0, cacheAudio = {}, ordenCache = [], audioActual = null, turno = null;
  function servidorListo() { return !!vozServidor && Date.now() >= servidorCaidoHasta; }
  function pedirAudio(txt) {
    if (!servidorListo() || !txt) return Promise.resolve(null);
    if (cacheAudio[txt]) return cacheAudio[txt];
    var p = Promise.resolve().then(function () { return vozServidor(txt); }).then(function (r) {
      if (!r || !r.audio) throw new Error("sin audio");
      var bin = atob(r.audio), arr = new Uint8Array(bin.length);
      for (var i = 0; i < bin.length; i++) arr[i] = bin.charCodeAt(i);
      return URL.createObjectURL(new Blob([arr], { type: r.tipo || "audio/mpeg" }));
    }).catch(function () {
      servidorCaidoHasta = Date.now() + 5 * 60000; // no insiste por 5 minutos: usa la del navegador
      delete cacheAudio[txt];
      return null;
    });
    cacheAudio[txt] = p; ordenCache.push(txt);
    if (ordenCache.length > 120) delete cacheAudio[ordenCache.shift()];
    return p;
  }
  function precargar(html) { pedirAudio(textoPlano(html)); }
  // Dice txt; alEmpezar() cuando empieza a sonar; alTerminar(ok): ok=false si lo cortaron.
  function pronunciar(txt, alEmpezar, alTerminar) {
    var yo = {}; turno = yo;
    var listo = false;
    var terminar = function (ok) { if (listo || turno !== yo) return; listo = true; turno = null; audioActual = null; if (alTerminar) alTerminar(ok); };
    var empezo = function () { if (turno === yo && alEmpezar) alEmpezar(); };
    var porNavegador = function () {
      if (turno !== yo) return;
      audioActual = null;
      if (!hayVoz) { empezo(); esperar(tiempoLectura(txt), function () { terminar(true); }); return; }
      esperar(120, function () { // Chrome a veces no habla si se llama justo después de cancel()
        if (turno !== yo) return;
        try {
          var u = new SpeechSynthesisUtterance(txt);
          if (vozElegida) u.voice = vozElegida;
          u.lang = vozElegida ? vozElegida.lang : "es-AR";
          u.rate = lento ? 0.85 : 1; u.pitch = 1.08;
          u.onstart = empezo;
          u.onend = function () { terminar(true); };
          u.onerror = function (ev) { var e = ev && ev.error; terminar(!(e === "interrupted" || e === "canceled")); };
          window.speechSynthesis.speak(u);
          esperar(tiempoLectura(txt) + 6000, function () { terminar(true); }); // seguro
        } catch (e) { esperar(tiempoLectura(txt), function () { terminar(true); }); }
      });
    };
    pedirAudio(txt).then(function (url) {
      if (turno !== yo) return;
      if (!url) { porNavegador(); return; }
      var a = new Audio(url); audioActual = a;
      a.playbackRate = lento ? 0.9 : 1;
      a.onplaying = empezo;
      a.onended = function () { terminar(true); };
      a.onerror = function () { if (audioActual === a) porNavegador(); };
      var pr = a.play();
      if (pr && pr.catch) pr.catch(function () { if (audioActual === a) porNavegador(); });
      esperar(tiempoLectura(txt) * 2 + 15000, function () { terminar(true); }); // seguro
    });
  }
  // Habla (si corresponde) y después llama a fn; si la voz está apagada, espera el tiempo de lectura.
  function decir(html, fn) {
    var txt = textoPlano(html);
    if (!vozOn || (!hayVoz && !servidorListo())) { if (fn) esperar(tiempoLectura(txt), fn); return; }
    pronunciar(txt, function () { hablando = true; if (panel) panel.classList.add("hablando"); },
      function (ok) { hablando = false; if (panel) panel.classList.remove("hablando"); if (ok && fn) esperar(1400, fn); });
  }

  function aplicarPaso(p, alListo) {
    quitarFoco();
    var ir = p.ir ? (Array.isArray(p.ir) ? p.ir : [p.ir]) : [];
    var cambio = false;
    ir.forEach(function (sel) { var el = buscar(sel); if (el && visible(el)) { el.click(); cambio = true; } });
    // Si cambió de pantalla, se espera un momento antes de marcar, para que se vea el cambio.
    esperar(cambio ? 700 : 150, function () {
      var nota = "";
      if (p.foco) {
        var el = buscar(p.foco);
        if (el && visible(el)) {
          focoActual = el; el.classList.add("ayuda-foco");
          try { el.scrollIntoView({ behavior: "smooth", block: "center" }); } catch (e) { el.scrollIntoView(); }
        } else nota = "No lo veo en tu pantalla: puede que tu perfil no tenga acceso a esta parte.";
      }
      var n = panel.querySelector(".ayuda-nota");
      if (n) { n.textContent = nota; n.hidden = !nota; }
      if (alListo) alListo();
    });
  }
  function controlesVoz() {
    return '<div class="ayuda-opc">' +
      '<button data-acc="voz" title="' + (vozOn ? "Silenciar" : "Activar la voz") + '">' + (vozOn ? "🔊 Voz" : "🔇 Sin voz") + "</button>" +
      '<button data-acc="lento" title="Hablar y avanzar más despacio">' + (lento ? "🐢 Despacio" : "🐇 Normal") + "</button>" +
      (vozOn && hayVoz && !vozElegida && !vozServidor ? '<span class="ayuda-nota">Tu navegador no tiene una voz en español instalada.</span>' : "") +
      (vozOn && !hayVoz && !vozServidor ? '<span class="ayuda-nota">Este navegador no puede hablar.</span>' : "") + "</div>";
  }
  function render() {
    callar();
    var area = areaActual();
    var lista = CIRCUITOS[area];
    var html = '<button class="ayuda-x" title="Cerrar" data-acc="cerrar">✕</button><div class="ayuda-top">' + sifon(area, 104) + '<div class="ayuda-globo"><div class="ayuda-area">' + NOMBRES[area] + "</div>";
    if (estado.circuito == null) {
      var saludo = area === "inicio" ? "¡Hola! Soy Sifoncito. ¿Qué querés aprender?" : "Estos son los circuitos de " + NOMBRES[area] + ". ¿Cuál te muestro?";
      html += saludo + "</div></div>";
      html += '<div class="ayuda-cuerpo"><div class="ayuda-lista">' + lista.map(function (c, i) {
        return '<button data-acc="abrir" data-i="' + i + '">' + c.titulo + "<small>" + c.pasos.length + " pasos</small></button>";
      }).join("") + "</div>" + controlesVoz() + "</div>";
      panel.innerHTML = html;
      if (estado.saludar) { estado.saludar = false; decir(saludo); }
      return;
    }
    var c = lista[estado.circuito], p = c.pasos[estado.paso];
    var ultimo = estado.paso >= c.pasos.length - 1;
    html += '<div class="ayuda-texto">' + p.t + '</div><div class="ayuda-nota" hidden></div></div></div>';
    html += '<div class="ayuda-cuerpo"><div style="font-weight:700;font-size:13px">' + c.titulo + "</div>" +
      '<div class="ayuda-nav"><button data-acc="volver" title="Volver a la lista">☰</button>' +
      '<div class="ayuda-puntos">' + c.pasos.map(function (_, i) { return "<i" + (i === estado.paso ? ' class="on"' : "") + "></i>"; }).join("") + "</div>" +
      '<span><button data-acc="ant"' + (estado.paso === 0 ? " disabled" : "") + ' title="Paso anterior">‹</button> ' +
      '<button data-acc="auto" title="' + (estado.auto ? "Pausar" : "Que siga solo") + '">' + (estado.auto ? "Pausa" : "▶ Seguir") + "</button> " +
      (!ultimo ? '<button class="pri" data-acc="sig">Siguiente</button>' : '<button class="pri" data-acc="fin">¡Listo!</button>') + "</span></div>" +
      controlesVoz() + "</div>";
    panel.innerHTML = html;
    if (!ultimo && vozOn) precargar(c.pasos[estado.paso + 1].t);   // así el próximo paso suena sin demora
    aplicarPaso(p, function () {
      decir(p.t, function () {
        if (!estado.auto || panel.hidden) return;
        if (ultimo) { estado.auto = false; var b = panel.querySelector('[data-acc="auto"]'); if (b) b.textContent = "▶ Seguir"; return; }
        estado.paso++; render();
      });
    });
  }
  function abrir() {
    if (sugActual) { sugCola.unshift(sugActual); sugActual = null; sugEl.hidden = true; }
    estado = { circuito: null, paso: 0, auto: false, saludar: true }; panel.hidden = false; btn.hidden = true; render(); }
  function cerrar() {
    callar(); quitarFoco(); panel.hidden = true;
    if (!sugActual && sugCola.length && !loginVisible()) { mostrarSug(sugCola.shift()); return; }
    actualizarBoton();
  }
  function actualizarBoton() {
    if (!btn) return;
    var area = areaActual();
    btn.innerHTML = sifon(area, 30) + "<span>Ayuda</span>";
    btn.title = "Ayuda de " + NOMBRES[area];
    btn.hidden = !panel.hidden || loginVisible() || !!(sugEl && !sugEl.hidden);
    if (sugEl && loginVisible() && sugActual) { sugCola.unshift(sugActual); sugActual = null; sugEl.hidden = true; }
    if (sugEl && !sugActual && sugCola.length && panel.hidden && !loginVisible()) { mostrarSug(sugCola.shift()); return; }
    if (!panel.hidden && estado.circuito == null) render(); // cambió el área con el panel abierto
  }

  function iniciar() {
    var st = document.createElement("style"); st.textContent = css; document.head.appendChild(st);
    btn = document.createElement("button"); btn.type = "button"; btn.className = "ayuda-btn"; btn.id = "ayuda-btn";
    panel = document.createElement("div"); panel.className = "ayuda-panel"; panel.id = "ayuda-panel"; panel.hidden = true;
    panel.setAttribute("role", "dialog"); panel.setAttribute("aria-label", "Ayuda");
    document.body.appendChild(btn); document.body.appendChild(panel);
    iniciarSug();
    btn.addEventListener("click", abrir);
    panel.addEventListener("click", function (e) {
      var b = e.target.closest("[data-acc]"); if (!b) return;
      var acc = b.dataset.acc, area = areaActual();
      if (acc === "cerrar" || acc === "fin") return cerrar();
      if (acc === "voz") { vozOn = !vozOn; lsSet("ayuda_voz", vozOn ? "1" : "0"); if (!vozOn) callar(); }
      if (acc === "lento") { lento = !lento; lsSet("ayuda_lento", lento ? "1" : "0"); }
      if (acc === "abrir") { estado = { circuito: Number(b.dataset.i), paso: 0, auto: true }; } // arranca solo, a su ritmo
      if (acc === "volver") { quitarFoco(); estado = { circuito: null, paso: 0, auto: false }; }
      if (acc === "sig") { estado.auto = false; estado.paso = Math.min(estado.paso + 1, CIRCUITOS[area][estado.circuito].pasos.length - 1); }
      if (acc === "ant") { estado.auto = false; estado.paso = Math.max(estado.paso - 1, 0); }
      if (acc === "auto") estado.auto = !estado.auto;
      if ((acc === "voz" || acc === "lento") && estado.circuito != null) {
        // Cambiar voz o velocidad no reinicia el paso: solo actualiza los botones.
        var cv = panel.querySelector(".ayuda-opc"); if (cv) cv.outerHTML = controlesVoz();
        var pasos = CIRCUITOS[area][estado.circuito].pasos;
        callar();
        decir(pasos[estado.paso].t, function () {
          if (!estado.auto || panel.hidden) return;
          if (estado.paso >= pasos.length - 1) { estado.auto = false; var bb = panel.querySelector('[data-acc="auto"]'); if (bb) bb.textContent = "▶ Seguir"; return; }
          estado.paso++; render();
        });
        return;
      }
      if (acc === "auto" && !estado.auto) { callar(); var ba = panel.querySelector('[data-acc="auto"]'); if (ba) ba.textContent = "▶ Seguir"; return; }
      render();
    });
    document.addEventListener("keydown", function (e) { if (e.key === "Escape" && !panel.hidden) cerrar(); });
    // Cambios de área (Gestión) y de login: se actualiza el traje y la visibilidad.
    new MutationObserver(actualizarBoton).observe(document.body, { attributes: true, attributeFilter: ["data-area"] });
    var login = document.getElementById("login-overlay");
    if (login) new MutationObserver(actualizarBoton).observe(login, { attributes: true, attributeFilter: ["class"] });
    actualizarBoton();
  }
  // ---------------- Sugerencias ----------------
  // AyudaAnafer.sugerir({
  //   id: "clave única" (si ya está a la vista o en cola, no se repite),
  //   titulo: "Sifoncito sugiere" (opcional), texto: "html",
  //   cuerpo: "html" o un elemento (opcional: lista de fechas, etc.),
  //   botones: [{ texto, pri, accion(card) }]  (si accion devuelve false, no se cierra),
  //   ahoraNo: fn (botón "Ahora no" y la ✕), nunca: fn (botón "No me lo preguntes más"),
  //   textoNunca: "No me lo preguntes más" (opcional)
  // })
  function sugerir(op) {
    if (!op || !sugEl) return false;
    if ((sugActual && sugActual.id === op.id) || sugCola.some(function (x) { return x.id === op.id; })) return false;
    if (sugActual || !panel.hidden || loginVisible()) { sugCola.push(op); return true; }
    mostrarSug(op);
    return true;
  }
  function mostrarSug(op) {
    sugActual = op;
    var area = areaActual();
    sugEl.innerHTML = '<button class="ayuda-x" title="Cerrar" data-sug="x">✕</button><div class="ayuda-top">' + sifon(area, 78) +
      '<div class="ayuda-globo"><div class="ayuda-area">' + (op.titulo || "Sifoncito sugiere") + '</div><div class="ayuda-texto">' + op.texto + "</div></div></div>" +
      '<div class="ayuda-sug-cuerpo"></div><div class="ayuda-sug-btns"></div>';
    var cuerpo = sugEl.querySelector(".ayuda-sug-cuerpo");
    if (op.cuerpo) { if (typeof op.cuerpo === "string") cuerpo.innerHTML = op.cuerpo; else cuerpo.appendChild(op.cuerpo); }
    var bs = sugEl.querySelector(".ayuda-sug-btns");
    function boton(txt, cls, fn) {
      var b = document.createElement("button"); b.type = "button"; b.textContent = txt; if (cls) b.className = cls;
      b.addEventListener("click", function () { var r = fn ? fn(sugEl) : undefined; if (r !== false) cerrarSug(); });
      bs.appendChild(b); return b;
    }
    if (op.nunca) boton(op.textoNunca || "No me lo preguntes más", "sec", op.nunca);
    if (op.ahoraNo !== false) boton(op.textoAhoraNo || "Ahora no", "", op.ahoraNo);
    (op.botones || []).forEach(function (x) { boton(x.texto, x.pri ? "pri" : "", x.accion); });
    sugEl.querySelector('[data-sug="x"]').addEventListener("click", function () { if (typeof op.ahoraNo === "function") op.ahoraNo(sugEl); cerrarSug(); });
    sugEl.hidden = false;
    actualizarBoton();
  }
  function cerrarSug() {
    sugActual = null;
    sugEl.hidden = true; sugEl.innerHTML = "";
    if (sugCola.length && panel.hidden && !loginVisible()) { var sig = sugCola.shift(); setTimeout(function () { mostrarSug(sig); }, 300); return; }
    actualizarBoton();
  }
  function iniciarSug() {
    sugEl = document.createElement("div"); sugEl.className = "ayuda-sug"; sugEl.id = "ayuda-sug"; sugEl.hidden = true;
    sugEl.setAttribute("role", "dialog"); sugEl.setAttribute("aria-label", "Sugerencia de Sifoncito");
    document.body.appendChild(sugEl);
  }

  // Leer un texto en voz alta a pedido (botón 🔊 de los Dashboards), aunque la voz automática esté apagada.
  // fin(ok) se llama una sola vez: ok=true cuando terminó de hablar, false si lo cortaron (callar).
  // Devuelve false si el navegador no puede hablar (y entonces no llama a fin).
  function hablar(texto, fin) {
    if (!hayVoz && !servidorListo()) return false;
    callar();
    var listo = false;
    var terminar = function (ok) { if (listo) return; listo = true; if (finHablar === terminar) finHablar = null; if (fin) fin(ok); };
    finHablar = terminar;
    pronunciar(textoPlano(texto), null, terminar);
    return true;
  }
  window.AyudaAnafer = { sifon: sifon, circuitos: CIRCUITOS, abrir: function () { abrir(); }, sugerir: sugerir, hablar: hablar, callar: callar,
    vozNavegador: function () { return vozElegida ? vozElegida.name : null; },
    precargar: precargar, usarVozServidor: function (fn) { vozServidor = typeof fn === "function" ? fn : null; servidorCaidoHasta = 0; },
    cerrarSugerencia: function () { if (sugActual) cerrarSug(); }, sugerenciaActual: function () { return sugActual ? sugActual.id : null; } };
  if (document.readyState === "loading") document.addEventListener("DOMContentLoaded", iniciar); else iniciar();
})();
