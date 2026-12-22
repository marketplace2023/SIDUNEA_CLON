# Comprobar el SQL de los diseños

`validar-sql.mjs` lee los bloques SQL de los documentos, los ejecuta en PostgreSQL 18 y comprueba aislamiento, inventario, liberación, importes y bitácora. Permite verificar lo que afirma el [diseño maestro](../00-diseno-maestro.md#qué-está-comprobado-y-qué-no).

**Úsalo solo con un servidor desechable.** Borra la base `agd_diseno` y los roles `agd_*`.

```sh
docker run -d --rm --name agd-diseno -e POSTGRES_HOST_AUTH_METHOD=trust -p 127.0.0.1:55432:5432 postgres:18

# En una carpeta temporal, fuera del repositorio:
npm init -y
npm install pg@8
PGPORT=55432 node <ruta-del-repositorio>/docs/verificacion/validar-sql.mjs

docker stop agd-diseno
```

Con `ORDEN=B` comprueba además que el marketplace puede llegar después de depósito y liberación.

Termina con `RESULTADO: N correctas, 0 incorrectas`. Es una prueba del diseño: en E0 la sustituyen las pruebas de `apps/api`, que reutilizan estos casos.
