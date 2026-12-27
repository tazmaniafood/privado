# Sofía

La herramienta y su asistente se llaman **Sofía** (antes "Hoy te toca"). Carácter: tipo Jarvis, pero cálida y alegre, en la constante `SOF` de `public/index.html`.
En el servidor se conservan los nombres técnicos `hoytetoca` (usuario, carpetas, base, servicio, alias SSH). No renombrarlos.

App personal de un solo usuario: estudio, agenda, tareas, rutinas, dinero, chats, pizarra, mapas y voz.
Va en un VPS propio con Ubuntu 26.04, 2 GB de RAM, 1 vCPU y 50 GB de disco.

## Cómo se trabaja
1. El código se cambia y se sube a este repo.
2. El servidor lo descarga con `git pull`, con lectura anónima. En el servidor no se edita código ni se hace push.
3. Si algo falla en el servidor, se reporta el error y se corrige en el repo.

## Este repo es PÚBLICO
Solo código. Nunca subir claves, `.env`, IP, base de datos, copias, archivos ni datos personales.
Revisar `git diff --cached` antes de cada commit.

## Separación total
- LoEntrego es otro proyecto, con otro VPS y otros repos. No leer, copiar ni modificar nada suyo, ni reutilizar sus llaves, usuarios, claves, dominios o configuraciones.
- Tampoco usar los otros repos de esta organización, salvo que Omar lo pida.
- Conexión solo por el alias SSH `hoytetoca`. Antes de cualquier comando remoto, comprobar que `hostname` sea el que Omar confirmó. Si no coincide, detenerse.

## Servidor
- Claude Code sí va en el servidor (aprobado por Omar), solo como motor de la IA de la app: sin herramientas, sin acceso a archivos ni comandos. No se usa ahí para programar ni administrar. No instalar modelos de IA locales, salvo la voz de Sofía (aprobada por Omar): Piper con Daniela, es_AR.
- La app corre con un usuario sin root. SSH solo con llave, y firewall con 22, 80 y 443.
- Verificar que la llave entra antes de desactivar la contraseña.
- Preguntar antes de borrar, abrir puertos, cambiar SSH o DNS, o gastar dinero.
- No pedir claves por el chat. Indicar en qué archivo van y las pone Omar.

## La app
- `public/index.html` es la interfaz completa. No se rediseña sin que Omar lo pida.
- `public/adaptador.js` le ofrece `window.claude.use()` (`db`, `sample`, `assets`) contra nuestro servidor. El dictado usa el del navegador. Sofía habla con la voz del servidor (`server/voz.js` y `voz.py`) y con ninguna otra, a velocidad fija (`VEL`); si falla, la respuesta queda escrita. No hay ajustes de voz: Omar los quitó.
- **Inicio:** sin barra para escribir. El orbe y el resumen (`brief()`, sale de los datos, sin IA) arriba; Sofía lo dice al entrar (`greet()`; si el navegador no deja sonar, al primer toque; para que hable sola, el navegador debe permitir el sonido de esta página o tenerla instalada como app). Debajo: agenda, tareas, dinero de hoy, rutina y lo que sabe.
- **Agenda:** Calendario, Tareas y Rutinas. Omar quitó las tablas (sus datos siguen en la base). No agregar repasos a la agenda.
- **Rutinas** (`habits`): días, inicio, fin, `items` (hora, paso, nota) y `log` por día. En el calendario salen como un solo bloque "Rutina tal" (`occ` les pone id `r:`). Vistas día, semana y mes. Al completar, celebración (`fiesta`).
- **Saber** (ruta `#estudio`): consolida lo que él aprende; no es un tutor. Son mapas dentro de mapas: el primero son los temas (`S.kr` vacío), adentro sus conceptos (`nodes`), y cada concepto puede contener otros (`up`). Lo que se conecta con algo de afuera sale como nodo tenue.
- Uniones (`links`: a, relación, b, por qué). Las que propone la IA llevan `p:1` y salen punteadas; solo quedan si él dice que sí. `p:2` es rechazada: no volver a proponerla.
- **Las preguntas las hace Claude por fuera.** "Que Claude me pregunte" copia el pedido, y él pega la plantilla `RESULTADOS SOFÍA` (`parseR`). Se guarda en `results`, y de ahí salen el nivel (`kEv`: sin comprobar, flojo, tomando fuerza, firme) y las gráficas (`kCharts`). La app ya no crea preguntas ni agenda repasos. Nunca mostrar porcentajes, parciales ni notas.
- La IA se queda en el tema (`FOC`): su enfoque (`subjects.goal`) y solo sus fuentes (`inT`, `ctxT`). El mapa funciona también sin IA.
- El chat escrito está escondido: se abre desde Sofía, en "Ver lo hablado".
- Sin logo ni nombre arriba del menú, sin mapa global y sin datos personales en Cuenta (Omar los quitó). Sofía es un orbe sin cara (`orbS`); el mismo orbe es el ícono de la pestaña (`public/orbe-*.png`).
- Sin nombre de persona fijo en la interfaz. Fecha, hora, zona y formato salen del navegador (`LOC`, `ZONE`, `H12`).
- `server/`: Node sin framework. `index.js` (rutas), `auth.js` (login), `db.js` (PostgreSQL), `cuenta.js` (Claude con la suscripción de Omar, por Claude Code) y `ai.js` (elige el modo; también habla con la API de pago si `IA=api`).
- Escucha solo en 127.0.0.1:3000. nginx pone el HTTPS, con certificado para la IP; no hay dominio.
- La interfaz no contiene datos. Todo lo demás exige sesión en el servidor.

### Rutas
| Ruta | Uso |
|---|---|
| `GET /api/health` | Comprobar que vive. Sin sesión |
| `POST /api/login` · `POST /api/logout` | Entrar y salir |
| `GET /api/me` · `POST /api/account` | Usuario y gasto de IA; cambiar usuario o clave |
| `GET /api/db/{colección}` | Leer una colección |
| `GET`, `PUT`, `DELETE /api/db/{colección}/{id}` | Un documento |
| `GET /api/live` | Cambios en vivo entre dispositivos |
| `POST /api/files` · `DELETE /api/files/{id}` · `GET /_blob/{id}` | Archivos |
| `POST /api/voz` | Convierte una frase en audio PCM en vivo (22.050 Hz, mono). Se apaga sola tras 6 minutos sin uso |
| `POST /api/ai` | Claude, con respuesta en vivo. Una pregunta a la vez en modo cuenta |

## Instalar y actualizar (en el servidor, como root)
- Las dos cosas: `bash /opt/hoytetoca/deploy/actualizar.sh`
- nginx: dentro del bloque HTTPS, `include /opt/hoytetoca/deploy/nginx-app.conf;`
- Claude Code: `bash /opt/hoytetoca/deploy/claude.sh` lo instala o actualiza.
- Voz: `bash /opt/hoytetoca/deploy/voz.sh` la instala en `/opt/hoytetoca-voz` y mide velocidad y memoria. Voz con licencia CC BY-SA 4.0.
- Conectar la cuenta de Claude: `bash /opt/hoytetoca/deploy/conectar-claude.sh`. Lo ejecuta Omar. Se renueva cada año.
- Configuración: `/etc/hoytetoca/.env`. No mostrarla nunca.
- Usuario y clave de la app: `cd /opt/hoytetoca && sudo -u hoytetoca node server/usuario.js`. Lo ejecuta Omar.
- Datos y archivos: `/var/lib/hoytetoca`. Copia diaria de la base a las 3:30 en `backups/`.
- Registros: `journalctl -u hoytetoca`

## Pruebas
`PGDATABASE=hoytetoca_prueba npm test`. Borran datos: nunca contra la base real.

## Estado
- [x] Interfaz, también en celular (revisar cada cambio a 360, 740x360, 820, 1366 y 1920 px)
- [x] Voz propia (Daniela), en vivo por trozos; habla mientras llega la respuesta. Las líneas `voz:` del registro dan los tiempos reales.
- [x] Servidor, base de datos y login
- [x] Adaptador de IA y archivos. Falta probar con la cuenta real y medir memoria en el servidor
- [x] Copia diaria de la base (en el mismo servidor; falta una copia fuera y la de los archivos)
- [x] Mapas dentro de mapas, resultados de Claude y gráficas. Falta probar las respuestas reales de la IA
- [ ] Decidir con Omar cómo entra el estudio en la agenda
- [ ] Correo en el inicio (pedido por Omar; falta decidir cómo conectarlo)
- [ ] Avisos al celular
- [ ] Importar los datos actuales
