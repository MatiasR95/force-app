# La cuenta del socio: Panel → app

Qué del Panel de los coaches llega a la app del socio, de dónde sale y qué hay que
hacer para que funcione. Todo es **solo lectura**: la app no anota turnos ni registra
pagos. Eso lo hacen los coaches en el Panel.

## Qué ve el socio

- **Hoy**, debajo del saludo: su próximo turno ("Tu turno hoy 19:45 · en 2 h"),
  salteando feriados nacionales y avisando cuando uno le cae en un turno.
- **El Pase** (desde esa línea, desde "Cómo pagar" o desde Perfil): sus turnos de la
  semana, el estado de la cuota sobre el bisel del mes, cómo pagar (efectivo primero,
  alias y CVU para copiar), "Ya pagué, avisar", la tabla de cuotas del mes y dos
  botones para llevar turnos y recordatorio de cuota al calendario del teléfono
  (eventos `.ics` con alarma: avisan con la app cerrada, sin servidor de push).
- La tarjeta de cuota en Hoy sigue las reglas de `docs/PLAN-PAGOS.md`, más una:
  **a quien no tiene turno vigente ni pagó el mes pasado no se le reclama nada.**

## De dónde sale cada dato

| Dato | Planilla | Pestaña |
|---|---|---|
| Turnos fijos | FORCE Panel — Datos | `Turnos_Plantilla` (vigente = sin `hasta` o `hasta` futuro) |
| Recuperaciones | FORCE Panel — Datos | `Turnos_Datos`, estado `recupera`, próximos 14 días |
| Bajas, pausas, duplicados | FORCE Panel — Datos | `Socios_Estado` (la última fila gana; «duplicada: queda X» se sigue) |
| Renombres | FORCE Panel — Datos | `Socios_Alias` (nota `renombre…` cuenta para cobros; todas sirven para identificar) |
| Padrón, frecuencia, grupo | Pagos FORCE <año> | `Clientes` (antes `Clients`) |
| Precios | Pagos FORCE <año> | `Cuotas` (antes `Pricing`) |
| Pagos | Pagos FORCE <año> | pestaña del mes y la del mes anterior, por `Mes de Pago` |
| Alias, CVU, recargo, día límite | FORCE App — Config | `pagos_config` |

## Cómo se identifica a un socio

1. `clientid` del tab `clientes` de FORCE App — Config.
2. Si falta o ya no existe: nombre de la carpeta **igual** (sin tildes ni mayúsculas)
   al del padrón o a un alias de `Socios_Alias`, y sólo si da un único ClientID.
3. Si ese ClientID quedó de baja como duplicado, se sigue al que quedó.

Nunca se cruza por parecido. Sin identificación segura, no se muestra nada.

## Para ponerlo en marcha

1. **Compartir `FORCE Panel — Datos` con `forcebyaurus@gmail.com` como Lector.**
   Nunca Editor: `Panel_Usuarios` decide quién es admin del Panel.
2. Pegar `apps-script/Code.gs` y `Tokens.gs` en el proyecto de Apps Script de la cuenta
   del gimnasio y publicar una **nueva versión** del mismo deployment (la URL `/exec`
   no cambia). Correr `probarCuenta()` una vez desde el editor para autorizar el
   acceso a la planilla nueva y ver el resultado.
3. La app nueva usa `getCuenta`; con el backend viejo cae sola a `getPago`.

## Claves de `pagos_config` (clave | valor)

| Clave | Para qué |
|---|---|
| `alias`, `cvu`, `titular`, `banco` | datos de transferencia que ve el socio |
| `whatsapp` | "Ya pagué, avisar" y "Escribinos" |
| `recargo_semanal` | $ por semana de atraso |
| `dia_limite` | último día sin recargo (si no está: 10) |
| `planilla_pagos_2027` | id del archivo `Pagos FORCE 2027`. **Cargarlo antes del 1 de enero** |
| `planilla_pagos` | id del maestro para cualquier año (pisa la constante) |
| `planilla_panel` | id de FORCE Panel — Datos (pisa la constante) |

Las claves `planilla_*` no viajan al teléfono.

Sin la pestaña del mes (por ejemplo, el 1 de enero sin el archivo nuevo cargado) la
cuota no se muestra. Antes marcaba deudor a todo el gimnasio.

## Cachés

Padrón de pagos y datos del Panel: 10 minutos, compartidos. Cuenta de cada socio: 10
minutos. Después de corregir algo a mano, `limpiarCacheCuenta()` desde el editor.
