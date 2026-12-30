const { app, BrowserWindow, globalShortcut, ipcMain, safeStorage, screen, session, shell } = require('electron');
const { execFileSync, spawn } = require('child_process');
const crypto = require('crypto');
const fs = require('fs');
const path = require('path');

let autoUpdater = null;
try {
  ({ autoUpdater } = require('electron-updater'));
} catch {
  autoUpdater = null;
}

const BACKEND_PORT = 18472;
const BACKEND_URL = `http://127.0.0.1:${BACKEND_PORT}`;
const LOCAL_API_TOKEN = crypto.randomBytes(32).toString('hex');

function backendHeaders(extra = {}) {
  return {
    'Content-Type': 'application/json',
    'X-TrophyHub-Token': LOCAL_API_TOKEN,
    ...extra,
  };
}

let mainWindow = null;
let overlayWindow = null;
let pythonProcess = null;

let updateState = {
  state: 'idle', // 'idle' | 'checking' | 'available' | 'downloading' | 'downloaded' | 'error'
  version: '',
  percent: 0,
  message: '',
};

function broadcastUpdateState(patch) {
  updateState = { ...updateState, ...patch };
  if (mainWindow && !mainWindow.isDestroyed()) {
    mainWindow.webContents.send('updater:status', updateState);
  }
}

function setupAutoUpdater() {
  if (!app.isPackaged || !autoUpdater) return;
  try {
    autoUpdater.autoDownload = false;
    autoUpdater.autoInstallOnAppQuit = true;

    autoUpdater.on('checking-for-update', () => {
      broadcastUpdateState({ state: 'checking', message: '' });
    });

    autoUpdater.on('update-available', (info) => {
      broadcastUpdateState({
        state: 'available',
        version: (info && info.version) || '',
        percent: 0,
        message: '',
      });
    });

    autoUpdater.on('update-not-available', () => {
      broadcastUpdateState({ state: 'idle', percent: 0, message: '' });
    });

    autoUpdater.on('download-progress', (prog) => {
      broadcastUpdateState({
        state: 'downloading',
        percent: Math.round((prog && prog.percent) || 0),
      });
    });

    autoUpdater.on('update-downloaded', (info) => {
      broadcastUpdateState({
        state: 'downloaded',
        version: (info && info.version) || updateState.version,
        percent: 100,
      });
      // Instala silenciosamente (sem abrir o wizard) e reinicia o TrophyHub automaticamente
      setTimeout(() => {
        try {
          autoUpdater.quitAndInstall(true, true);
        } catch {
          // usuário pode clicar manualmente no botão se necessário
        }
      }, 1000);
    });

    autoUpdater.on('error', (err) => {
      // Só mostra erro se o usuário estava baixando explicitamente
      if (updateState.state === 'downloading') {
        broadcastUpdateState({
          state: 'error',
          message: (err && err.message) || 'Falha ao baixar atualização.',
        });
      } else {
        broadcastUpdateState({ state: 'idle' });
      }
    });
  } catch {
    // ignore
  }
}

let overlayConfig = {
  visible: false,
  position: 'top-left', // 'top-left' | 'top-right' | 'top-bar' | 'bottom-left'
  opacity: 0.78,
  showFps: true,
  showGpu: true,
  showCpu: true,
  showVram: true,
  showRam: true,
};

function getSessionFilePath() {
  return path.join(app.getPath('userData'), 'steam_session.enc');
}

function saveEncryptedSteamSession(payload) {
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(JSON.stringify(payload));
      fs.writeFileSync(getSessionFilePath(), encrypted);
    }
  } catch (err) {
    console.error('Failed to encrypt Steam session:', err);
  }
}

function loadEncryptedSteamSession() {
  try {
    const file = getSessionFilePath();
    if (!fs.existsSync(file) || !safeStorage.isEncryptionAvailable()) {
      return null;
    }
    const raw = fs.readFileSync(file);
    const decrypted = safeStorage.decryptString(raw);
    return JSON.parse(decrypted);
  } catch {
    return null;
  }
}

function clearEncryptedSteamSession() {
  try {
    const file = getSessionFilePath();
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch {
    // ignore
  }
}

function getPsnSessionFilePath() {
  return path.join(app.getPath('userData'), 'psn_session.enc');
}

function saveEncryptedPsnSession(payload) {
  try {
    if (safeStorage.isEncryptionAvailable()) {
      const encrypted = safeStorage.encryptString(JSON.stringify(payload));
      fs.writeFileSync(getPsnSessionFilePath(), encrypted);
      return true;
    }
  } catch (err) {
    console.error('Failed to encrypt PSN session:', err);
  }
  return false;
}

function loadEncryptedPsnSession() {
  try {
    const file = getPsnSessionFilePath();
    if (!fs.existsSync(file) || !safeStorage.isEncryptionAvailable()) {
      return null;
    }
    const raw = fs.readFileSync(file);
    const decrypted = safeStorage.decryptString(raw);
    return JSON.parse(decrypted);
  } catch {
    return null;
  }
}

function clearEncryptedPsnSession() {
  try {
    const file = getPsnSessionFilePath();
    if (fs.existsSync(file)) {
      fs.unlinkSync(file);
    }
  } catch {
    // ignore
  }
}

async function isBackendHealthy() {
  try {
    const res = await fetch(`${BACKEND_URL}/api/health`);
    return res.ok;
  } catch {
    return false;
  }
}

async function ensurePythonBackend() {
  if (await isBackendHealthy()) {
    return;
  }

  if (app.isPackaged) {
    const backendExe = path.join(process.resourcesPath, 'backend', 'trophyhub-backend.exe');
    const toolsDir = path.join(process.resourcesPath, 'tools');
    const userDataDir = path.join(app.getPath('userData'), 'data');
    pythonProcess = spawn(
      backendExe,
      ['--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
      {
        cwd: path.dirname(backendExe),
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          TROPHYHUB_DATA_DIR: userDataDir,
          TROPHYHUB_TOOLS_DIR: toolsDir,
          TROPHYHUB_LOCAL_TOKEN: LOCAL_API_TOKEN,
        },
      }
    );
  } else {
    const projectRoot = path.resolve(__dirname, '..', '..');
    const venvPython = path.join(projectRoot, '.venv', 'Scripts', 'python.exe');
    const pythonCmd = fs.existsSync(venvPython) ? venvPython : 'python';

    pythonProcess = spawn(
      pythonCmd,
      ['-m', 'backend.server', '--host', '127.0.0.1', '--port', String(BACKEND_PORT)],
      {
        cwd: projectRoot,
        windowsHide: true,
        stdio: 'ignore',
        env: {
          ...process.env,
          TROPHYHUB_LOCAL_TOKEN: LOCAL_API_TOKEN,
        },
      }
    );
  }

  for (let i = 0; i < 60; i++) {
    if (await isBackendHealthy()) {
      return;
    }
    await new Promise((r) => setTimeout(r, 250));
  }
}

async function restoreSteamSessionToBackend() {
  const saved = loadEncryptedSteamSession();
  if (!saved || !saved.steam_id64) return;
  try {
    await fetch(`${BACKEND_URL}/api/auth/steam/session`, {
      method: 'POST',
      headers: backendHeaders(),
      body: JSON.stringify({
        steam_id64: saved.steam_id64,
        access_token: saved.access_token || '',
        store_access_token: saved.store_access_token || '',
        persona_name: saved.persona_name || '',
        auto_sync: false,
      }),
    });
  } catch {
    // ignore
  }
}

async function restorePsnSessionToBackend() {
  const saved = loadEncryptedPsnSession();
  if (!saved || !saved.npsso) return;
  try {
    await fetch(`${BACKEND_URL}/api/auth/psn/connect`, {
      method: 'POST',
      headers: backendHeaders(),
      body: JSON.stringify({
        npsso: saved.npsso,
        online_id: saved.online_id || '',
        auth_mode: saved.auth_mode || 'npsso',
        auto_sync: false,
        persist_npsso_in_db: false,
      }),
    });
  } catch {
    // ignore
  }
}

function createMainWindow() {
  mainWindow = new BrowserWindow({
    width: 1360,
    height: 860,
    minWidth: 1020,
    minHeight: 660,
    backgroundColor: '#060608',
    autoHideMenuBar: true,
    titleBarStyle: 'hidden',
    titleBarOverlay: {
      color: '#06060800',
      symbolColor: '#cbd5e1',
      height: 38,
    },
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  // Intercepta links externos clicados acidentalmente
  mainWindow.webContents.setWindowOpenHandler(({ url }) => {
    if (url.startsWith('https://') || url.startsWith('http://') || url.startsWith('steam://')) {
      shell.openExternal(url);
    }
    return { action: 'deny' };
  });

  const devUrl = process.env.TROPHYHUB_VITE_DEV_URL;
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (devUrl) {
    mainWindow.loadURL(devUrl);
  } else if (fs.existsSync(distIndex)) {
    mainWindow.loadFile(distIndex);
  } else {
    mainWindow.loadURL(BACKEND_URL);
  }
}

// ----------------------------------------------------------------------
// IPC: Login 1-Clique Estilo GOG Galaxy / Playnite (QR Code ou Login Oficial)
// ----------------------------------------------------------------------
ipcMain.handle('steam:loginPopup', async () => {
  const partitionName = 'steam-ephemeral-login';
  const authSession = session.fromPartition(partitionName, { cache: false });
  await authSession.clearStorageData();

  return new Promise((resolve) => {
    let resolved = false;

    const popup = new BrowserWindow({
      parent: mainWindow || undefined,
      modal: Boolean(mainWindow),
      width: 520,
      height: 700,
      backgroundColor: '#171a21',
      autoHideMenuBar: true,
      title: 'Conectar com a Steam (QR Code ou Login Oficial Valve)',
      webPreferences: {
        partition: partitionName,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    // Restringe navegação estritamente aos domínios oficiais da Valve
    popup.webContents.on('will-navigate', (event, targetUrl) => {
      try {
        const parsed = new URL(targetUrl);
        const allowed =
          parsed.hostname.endsWith('steamcommunity.com') ||
          parsed.hostname.endsWith('steampowered.com');
        if (!allowed) {
          event.preventDefault();
        }
      } catch {
        event.preventDefault();
      }
    });

    const parseSteamLoginSecure = (cookies) => {
      for (const c of cookies || []) {
        if (!c || !c.value) continue;
        try {
          const decoded = decodeURIComponent(String(c.value));
          const sep = decoded.indexOf('||');
          if (sep > 0) {
            const sid = decoded.slice(0, sep).trim();
            const jwt = decoded.slice(sep + 2).trim();
            if (/^\d{17}$/.test(sid) && jwt.length > 20) {
              return { steam_id64: sid, access_token: jwt };
            }
          }
        } catch {
          // ignore
        }
      }
      return null;
    };

    const tryExtractToken = async () => {
      if (resolved || popup.isDestroyed()) return;
      const currentUrl = popup.webContents.getURL() || '';
      if (!currentUrl.includes('steamcommunity.com') || currentUrl.includes('/login')) {
        return;
      }

      try {
        // 1. Extração primária 100% confiável direto do cookie oficial steamLoginSecure (steamid64||JWT)
        const commCookies = await authSession.cookies.get({
          url: 'https://steamcommunity.com',
          name: 'steamLoginSecure',
        });
        const fromCookie = parseSteamLoginSecure(commCookies);

        const extracted = await popup.webContents.executeJavaScript(`
          (async () => {
            const sid = (typeof g_steamID === 'string' && /^\\d{17}$/.test(g_steamID)) ? g_steamID : '';
            let token = '';
            try {
              const resp = await fetch('https://steamcommunity.com/pointssummary/ajaxgetasyncconfig', {
                credentials: 'include'
              });
              if (resp.ok) {
                const json = await resp.json();
                token = (json && json.data && json.data.webapi_token) ? json.data.webapi_token : '';
              }
            } catch (e) {}
            const nameNode = document.querySelector('.actual_persona_name') || document.querySelector('#account_pulldown');
            const persona = nameNode ? nameNode.textContent.trim() : '';
            return { steam_id64: sid, access_token: token, persona_name: persona };
          })();
        `);

        const finalSid = (fromCookie && fromCookie.steam_id64) || (extracted && extracted.steam_id64) || '';
        const finalToken =
          (extracted && extracted.access_token) || (fromCookie && fromCookie.access_token) || '';
        const finalPersona = (extracted && extracted.persona_name) || '';

        if (finalSid && finalToken) {
          resolved = true;

          // Tenta capturar também o token da loja (store.steampowered.com) na mesma sessão SSO
          let storeToken = '';
          try {
            const storeCookies = await authSession.cookies.get({
              url: 'https://store.steampowered.com',
              name: 'steamLoginSecure',
            });
            const parsedStoreCookie = parseSteamLoginSecure(storeCookies);
            if (parsedStoreCookie && parsedStoreCookie.access_token) {
              storeToken = parsedStoreCookie.access_token;
            }
          } catch {
            // fallback
          }

          if (!storeToken) {
            try {
              await popup.loadURL('https://store.steampowered.com/pointssummary/ajaxgetasyncconfig');
              const storeRaw = await popup.webContents.executeJavaScript(
                'document.body ? document.body.innerText : ""'
              );
              const parsedStore = JSON.parse(storeRaw || '{}');
              if (parsedStore && parsedStore.data && parsedStore.data.webapi_token) {
                storeToken = parsedStore.data.webapi_token;
              }
            } catch {
              // fallback seguro: mantém o token da comunidade
            }
          }

          const fullSession = {
            steam_id64: finalSid,
            access_token: finalToken,
            persona_name: finalPersona,
            store_access_token: storeToken || finalToken,
          };

          saveEncryptedSteamSession(fullSession);
          await authSession.clearStorageData();

          try {
            await fetch(`${BACKEND_URL}/api/auth/steam/session`, {
              method: 'POST',
              headers: backendHeaders(),
              body: JSON.stringify({
                ...fullSession,
                auto_sync: true,
              }),
            });
          } catch {
            // backend sync can also be triggered by renderer
          }

          if (!popup.isDestroyed()) {
            popup.close();
          }
          resolve({ ok: true, ...fullSession });
        }
      } catch {
        // aguarda próxima navegação
      }
    };

    popup.webContents.on('did-finish-load', tryExtractToken);
    popup.webContents.on('did-navigate', tryExtractToken);

    popup.on('closed', async () => {
      await authSession.clearStorageData().catch(() => {});
      if (!resolved) {
        resolved = true;
        resolve({ ok: false, cancelled: true });
      }
    });

    popup.loadURL('https://steamcommunity.com/login/home/?goto=my/profile');
  });
});

ipcMain.handle('steam:clearSession', async () => {
  clearEncryptedSteamSession();
  return { cleared: true };
});

// ----------------------------------------------------------------------
// Login Oficial PlayStation (Sony) em 1 clique -> captura cookie NPSSO
// ----------------------------------------------------------------------
ipcMain.handle('psn:loginPopup', async () => {
  const partitionName = 'psn-ephemeral-login';
  const authSession = session.fromPartition(partitionName, { cache: false });
  await authSession.clearStorageData();

  return new Promise((resolve) => {
    let resolved = false;
    let checking = false;

    const popup = new BrowserWindow({
      parent: mainWindow || undefined,
      modal: Boolean(mainWindow),
      width: 540,
      height: 740,
      backgroundColor: '#0c1020',
      autoHideMenuBar: true,
      title: 'Conectar com a PlayStation Network (Login Oficial Sony)',
      webPreferences: {
        partition: partitionName,
        nodeIntegration: false,
        contextIsolation: true,
        sandbox: true,
      },
    });

    popup.webContents.on('will-navigate', (event, targetUrl) => {
      try {
        const parsed = new URL(targetUrl);
        const host = parsed.hostname.toLowerCase();
        const allowed =
          host.endsWith('playstation.com') ||
          host.endsWith('sony.com') ||
          host.endsWith('sonyentertainmentnetwork.com');
        if (!allowed) {
          event.preventDefault();
        }
      } catch {
        event.preventDefault();
      }
    });

    const tryReadNpsso = async () => {
      if (resolved || checking || popup.isDestroyed()) return;
      const currentUrl = popup.webContents.getURL() || '';
      // Só tenta ler o ssocookie depois de sair da tela de login da Sony
      if (
        currentUrl.includes('id.sonyentertainmentnetwork.com/signin') ||
        currentUrl.includes('ca.account.sony.com/api/authz')
      ) {
        return;
      }

      checking = true;
      try {
        const cookies = await authSession.cookies.get({ name: 'npsso' });
        let npsso = cookies && cookies.length > 0 ? String(cookies[0].value || '').trim() : '';

        if (!npsso && currentUrl.includes('playstation.com')) {
          // Solicita o endpoint oficial ssocookie dentro da mesma sessão autenticada
          const fetched = await popup.webContents.executeJavaScript(`
            (async () => {
              try {
                const r = await fetch('https://ca.account.sony.com/api/v1/ssocookie', {
                  credentials: 'include'
                });
                if (!r.ok) return '';
                const j = await r.json();
                return (j && j.npsso) ? String(j.npsso) : '';
              } catch {
                return '';
              }
            })();
          `);
          if (typeof fetched === 'string' && fetched.trim().length >= 32) {
            npsso = fetched.trim();
          }
        }

        if (npsso && npsso.length >= 32) {
          resolved = true;
          await authSession.clearStorageData().catch(() => {});

          let backendResult = { valid: true, online_id: '', message: 'Conta PlayStation conectada!' };
          const dpapiSaved = saveEncryptedPsnSession({ npsso, auth_mode: 'popup' });
          try {
            const r = await fetch(`${BACKEND_URL}/api/auth/psn/connect`, {
              method: 'POST',
              headers: backendHeaders(),
              body: JSON.stringify({
                npsso,
                auth_mode: 'popup',
                auto_sync: true,
                persist_npsso_in_db: !dpapiSaved,
              }),
            });
            backendResult = await r.json();
            if (backendResult && backendResult.valid && backendResult.online_id && dpapiSaved) {
              saveEncryptedPsnSession({
                npsso,
                online_id: backendResult.online_id,
                auth_mode: 'popup',
              });
            }
          } catch {
            // fallback
          }

          if (!popup.isDestroyed()) {
            popup.close();
          }
          resolve({
            ok: Boolean(backendResult.valid),
            online_id: backendResult.online_id || '',
            message: backendResult.message || '',
          });
        }
      } catch {
        // aguarda próxima navegação
      } finally {
        checking = false;
      }
    };

    popup.webContents.on('did-finish-load', tryReadNpsso);
    popup.webContents.on('did-navigate', tryReadNpsso);

    popup.on('closed', async () => {
      await authSession.clearStorageData().catch(() => {});
      if (!resolved) {
        resolved = true;
        resolve({ ok: false, cancelled: true });
      }
    });

    popup.loadURL('https://www.playstation.com/pt-br/');
  });
});

ipcMain.handle('shell:openExternal', async (_event, targetUrl) => {
  if (
    typeof targetUrl === 'string' &&
    (targetUrl.startsWith('steam://rungameid/') ||
      targetUrl.startsWith('https://') ||
      targetUrl.startsWith('http://'))
  ) {
    await shell.openExternal(targetUrl);
    return { opened: true };
  }
  return { opened: false };
});

// ----------------------------------------------------------------------
// Overlay In-Game Transparente & Click-Through (Zero DLL / Anti-Cheat Safe)
// ----------------------------------------------------------------------
function computeOverlayBounds(position) {
  const { width: sw, height: sh } = screen.getPrimaryDisplay().workAreaSize;
  const margin = 16;
  if (position === 'top-bar') {
    const w = 560;
    return { x: Math.round((sw - w) / 2), y: 10, width: w, height: 46 };
  }
  const w = 236;
  const h = 168;
  if (position === 'top-right') {
    return { x: sw - w - margin, y: margin, width: w, height: h };
  }
  if (position === 'bottom-left') {
    return { x: margin, y: sh - h - margin, width: w, height: h };
  }
  return { x: margin, y: margin, width: w, height: h };
}

function ensureOverlayWindow() {
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    return overlayWindow;
  }
  const bounds = computeOverlayBounds(overlayConfig.position);
  overlayWindow = new BrowserWindow({
    ...bounds,
    transparent: true,
    frame: false,
    resizable: false,
    movable: false,
    focusable: false,
    skipTaskbar: true,
    hasShadow: false,
    alwaysOnTop: true,
    backgroundColor: '#00000000',
    webPreferences: {
      preload: path.join(__dirname, 'preload.cjs'),
      contextIsolation: true,
      nodeIntegration: false,
      sandbox: true,
    },
  });

  overlayWindow.setAlwaysOnTop(true, 'screen-saver');
  overlayWindow.setVisibleOnAllWorkspaces(true, { visibleOnFullScreen: true });
  overlayWindow.setIgnoreMouseEvents(true, { forward: true });

  const devUrl = process.env.TROPHYHUB_VITE_DEV_URL;
  const distIndex = path.join(__dirname, '..', 'dist', 'index.html');
  if (devUrl) {
    overlayWindow.loadURL(`${devUrl}?overlay=1`);
  } else if (fs.existsSync(distIndex)) {
    overlayWindow.loadFile(distIndex, { query: { overlay: '1' } });
  } else {
    overlayWindow.loadURL(`${BACKEND_URL}/?overlay=1`);
  }

  overlayWindow.webContents.on('did-finish-load', () => {
    if (overlayWindow && !overlayWindow.isDestroyed()) {
      overlayWindow.webContents.send('overlay:configChanged', overlayConfig);
    }
  });

  overlayWindow.on('closed', () => {
    overlayWindow = null;
    overlayConfig.visible = false;
  });

  return overlayWindow;
}

function toggleOverlayWindow(forceState) {
  const nextVisible =
    typeof forceState === 'boolean' ? forceState : !overlayConfig.visible;
  overlayConfig.visible = nextVisible;

  if (nextVisible) {
    const win = ensureOverlayWindow();
    win.setBounds(computeOverlayBounds(overlayConfig.position));
    win.showInactive();
    win.webContents.send('overlay:configChanged', overlayConfig);
  } else if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.hide();
  }
  return overlayConfig;
}

ipcMain.handle('overlay:getConfig', () => overlayConfig);
ipcMain.handle('overlay:toggle', (_e, forceState) => toggleOverlayWindow(forceState));
ipcMain.handle('overlay:updateConfig', (_e, patch) => {
  overlayConfig = { ...overlayConfig, ...(patch || {}) };
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.setBounds(computeOverlayBounds(overlayConfig.position));
    overlayWindow.webContents.send('overlay:configChanged', overlayConfig);
    if (overlayConfig.visible) {
      overlayWindow.showInactive();
    } else {
      overlayWindow.hide();
    }
  } else if (overlayConfig.visible) {
    toggleOverlayWindow(true);
  }
  return overlayConfig;
});

ipcMain.on('app:getLocalToken', (event) => {
  event.returnValue = LOCAL_API_TOKEN;
});

ipcMain.handle('psn:saveSession', (_event, payload) => {
  const saved = saveEncryptedPsnSession(payload || {});
  return { saved };
});

ipcMain.handle('psn:clearSession', () => {
  clearEncryptedPsnSession();
  return { cleared: true };
});

ipcMain.handle('updater:getStatus', () => updateState);

ipcMain.handle('updater:check', async () => {
  if (!app.isPackaged || !autoUpdater) return updateState;
  try {
    await autoUpdater.checkForUpdates();
  } catch {
    // silencioso offline
  }
  return updateState;
});

ipcMain.handle('updater:startDownload', async () => {
  if (!app.isPackaged || !autoUpdater) return updateState;
  try {
    broadcastUpdateState({ state: 'downloading', percent: 1, message: '' });
    await autoUpdater.downloadUpdate();
  } catch (err) {
    broadcastUpdateState({
      state: 'error',
      message: (err && err.message) || 'Não foi possível iniciar o download.',
    });
  }
  return updateState;
});

ipcMain.handle('updater:installNow', () => {
  if (app.isPackaged && autoUpdater) {
    autoUpdater.quitAndInstall(true, true);
  }
  return { ok: true };
});

app.whenReady().then(async () => {
  await ensurePythonBackend();
  await restoreSteamSessionToBackend();
  await restorePsnSessionToBackend();
  createMainWindow();
  globalShortcut.register('Alt+O', () => {
    toggleOverlayWindow();
  });

  // Auto-update gratuito via GitHub Releases com popup in-app
  setupAutoUpdater();
  if (app.isPackaged && autoUpdater) {
    setTimeout(() => {
      autoUpdater.checkForUpdates().catch(() => {});
    }, 3500);
  }
});

app.on('window-all-closed', () => {
  app.quit();
});

app.on('will-quit', () => {
  globalShortcut.unregisterAll();
  if (overlayWindow && !overlayWindow.isDestroyed()) {
    overlayWindow.destroy();
  }
  if (pythonProcess && pythonProcess.pid && !pythonProcess.killed) {
    try {
      if (process.platform === 'win32') {
        execFileSync('taskkill', ['/PID', String(pythonProcess.pid), '/T', '/F'], {
          windowsHide: true,
          stdio: 'ignore',
        });
      } else {
        pythonProcess.kill();
      }
    } catch {
      // ignore
    }
  }
});
