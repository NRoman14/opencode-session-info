# Información de sesión para OpenCode

Presenta el proyecto, modelo, actividad y consumo de la sesión dentro de la barra nativa de OpenCode.

## Características

- Bloques Proyecto, Modelo, Actividad y Consumo con datos de la caché reactiva del host.
- Distinción entre proveedor, tipo de conexión y dirección del servidor.
- Estado de ejecución, agente, subagentes, atención pendiente y progreso de tareas registradas.
- Ruta completa consultable y copiable, con consumo y detalles adicionales desplegables.
- Restauración de la presentación nativa al desactivar el plugin.

## Requisitos

- OpenCode **2.6.4**.
- Node.js 24 o posterior para las pruebas de lógica; Node.js 26.4 o posterior para el runtime Node de OpenTUI.
- Bun 1.3.14 o posterior para el runtime de terminal y sus pruebas.

## Instalación

Desde la raíz del repositorio:

```sh
npm ci
```

Añade la ruta absoluta del repositorio a la lista `plugins` de `cli.json` en el directorio de configuración de OpenCode, sin sustituir las entradas existentes:

```json
{
  "plugins": [
    {
      "package": "C:/plugins/session-info"
    }
  ]
}
```

Sustituye la ruta del ejemplo por la ubicación real y reinicia OpenCode. La extensión puede activarse o desactivarse desde `/plugins`.

## Uso

| Control | Acción |
| --- | --- |
| `/actividad` | Desplegar o plegar los detalles de actividad. |
| Carpeta | Mostrar y copiar la ruta completa. |
| Más detalles / Consumo | Desplegar los datos disponibles. |

## Funcionamiento

Funciona con la barra nativa, con o sin el gestor de paneles. Conserva la sección Context original y oculta reversiblemente la ruta duplicada. No modifica la visibilidad `auto`/`hide` de la barra.

El contexto procede de la última llamada confirmada; el coste corresponde a la sesión. El porcentaje de tareas describe una lista existente y no estima el tiempo restante. Una dirección local identifica el endpoint de conexión, no demuestra que el modelo esté cargado en memoria.

## Compatibilidad y límites

Utiliza exclusivamente datos disponibles en OpenCode. No consulta proveedores ni realiza llamadas al modelo. La adaptación de la barra nativa está limitada a OpenCode 2.6.4.

## Desarrollo

```sh
npm test
npm run typecheck
```

Las pruebas de lógica no sustituyen la comprobación interactiva en OpenCode. Cualquier cambio en adaptadores internos requiere verificar la versión del host y el ciclo de activación y descarga.
