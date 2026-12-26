# Capa opcional de sincronización (candidato)

La rama añade un adaptador de listas para Google Sheets, sin cambios de CSS ni de las demás pantallas. Preparada para publicación tras verificar el backend. El servidor usa validación de datos, autenticación por un secreto revocable (se guarda solo su hash en el servidor), IDs estables y fusión a tres vías. Se mantienen los datos locales al desconectar o perder red. La primera conexión conserva una copia local de las listas; no transmite credenciales ni ajustes.

## Instalación y verificación
El código del servidor está en `sync/Code.gs`. Utiliza el servicio avanzado Sheets API v4 y tres propiedades privadas de configuración: SUPER_ID, GUSTOS_ID y TOKEN_SHA256. Ningún valor real debe almacenarse en este repositorio. La API rechaza peticiones sin un código válido y no proporciona datos vía GET. Los valores se escriben en modo RAW y las eliminaciones remotas se marcan explícitamente. No habilitar un endpoint sin revisar y aprobar su configuración de acceso.

Tests locales: `node sync/test.js` y `node sync/test-client.mjs`: autenticación, importación inicial, adición desde la hoja, cambio offline y reintento, conflicto, borrado, desconexión y preservación de listas. Verificado el servicio real (GET sin datos, token inválido rechazado, ping autenticado, lectura/escritura de dos listas, edición desde Sheets y retirada de elementos de prueba). Pendiente la comprobación física de la aplicación Android después de desplegar.

## Recuperación
Desvincular desde Ajustes conserva las listas. Revocar rotando el código en la configuración privada. Copias locales limitadas a las listas: tm_sync_first_backup_v1 y tm_sync_recovery_v1. No compartir copias completas de la aplicación, que pueden incluir credenciales. Si hay conflictos, no sobrescribir automáticamente. No borrar el almacenamiento de la app.
