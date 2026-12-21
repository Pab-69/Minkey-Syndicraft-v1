const fs = require('fs');
const fsp = fs.promises;
const path = require('path');
const config = require('../config');

const VERSION_MANIFEST_URL = 'https://piston-meta.mojang.com/mc/game/version_manifest_v2.json';

function cachePath() {
  return path.join(config.getVanillaInstanceDir(), '.launcher', 'latest-release.json');
}

// Resout la derniere version "release" officielle de Minecraft aupres de
// Mojang, pour que le profil Vanilla reste a jour tout seul a chaque sortie
// sans jamais toucher au code du launcher. Garde la derniere valeur connue
// en cache au cas ou la requete echoue (pas d'internet, Mojang hors service...).
async function getLatestReleaseVersion() {
  try {
    const res = await fetch(VERSION_MANIFEST_URL, { cache: 'no-store' });
    if (!res.ok) throw new Error(`HTTP ${res.status}`);
    const data = await res.json();
    const version = data && data.latest && data.latest.release;
    if (!version) throw new Error('Reponse Mojang invalide');

    await fsp.mkdir(path.dirname(cachePath()), { recursive: true });
    await fsp.writeFile(cachePath(), JSON.stringify({ version }), 'utf-8');
    return version;
  } catch (err) {
    try {
      const cached = JSON.parse(await fsp.readFile(cachePath(), 'utf-8'));
      if (cached.version) return cached.version;
    } catch {
      // Pas de cache non plus : on remonte l'erreur d'origine ci-dessous.
    }
    throw new Error(
      `Impossible de recuperer la derniere version de Minecraft (${err.message}). Verifie ta connexion internet.`
    );
  }
}

module.exports = { getLatestReleaseVersion };
