# SIGEM de escritorio

Cada computador guarda su propia empresa de demostración. Una vez descargada, la aplicación funciona sin conexión a internet. Los datos y las fotografías permanecen en ese equipo al cerrar la ventana.

## Descargar y abrir

1. Entra a [Versiones de SIGEM](https://github.com/frduartey-collab/SistemaAndinaSA/releases) y abre la versión de escritorio publicada por el equipo. En **Assets**, busca el ZIP de SIGEM para tu sistema. Los enlaces llamados **Source code** contienen el código del proyecto.
2. **Windows de 64 bits (x64)**. Descarga `SIGEM-windows-x64.zip`. Pulsa el botón derecho, elige **Extraer todo**, abre la carpeta extraída y haz doble clic en **SIGEM.exe**. Conserva la carpeta completa junto al ejecutable.
3. **Mac**. En el menú Apple abre **Acerca de esta Mac**. Si indica chip Apple M, descarga `SIGEM-mac-arm64.zip`. Si indica Intel, elige `SIGEM-mac-x64.zip`. Abre el ZIP, arrastra **SIGEM.app** a **Aplicaciones** y ábrela. Si el sistema pide confirmar el desarrollador, comprueba que el ZIP procede de la versión publicada por tu equipo. En un computador administrado, consulta a quien lo administra.
4. En **Iniciar sesión**, pulsa **Ver credenciales de prueba**, elige un rol y pulsa **Autocompletar** y luego **Ingresar**. Cierra la ventana de SIGEM al terminar.

Si el equipo todavía está preparando la versión, abre [Generar ejecutables](https://github.com/frduartey-collab/SistemaAndinaSA/actions/workflows/ejecutables.yml), selecciona una ejecución correcta de la revisión que quieres probar y descarga el archivo del sistema en **Artifacts**. GitHub puede pedirte iniciar sesión. Si al descomprimirlo aparece otro ZIP, extrae ese ZIP también.

## Cuentas para la presentación

Las contraseñas se generan durante el primer inicio de cada instalación. En la pantalla de acceso, **Ver credenciales de prueba** muestra la contraseña real al lado del RUT. Cada integrante puede autocompletar su cuenta desde allí.

| Rol | RUT | Contraseña de esta instalación | Qué presentar |
| --- | --- | --- | --- |
| Jefatura | `55555555-5` | Ver credenciales de prueba → Jefatura | Supervisión general y respaldos |
| Supervisor | `11111111-1` | Ver credenciales de prueba → Supervisor | Equipos y asignación de órdenes |
| Técnico | `22222222-2` | Ver credenciales de prueba → Técnico | Ejecución y cierre de sus órdenes |
| Trabajador | `33333333-3` | Ver credenciales de prueba → Trabajador | Registro de una falla con foto |
| Bodega | `44444444-4` | Ver credenciales de prueba → Bodega | Stock y movimientos de repuestos |

## Guardar y recuperar los datos

1. Ingresa como **Jefatura** y abre el engranaje **Ajustes de interfaz → Respaldos Locales**.
2. Para guardar una copia, pulsa **Descargar Respaldo Completo** y elige el destino del ZIP. El archivo contiene registros y fotografías privados. Si necesitas recuperar los datos después de perder el computador, guarda una copia en otra unidad.
3. Para recuperar una copia, elige el ZIP de SIGEM, pulsa **Restaurar desde Respaldo**, revisa el nombre y confirma. Esto reemplaza la base y las fotos de ese computador. Al terminar vuelve a iniciar sesión con una cuenta del respaldo.
4. Para trasladar la demo a otro equipo, conserva la contraseña de una cuenta de Jefatura de origen. Las contraseñas que permiten ingresar tras la restauración corresponden al respaldo. El selector de demo solo ofrece credenciales que la instalación puede verificar.

En Windows los archivos de trabajo se guardan en `%LOCALAPPDATA%\SIGEM`. En Mac se guardan en `~/Library/Application Support/SIGEM`. El paquete de presentación usa esa carpeta. Una copia anterior ubicada en la carpeta del proyecto conserva sus datos por separado.

## Prueba de presentación de principio a fin

Repite el recorrido en una instalación de demostración de cada sistema. Anota el código de equipo, el número de orden y el stock inicial para comparar los resultados.

| Prueba | Resultado esperado | Mac | Windows |
| --- | --- | --- | --- |
| Abrir, cerrar y volver a abrir SIGEM | Aparece una ventana propia. Al cerrarla termina su servidor local. Al abrirla otra vez aparecen los mismos datos. | ☐ | ☐ |
| Iniciar sesión con los cinco roles | Cada RUT abre la cuenta esperada. Trabajador ve sus fallas, Técnico sus órdenes, Bodega su inventario y Jefatura los respaldos. | ☐ | ☐ |
| Reportar una falla con foto como Trabajador | Elige la prensa hidráulica, describe la falla y adjunta una foto PNG o JPEG. Anota el número. La imagen se ve al consultar el reporte. | ☐ | ☐ |
| Crear una orden como Supervisor | Asigna la falla al técnico y elige una fecha límite. Aparece una sola orden con la foto del reporte. | ☐ | ☐ |
| Iniciar y cerrar como Técnico | Pulsa **Iniciar trabajo**, completa la intervención, consume una unidad de un repuesto y cierra la orden. El resumen muestra la solución y el consumo. | ☐ | ☐ |
| Revisar inventario como Bodega | El repuesto tiene exactamente una unidad menos y su movimiento de salida corresponde a la orden. | ☐ | ☐ |
| Abrir el historial del equipo | Desde el detalle del equipo aparecen la falla, la orden, la intervención y el repuesto utilizado. | ☐ | ☐ |
| Descargar y restaurar como Jefatura | Exporta el ZIP, agrega un equipo de prueba después de exportar y restaura. Al volver a entrar, el equipo añadido desapareció, la foto original abre y el stock coincide con el momento de la copia. | ☐ | ☐ |
| Probar cancelación y archivo incorrecto | Cancelar antes de restaurar conserva los datos. Un ZIP ajeno produce un mensaje de error y la aplicación sigue permitiendo consultar los equipos. | ☐ | ☐ |

## Compilar y publicar

Para compilar desde el proyecto con Node.js 24, ejecuta `npm ci` y `npm --prefix frontend ci`. Luego usa `npm run build:mac` en Mac o `npm run build:win` para Windows x64. Los ZIP quedan en la carpeta `salida`.

Desde la rama `main`, con los cambios de escritorio ya en un commit, ejecuta estos comandos para publicar la primera versión.

```sh
git push origin main
git tag -a escritorio-v0.1.0 -m "Primera entrega de SIGEM de escritorio"
git push origin escritorio-v0.1.0
```

GitHub Actions ejecuta las pruebas y adjunta los ZIP de Mac y Windows a la versión etiquetada cuando completan las compilaciones. [Ver la ejecución](https://github.com/frduartey-collab/SistemaAndinaSA/actions/workflows/ejecutables.yml).
