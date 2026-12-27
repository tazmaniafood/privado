# Hoy te toca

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
- No instalar ahí Claude Code ni modelos de IA.
- La app corre con un usuario sin root. SSH solo con llave, y firewall con 22, 80 y 443.
- Verificar que la llave entra antes de desactivar la contraseña.
- Preguntar antes de borrar, abrir puertos, cambiar SSH o DNS, o gastar dinero.
- No pedir claves por el chat. Indicar en qué archivo van y las pone Omar.

## La app
- `public/index.html` es la interfaz completa. Pantallas, diseño y método no se rediseñan.
- `public/adaptador.js` le ofrece `window.claude.use()` (`db`, `sample`, `assets`) contra nuestro servidor. Voz y dictado usan los del navegador.
- `server/`: Node sin framework. `index.js` (rutas), `auth.js` (login), `db.js` (PostgreSQL), `ai.js` (API de Claude).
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
| `POST /api/ai` | Claude, con respuesta en vivo y tope mensual |

## Instalar y actualizar (en el servidor, como root)
- Las dos cosas: `bash /opt/hoytetoca/deploy/actualizar.sh`
- nginx: dentro del bloque HTTPS, `include /opt/hoytetoca/deploy/nginx-app.conf;`
- Clave de Claude y tope de gasto: `/etc/hoytetoca/.env`. La clave la escribe Omar. Después, `systemctl restart hoytetoca`.
- Usuario y clave de la app: `cd /opt/hoytetoca && sudo -u hoytetoca node server/usuario.js`. Lo ejecuta Omar.
- Datos y archivos: `/var/lib/hoytetoca`. Copia diaria de la base a las 3:30 en `backups/`.
- Registros: `journalctl -u hoytetoca`

## Pruebas
`PGDATABASE=hoytetoca_prueba npm test`. Borran datos: nunca contra la base real.

## Estado
- [x] Interfaz
- [x] Servidor, base de datos y login
- [x] Adaptador de IA y archivos
- [x] Copia diaria de la base (en el mismo servidor; falta una copia fuera y la de los archivos)
- [ ] Avisos al celular
- [ ] Importar los datos actuales
