#!/usr/bin/env node
/**
 * Contrôle hors ligne du site, lancé par la CI avant chaque déploiement.
 * Aucune dépendance, aucun accès réseau. Code de sortie 1 si un problème
 * est trouvé, avec la liste des erreurs.
 *
 * Vérifie :
 *  1. que chaque lien et ressource locale (href, src, import) existe
 *     et n'est pas exclu du déploiement par firebase.json ;
 *  2. que chaque leçon est cohérente : entrée dans PROGRESS_ID_MAP,
 *     même progressId dans initLessonSync, clé de stockage
 *     lesson_progress_<progressId>.
 *
 * Usage : node tools/check-site.mjs [dossier-du-site]
 */
import fs from 'node:fs';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const repo = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
const config = JSON.parse(fs.readFileSync(path.join(repo, 'firebase.json'), 'utf8'));
const site = path.resolve(repo, process.argv[2] || config.hosting.public || '.');
const errors = [];
const err = (file, msg) => errors.push(`${path.relative(repo, file).replace(/\\/g, '/')} : ${msg}`);

// ---- Motifs « ignore » de firebase.json, traduits en expressions régulières ----
function globToRegex(glob) {
  let re = '';
  for (let i = 0; i < glob.length; i++) {
    const c = glob[i];
    if (c === '*' && glob[i + 1] === '*') {
      i++;
      if (glob[i + 1] === '/') { re += '(?:.*/)?'; i++; }   // « **/ » : zéro ou plusieurs dossiers
      else re += '.*';
    }
    else if (c === '*') re += '[^/]*';
    else if (c === '?') re += '[^/]';
    else re += c.replace(/[.+^${}()|[\]\\]/g, '\\$&');
  }
  return new RegExp('^' + re + '$');
}
const ignored = (config.hosting.ignore || []).map(globToRegex);
const isIgnored = rel => ignored.some(re => re.test(rel) || rel.split('/').some((_, i, a) => re.test(a.slice(0, i + 1).join('/'))));

// ---- Fichiers publiés ----
function walk(dir, out = []) {
  for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, e.name);
    const rel = path.relative(site, full).replace(/\\/g, '/');
    if (isIgnored(rel)) continue;
    if (e.isDirectory()) walk(full, out); else out.push(full);
  }
  return out;
}
const published = walk(site);
const publishedSet = new Set(published.map(f => path.relative(site, f).replace(/\\/g, '/')));
const pages = published.filter(f => f.endsWith('.html'));

// Une cible existe si le fichier est publié, ou sa forme sans extension (cleanUrls).
function resolves(fromFile, ref) {
  const clean = ref.split('#')[0].split('?')[0];
  if (!clean) return true;
  const abs = clean.startsWith('/')
    ? path.join(site, clean)
    : path.resolve(path.dirname(fromFile), clean);
  const rel = path.relative(site, abs).replace(/\\/g, '/');
  if (rel.startsWith('..')) return false;
  if (rel === '' ) return true;
  return publishedSet.has(rel) || publishedSet.has(rel + '.html') || publishedSet.has(rel.replace(/\/$/, '') + '/index.html');
}

const SKIP = /^(https?:|mailto:|tel:|data:|javascript:|#|\/\/)|\$\{|\{\{/;

// ---- 1. Liens et ressources ----
for (const page of pages) {
  const html = fs.readFileSync(page, 'utf8');
  const refs = [...html.matchAll(/\b(?:href|src)=["']([^"']+)["']/g)].map(m => m[1]);
  for (const m of html.matchAll(/\bimport\s+(?:[^'"]*?from\s+)?["'](\.{1,2}\/[^"']+)["']/g)) refs.push(m[1]);
  for (const ref of refs) {
    if (SKIP.test(ref)) continue;
    if (!resolves(page, ref)) err(page, `cible introuvable ou non publiée : ${ref}`);
  }
}
for (const js of published.filter(f => f.endsWith('.js'))) {
  const code = fs.readFileSync(js, 'utf8');
  for (const m of code.matchAll(/\bimport\s+(?:[^'"]*?from\s+)?["'](\.{1,2}\/[^"']+)["']/g)) {
    if (!resolves(js, m[1])) err(js, `import introuvable : ${m[1]}`);
  }
}

// ---- 2. Cohérence des leçons ----
const metaPath = path.join(site, 'js', 'lessons-meta.js');
if (fs.existsSync(metaPath)) {
  const { PROGRESS_ID_MAP } = await import(pathToFileURL(metaPath).href);
  const lessons = pages.filter(p => path.relative(site, p).replace(/\\/g, '/').startsWith('lessons/'));
  for (const page of lessons) {
    const rel = path.relative(site, page).replace(/\\/g, '/');
    const html = fs.readFileSync(page, 'utf8');
    const mapped = PROGRESS_ID_MAP[rel];
    if (!mapped) { err(page, 'absente de PROGRESS_ID_MAP (js/lessons-meta.js)'); continue; }
    const sync = html.match(/initLessonSync\(\{[^}]*progressId:\s*["']([^"']+)["']/);
    if (!sync) err(page, "n'appelle pas initLessonSync (progression non synchronisée)");
    else if (sync[1] !== mapped) err(page, `progressId « ${sync[1]} » ≠ PROGRESS_ID_MAP « ${mapped} »`);
    // Clé écrite en entier, ou composée : 'lesson_progress_' + PROGRESS_ID
    const key = html.match(/STORAGE_KEY\s*=\s*["']([^"']+)["'](\s*\+\s*PROGRESS_ID)?/);
    let keyValue = key && key[1];
    if (key && key[2]) {
      const pid = html.match(/PROGRESS_ID\s*=\s*["']([^"']+)["']/);
      keyValue = pid ? key[1] + pid[1] : null;
    }
    if (key && keyValue !== 'lesson_progress_' + mapped) err(page, `clé de stockage « ${keyValue} » ≠ « lesson_progress_${mapped} »`);
  }
  for (const rel of Object.keys(PROGRESS_ID_MAP)) {
    if (!publishedSet.has(rel)) errors.push(`js/lessons-meta.js : PROGRESS_ID_MAP cite ${rel}, qui n'existe pas`);
  }
}

if (errors.length) {
  console.error(`✗ ${errors.length} problème(s) :\n  - ` + errors.join('\n  - '));
  process.exit(1);
}
console.log(`✓ Site cohérent : ${pages.length} pages, ${published.length} fichiers publiés.`);
