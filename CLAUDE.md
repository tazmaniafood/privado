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
- Hoy depende de `window.claude.use()` para `db`, `sample`, `assets`, `tts` y `dictation`, y carga archivos desde `/_blob/{id}`. El servidor tiene que ofrecer lo mismo con un adaptador.
- El login que trae vive en el navegador y NO protege. No publicar en internet hasta que el login del servidor esté listo.

## Estado
- [x] Interfaz
- [ ] Servidor, base de datos y login
- [ ] Adaptador de IA, archivos y voz
- [ ] Avisos al celular
- [ ] Copias diarias
- [ ] Importar los datos actuales
