# SIGEM de escritorio

Consulta [la guía de entrega](../ENTREGA.md) para abrir SIGEM, iniciar sesión y respaldar tus datos. Cada ZIP contiene la aplicación, su ventana y su servidor local. Descomprime el ZIP completo.

Al cerrar la última ventana, SIGEM cierra su conexión con SQLite y libera el puerto local. La base y las fotos quedan en la carpeta SIGEM de Application Support en Mac o AppData local en Windows. Puedes consultar las claves de las cuentas de demostración desde el login.

Para compilar, instala Node 24 según el rango de la raíz y ejecuta `npm ci` y `npm --prefix frontend ci`. Usa `npm run build:mac` en un Mac o `npm run build:win` en Windows. Los ZIP se guardan en `salida`. El proceso de Windows también admite compilación cruzada desde macOS con acceso a los binarios oficiales de Node. El flujo de GitHub abre el servidor empaquetado en runners nativos y verifica el cierre de Node en ambas plataformas.
