const { app, BrowserWindow, dialog, session } = require('electron');
const { randomBytes } = require('node:crypto');
const { fork } = require('node:child_process');
const { join, basename } = require('node:path');

let ventana;
let servidor;
let cerrando = false;
let arranque;
const clave = randomBytes(32).toString('hex');

function salir() {
  if (cerrando) return;
  cerrando = true;
  clearTimeout(arranque);
  if (!servidor || servidor.exitCode !== null || servidor.signalCode) return app.quit();
  // Cerrar IPC hace que Node drene HTTP y cierre SQLite, incluso si Electron muere.
  if (servidor.connected) servidor.disconnect();
  const limite = setTimeout(() => servidor.kill('SIGKILL'), 12_000);
  servidor.once('exit', () => { clearTimeout(limite); app.quit(); });
}

function fallo(mensaje) {
  if (!cerrando) dialog.showErrorBox('No se pudo abrir SIGEM', mensaje);
  salir();
}

function mostrar(puerto) {
  if (cerrando) return;
  clearTimeout(arranque);
  const origen = 'http://127.0.0.1:' + puerto;
  const mismaPagina = url => {
    try { return new URL(url).origin === origen; } catch { return false; }
  };
  const sesion = session.defaultSession;
  sesion.setPermissionRequestHandler((_contenido, _permiso, responder) => responder(false));
  sesion.setPermissionCheckHandler(() => false);
  sesion.webRequest.onBeforeRequest({ urls: ['http://*/*', 'https://*/*', 'ws://*/*', 'wss://*/*'] },
    (peticion, responder) => responder({ cancel: !mismaPagina(peticion.url) }));
  sesion.webRequest.onBeforeSendHeaders({ urls: ['http://127.0.0.1/*'] }, (peticion, responder) => {
    if (!mismaPagina(peticion.url)) return responder({ cancel: true });
    peticion.requestHeaders['X-Sigem-Ventana'] = clave;
    responder({ requestHeaders: peticion.requestHeaders });
  });
  ventana = new BrowserWindow({
    title: 'SIGEM', width: 1180, height: 800, minWidth: 580, minHeight: 480,
    backgroundColor: '#0b3354', show: false, autoHideMenuBar: true,
    webPreferences: { sandbox: true, nodeIntegration: false, contextIsolation: true, webviewTag: false },
  });
  const contenido = ventana.webContents;
  contenido.setUserAgent(contenido.getUserAgent() + ' SIGEM-Escritorio/1');
  contenido.setWindowOpenHandler(() => ({ action: 'deny' }));
  contenido.on('will-frame-navigate', evento => {
    if (!mismaPagina(evento.url)) evento.preventDefault();
  });
  sesion.on('will-download', (evento, archivo, emisor) => {
    if (emisor !== contenido || !mismaPagina(archivo.getURL()) || !archivo.getFilename().toLowerCase().endsWith('.zip')) {
      evento.preventDefault();
      return;
    }
    archivo.setSaveDialogOptions({
      title: 'Guardar respaldo de SIGEM', defaultPath: join(app.getPath('downloads'), basename(archivo.getFilename())),
      filters: [{ name: 'Respaldo SIGEM', extensions: ['zip'] }],
    });
    archivo.once('done', (_evento, estado) => {
      if (estado === 'interrupted' && !cerrando) dialog.showErrorBox('Descarga interrumpida', 'Vuelve a descargar el respaldo.');
    });
  });
  ventana.once('ready-to-show', () => ventana?.show());
  ventana.once('closed', () => { ventana = undefined; salir(); });
  contenido.on('render-process-gone', () => { if (!cerrando) fallo('La ventana se cerró inesperadamente. Vuelve a abrir SIGEM.'); });
  ventana.loadURL(origen + '/login').catch(error => { if (!cerrando) fallo(error.message); });
}

if (!app.requestSingleInstanceLock()) {
  app.quit();
} else {
  app.on('second-instance', () => {
    if (ventana) { if (ventana.isMinimized()) ventana.restore(); ventana.show(); ventana.focus(); }
  });
  app.on('before-quit', evento => {
    if (!cerrando && servidor) { evento.preventDefault(); salir(); }
  });
  app.on('window-all-closed', salir);
  app.whenReady().then(() => {
    const root = join(process.resourcesPath, 'motor');
    const node = join(root, process.platform === 'win32' ? 'node.exe' : 'node');
    servidor = fork(join(root, 'iniciar.mjs'), [], {
      cwd: root, execPath: node, execArgv: [], stdio: ['ignore', 'ignore', 'pipe', 'ipc'], windowsHide: true,
      env: { ...process.env, SIGEM_CLAVE_VENTANA: clave, SIGEM_ESCRITORIO: '1' },
    });
    let detalle = '';
    servidor.stderr.on('data', datos => { detalle = (detalle + datos).slice(-2048); });
    arranque = setTimeout(() => fallo('El servidor local tardó demasiado en iniciar.'), 60_000);
    servidor.on('error', error => fallo(error.message));
    servidor.once('exit', () => { if (!cerrando) fallo(detalle || 'El servidor local se detuvo.'); });
    servidor.once('message', mensaje => {
      if (!Number.isInteger(mensaje?.puerto) || mensaje.puerto < 1 || mensaje.puerto > 65535) return fallo('Puerto local inválido.');
      mostrar(mensaje.puerto);
    });
  }).catch(error => fallo(error.message));
}
