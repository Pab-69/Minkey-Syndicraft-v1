const os = require('os');
const { ipcMain, shell } = require('electron');
const config = require('./config');
const store = require('./store');
const offlineAuth = require('./auth/offline');
const microsoftAuth = require('./auth/microsoft');
const { syncMods, fetchManifest } = require('./mods/sync');
const { launchGame } = require('./game/launch');
const { getLatestReleaseVersion } = require('./game/vanillaVersion');
const skinManager = require('./skins/skinManager');
const { checkForLauncherUpdate } = require('./updateCheck');

let isPlaying = false;
let lastKnownUpdate = null;

function registerIpcHandlers(mainWindow) {
  const send = (channel, payload) => {
    if (mainWindow && !mainWindow.isDestroyed()) {
      mainWindow.webContents.send(channel, payload);
    }
  };
  const sendState = (state, extra = {}) => send('game:state', { state, ...extra });
  const sendProgress = (payload) => send('game:progress', payload);
  const sendLog = (line) => send('game:log', line);

  ipcMain.handle('app:check-update', async () => {
    lastKnownUpdate = await checkForLauncherUpdate();
    return lastKnownUpdate;
  });

  ipcMain.handle('app:open-update-link', async () => {
    if (lastKnownUpdate) await shell.openExternal(lastKnownUpdate.url);
    return { ok: true };
  });

  ipcMain.handle('info:get', async () => {
    try {
      const manifestUrl = store.get('manifestUrl') || config.DEFAULT_MANIFEST_URL;
      const manifest = await fetchManifest(manifestUrl);
      return { text: manifest.info || null };
    } catch {
      return { text: null };
    }
  });

  ipcMain.handle('settings:get', () => {
    const settings = store.getAll();
    const systemMemoryGb = Math.max(2, Math.floor(os.totalmem() / 1024 ** 3));
    // Garde au moins 1 Go pour l'OS, au cas ou le reglage stocke depasse
    // ce qui est reellement disponible sur cette machine (ex: fichier de
    // reglages copie depuis un PC plus puissant).
    const maxAllowedGb = Math.max(2, systemMemoryGb - 1);
    const memoryMaxGb = Math.min(settings.memoryMaxGb, maxAllowedGb);
    const memoryMinGb = Math.min(settings.memoryMinGb, memoryMaxGb);

    return {
      account: settings.account,
      memoryMinGb,
      memoryMaxGb,
      systemMemoryGb,
      maxAllowedGb,
      manifestUrl: settings.manifestUrl || config.DEFAULT_MANIFEST_URL,
      gameWindowWidth: settings.gameWindowWidth,
      gameWindowHeight: settings.gameWindowHeight,
      gameWindowFullscreen: settings.gameWindowFullscreen
    };
  });

  ipcMain.handle('settings:set-memory', (_event, { minGb, maxGb }) => {
    const systemMemoryGb = Math.max(2, Math.floor(os.totalmem() / 1024 ** 3));
    const maxAllowedGb = Math.max(2, systemMemoryGb - 1);
    const min = Math.max(1, Math.min(maxAllowedGb, Math.round(minGb)));
    const max = Math.max(min, Math.min(maxAllowedGb, Math.round(maxGb)));
    store.setMany({ memoryMinGb: min, memoryMaxGb: max });
    return { minGb: min, maxGb: max };
  });

  ipcMain.handle('settings:set-resolution', (_event, { width, height, fullscreen }) => {
    const safeWidth = Math.max(640, Math.round(width) || 1280);
    const safeHeight = Math.max(480, Math.round(height) || 720);
    store.setMany({
      gameWindowWidth: safeWidth,
      gameWindowHeight: safeHeight,
      gameWindowFullscreen: !!fullscreen
    });
    return { width: safeWidth, height: safeHeight, fullscreen: !!fullscreen };
  });

  ipcMain.handle('auth:login-microsoft', async () => {
    try {
      const account = await microsoftAuth.loginMicrosoft();
      return { ok: true, account };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('auth:login-offline', async (_event, username) => {
    try {
      const auth = offlineAuth.getOfflineAuth(username);
      const account = { type: 'offline', username: auth.name, uuid: auth.uuid };
      store.setMany({ account, msmcToken: null });
      return { ok: true, account };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('auth:logout', () => {
    store.setMany({ account: null, msmcToken: null });
    return { ok: true };
  });

  ipcMain.handle('auth:get-account', () => store.get('account'));

  ipcMain.handle('skin:pick-file', async () => {
    try {
      const result = await skinManager.pickSkinFile();
      if (!result) return { ok: false, cancelled: true };
      store.set('skin', { source: result.source });
      return { ok: true, previewDataUrl: result.previewDataUrl };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('skin:set-from-username', async (_event, username) => {
    try {
      const result = await skinManager.setSkinFromUsername(username);
      store.set('skin', { source: result.source, sourceUsername: result.sourceUsername });
      return { ok: true, previewDataUrl: result.previewDataUrl };
    } catch (err) {
      return { ok: false, error: err.message || String(err) };
    }
  });

  ipcMain.handle('skin:get', async () => {
    const preview = await skinManager.getSkinPreview();
    return { ...store.get('skin'), previewDataUrl: preview ? preview.previewDataUrl : null };
  });

  ipcMain.handle('skin:clear', async () => {
    await skinManager.clearSkin();
    store.set('skin', null);
    return { ok: true };
  });

  ipcMain.handle('game:open-instance-folder', async () => {
    await shell.openPath(config.getInstanceDir());
    return { ok: true };
  });

  ipcMain.handle('game:play', async (_event, profile = 'modpack') => {
    if (isPlaying) return { ok: false, error: 'Le jeu est deja en cours de lancement.' };

    const account = store.get('account');
    if (!account) {
      return { ok: false, error: 'Aucun compte selectionne.' };
    }

    isPlaying = true;
    try {
      let manifest;
      let instanceDir;

      if (profile === 'vanilla') {
        // Profil sans mods (ex: LAN entre amis) : toujours la derniere
        // version officielle, dans son propre dossier d'instance, jamais
        // melange avec le modpack.
        sendState('checking', { profile });
        const version = await getLatestReleaseVersion();
        manifest = { minecraft: { version, type: 'release' } };
        instanceDir = config.getVanillaInstanceDir();
      } else if (profile === 'cheat') {
        // Profil "defi PvP full triche" : son propre manifest/instance,
        // jamais melange avec le modpack ou le vanilla.
        instanceDir = config.getCheatInstanceDir();
        sendState('checking', { profile });
        const result = await syncMods(
          config.CHEAT_MANIFEST_URL,
          (payload) => {
            sendState('updating', { profile });
            sendProgress({ ...payload, profile });
          },
          instanceDir
        );
        manifest = result.manifest;
      } else {
        instanceDir = config.getInstanceDir();
        const manifestUrl = store.get('manifestUrl') || config.DEFAULT_MANIFEST_URL;

        sendState('checking', { profile });
        const result = await syncMods(manifestUrl, (payload) => {
          sendState('updating', { profile });
          sendProgress({ ...payload, profile });
        });
        manifest = result.manifest;
      }

      sendState('authenticating', { profile });
      let authorization;
      if (account.type === 'microsoft') {
        const fresh = await microsoftAuth.getFreshAuthorization();
        authorization = fresh.authorization;
      } else {
        authorization = offlineAuth.getOfflineAuth(account.username);
      }

      if (profile === 'modpack') {
        await skinManager.syncSkinToInstance(authorization.name);
      }

      sendState('preparing', { profile });
      const { minGb, maxGb } = { minGb: store.get('memoryMinGb'), maxGb: store.get('memoryMaxGb') };
      const { process: gameProcess } = await launchGame({
        manifest,
        authorization,
        instanceDir,
        memoryMinGb: minGb,
        memoryMaxGb: maxGb,
        gameWindowWidth: store.get('gameWindowWidth'),
        gameWindowHeight: store.get('gameWindowHeight'),
        gameWindowFullscreen: store.get('gameWindowFullscreen'),
        onProgress: (payload) => sendProgress({ ...payload, profile }),
        onLog: sendLog
      });

      sendState('playing', { profile });

      gameProcess.on('close', () => {
        isPlaying = false;
        sendState('idle', { profile });
      });

      return { ok: true };
    } catch (err) {
      isPlaying = false;
      sendState('error', { profile, message: err.message || String(err) });
      return { ok: false, error: err.message || String(err) };
    }
  });
}

module.exports = { registerIpcHandlers };
