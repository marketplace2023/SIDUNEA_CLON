# E8.5 · Copias y continuidad

Objetivos de [arquitectura](01-arquitectura-y-convenciones.md#10-objetivos-de-operación) para PostgreSQL 18 y documentos. RPO de 15 minutos, RTO de 4 horas y simulacro trimestral. El piloto requiere demostrar los tiempos con volumen representativo y registrar el regreso al servicio.

## Preparación

1. TI debe asignar almacenamiento independiente, cifrado, monitorizado y con retención protegida para WAL, copias físicas y documentos. El volumen local de Docker solo sirve para pruebas. La ubicación definitiva depende de D5. Reservar un volumen de archivo exclusivo por clúster y generación. No reutilizar uno de otra instalación.
2. Crear el volumen externo (en desarrollo, `docker volume create agd-archivo`). En el `.env` de la raíz definir `AGD_ARCHIVE_VOLUME=agd-archivo`. Mantener el mismo proyecto Compose y puerto que en la instalación que se va a proteger. Usar siempre `pnpm recovery up` para PostgreSQL con archivado. Requiere una ventana de reinicio. El comando general `pnpm db:up` usa la configuración sin archivado y puede desactivarlo.
3. En el entorno de la CLI, la API y el worker definir `FILES_BACKUP_DIR` con la misma ruta absoluta, separada de `FILES_DIR`. Debe soportar enlaces físicos, permitir escritura a los servicios y lectura al usuario postgres del contenedor de verificación. Proteger la cuarentena igual que los originales. Con escrituras detenidas, copiar inicialmente los árboles `originales` y `cuarentena` preservando rutas y sin reemplazar archivos existentes. No copiar `tmp`. Reiniciar ambos procesos con la configuración nueva.
4. La publicación comprueba SHA-256 y crea la segunda copia antes de confirmar el documento. Si falla, se rechaza la carga. La limpieza local no elimina respaldos. Los objetos sin referencia requieren revisión de retención antes de depurarlos. Si falta el original, el servicio lee la segunda copia. Un archivo local alterado sigue fallando la comprobación.
5. Tras migrar, ejecutar `pnpm recovery base` y `pnpm recovery drill`. Conservar la salida y revisar el panel TI. No habilitar operación real sin comprobar el resultado.

## Programación

Ejemplo de cron en el host con Docker, Node 24 y pnpm disponibles. Adaptar el directorio, registrar salidas y alertar por cada código distinto de cero. El repositorio no instala tareas en el host.

```cron
0 1 * * * cd /srv/agd && pnpm recovery base
*/10 * * * * cd /srv/agd && pnpm recovery point
*/5 * * * * cd /srv/agd && pnpm recovery status
30 4 1 1,4,7,10 * cd /srv/agd && pnpm recovery drill
```

- La base física usa manifiesto SHA-256 y pg_verifybackup. WAL se archiva continuamente con archive_timeout de 300 s. Cada punto fuerza el cierre del segmento y espera su llegada antes de publicarse. El identificador expresa hora UTC.
- El control de antigüedad falla al superar 900 s o si falta el manifiesto. Solo mide la edad del punto. Revisar además pg_stat_archiver, espacio de pg_wal, destino, permisos y errores de carga. No hay purga automática. Conservar bases, puntos y todos los segmentos que necesite la ventana de recuperación acordada.
- El simulacro usa un contenedor sin red, monta las fuentes en lectura, restaura el último punto publicado y valida todas las versiones documentales y PDF de actas por hash y, cuando existe, tamaño. Para elegir otro punto, añadir su identificador al comando. La evidencia se escribe en `FILES_BACKUP_DIR/last-verified.json` tras completar las comprobaciones. Si supera cuatro horas registra el exceso y devuelve error. Un fallo de integridad conserva la última evidencia válida. Guardar el historial y las alertas fuera del host.

## Incidente

1. Registrar hora y detener escrituras, API y worker. Aislar el origen. Conservar sus volúmenes. Evaluar la distancia entre el incidente y el punto sano seleccionado, incluyendo cualquier pérdida superior al objetivo.
2. En el host de recuperación con acceso a las copias, ejecutar `pnpm recovery restore` o `pnpm recovery restore ID`. Nunca conectar un destino cuya verificación falló. Conservar el nombre del volumen nuevo que imprime la CLI.
3. En un entorno independiente definir `COMPOSE_PROJECT_NAME=agd-recuperado`, `AGD_RESTORED_VOLUME` con el nombre impreso y `AGD_ARCHIVE_VOLUME` con otro volumen externo vacío. Mantener la misma versión de PostgreSQL y las credenciales de la copia. Conservar estas variables en reinicios y copias posteriores.
4. Arrancar con `pnpm recovery up`. Montar una carpeta principal sana y vacía, mantener la segunda copia y reponer los originales gradualmente sin reemplazar los nuevos. Comprobar versión de esquema, acceso, descarga y una operación controlada antes de reanudar el worker y redirigir tráfico. Tomar una nueva base.
5. Registrar la hora de vuelta al servicio, pérdidas, discrepancias, responsables y decisión. El tiempo del comando incluye la comprobación completa de archivos. El RTO operativo también incluye detección, puesta en marcha y validación del servicio.

## Ensayo local del 17 de diciembre de 2026

PostgreSQL 18 aislado con 32 migraciones y un documento sintético creado después de la base. El simulacro recuperó el registro mediante WAL y verificó su archivo en 12 s. Con el origen apagado, cambiar el contenido manteniendo el tamaño produjo un error sin sustituir la evidencia. Tras reponer el archivo, la recuperación persistente tardó 9 s. El volumen arrancó de nuevo con una versión documental. Estas mediciones no certifican el volumen anual previsto ni el RTO del piloto.
