const path = require('path');
const { app } = require('electron');

// URL par defaut du manifest qui decrit les mods, la version de Minecraft
// et l'adresse du serveur. C'est le SEUL fichier que l'hote du serveur a besoin
// de modifier + pousser sur GitHub pour que tous les launchers des copains
// se mettent a jour automatiquement au prochain lancement.
const DEFAULT_MANIFEST_URL =
  'https://raw.githubusercontent.com/Pab-69/Minkey-Syndicraft-v1/main/manifest/manifest.json';

// Manifest du profil "Cheat" (defi PvP full triche en LAN) : meme format,
// mais sa propre liste de mods/version/loader, independante du modpack.
const CHEAT_MANIFEST_URL =
  'https://raw.githubusercontent.com/Pab-69/Minkey-Syndicraft-v1/main/manifest/cheat-manifest.json';

// Dossier racine ou tout est installe (Minecraft, mods, java portable, comptes...)
function getInstanceDir() {
  return path.join(app.getPath('userData'), 'instance');
}

// Instance separee pour le profil "Vanilla" (parties sans mods, ex: LAN
// entre amis) : jamais le meme dossier que le modpack, pour ne jamais
// melanger mondes/options/mods entre les deux.
function getVanillaInstanceDir() {
  return path.join(app.getPath('userData'), 'instance-vanilla');
}

// Instance separee pour le profil "Cheat" (defi PvP full triche en LAN) :
// son propre dossier, pour ne jamais melanger le client triche avec le
// modpack ou le vanilla.
function getCheatInstanceDir() {
  return path.join(app.getPath('userData'), 'instance-cheat');
}

function getJavaDir() {
  return path.join(app.getPath('userData'), 'java-runtime');
}

function getSettingsPath() {
  return path.join(app.getPath('userData'), 'settings.json');
}

function getInstalledFilesLockPath(instanceDir = getInstanceDir()) {
  return path.join(instanceDir, '.launcher', 'installed-files.json');
}

module.exports = {
  DEFAULT_MANIFEST_URL,
  CHEAT_MANIFEST_URL,
  getInstanceDir,
  getVanillaInstanceDir,
  getCheatInstanceDir,
  getJavaDir,
  getSettingsPath,
  getInstalledFilesLockPath
};
