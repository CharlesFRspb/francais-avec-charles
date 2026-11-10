# check-lessons.ps1
# Audit d'une leçon nouvellement ajoutée (ou de tout le catalogue).
#
# Depuis la refonte du 2026-08-18, ajouter une leçon demande trois choses
# cohérentes entre elles :
#   1. le fichier lessons/<slug>.html existe dans le depot
#   2. un doc Firestore lessons/<slug> avec category renseignee
#   3. une entree file_path -> progress_id dans js/lessons-meta.js
# Si l'une manque, rien ne casse bruyamment : la lecon tombe dans la mauvaise
# famille, ou sa progression n'est plus reconnue. D'ou ce controle.
#
# Usage :  .\scripts\check-lessons.ps1

$ErrorActionPreference = 'Stop'
$proj = 'francais-avec-charles'
$root = Join-Path (Split-Path $PSScriptRoot -Parent) 'public'   # racine du site publie

$token = (Get-Content "$env:USERPROFILE\.config\configstore\firebase-tools.json" -Raw | ConvertFrom-Json).tokens.access_token
$docs = (Invoke-RestMethod -Uri "https://firestore.googleapis.com/v1/projects/$proj/databases/(default)/documents/lessons?pageSize=100" -Headers @{ Authorization = "Bearer $token" }).documents

$meta = Get-Content (Join-Path $root 'js\lessons-meta.js') -Raw
$VALID = @('conjugaison', 'pronoms', 'groupe-nominal', 'syntaxe', 'vocabulaire')

$problemes = 0
function Probleme($id, $msg) {
  $script:problemes++
  Write-Host ("  X {0} : {1}" -f $id, $msg) -ForegroundColor Red
}

Write-Host "`nAudit de $($docs.Count) lecons`n" -ForegroundColor Cyan

foreach ($d in $docs) {
  $id = ($d.name -split '/')[-1]
  $f  = $d.fields
  $fp = $f.file_path.stringValue
  $ok = $true

  # 1. Convention ID = slug (le slug se lit dans file_path)
  $slug = if ($fp) { [IO.Path]::GetFileNameWithoutExtension($fp) } else { $null }
  if ($fp -and $id -ne $slug -and -not $fp.Contains('/tools-')) {
    Probleme $id "ID different du slug attendu ('$slug') - relancer normalize-lessons.ps1"; $ok = $false
  }

  # 2. Le fichier existe reellement
  if (-not $fp) {
    Probleme $id "file_path absent"; $ok = $false
  } elseif (-not (Test-Path (Join-Path $root $fp.Replace('/', '\')))) {
    Probleme $id "fichier introuvable dans le depot : $fp"; $ok = $false
  }

  # 3. category renseignee et valide.
  #    Sans elle, lecons.html range la lecon dans « Syntaxe » sans rien dire.
  $cat = $f.category.stringValue
  if (-not $cat) {
    Probleme $id "category absente - la lecon tombera dans Syntaxe par defaut"; $ok = $false
  } elseif ($VALID -notcontains $cat) {
    Probleme $id "category invalide : '$cat' (attendu : $($VALID -join ', '))"; $ok = $false
  }

  # 4. Presence dans PROGRESS_ID_MAP (sinon la progression retombe sur l'ID du doc)
  if ($fp -and -not $meta.Contains("'$fp'")) {
    Probleme $id "absente de PROGRESS_ID_MAP dans js/lessons-meta.js"; $ok = $false
  }

  # 5. Champs d'affichage
  foreach ($champ in @('title_fr', 'title_ru', 'level')) {
    if (-not $f.$champ.stringValue) { Probleme $id "$champ vide"; $ok = $false }
  }
  if ($null -eq $f.order_num.integerValue) { Probleme $id "order_num absent"; $ok = $false }
  if ($f.active.booleanValue -ne $true) {
    Write-Host ("  ! {0} : active n'est pas true (la lecon reste pourtant visible : aucun filtre sur ce champ)" -f $id) -ForegroundColor Yellow
  }

  # 6. La lecon est branchee sur js/lesson-sync.js (progression synchronisee).
  #    Sans cet appel elle n enregistre plus rien : depuis la migration du
  #    2026-08-22, saveProgressToFirebase est definie par le module partage
  #    et non plus par la page.
  $chemin = if ($fp) { Join-Path $root $fp.Replace("/", "\") } else { $null }
  if ($chemin -and (Test-Path $chemin)) {
    $html = Get-Content $chemin -Raw -Encoding UTF8
    if ($html -notmatch "initLessonSync") {
      Probleme $id "n appelle pas initLessonSync - relancer: node scripts/add-lesson-sync.js --apply"; $ok = $false
    }
  }

  if ($ok) { Write-Host ("  OK {0}" -f $id) -ForegroundColor DarkGray }
}

# Fichiers presents dans lessons/ mais sans doc Firestore : invisibles pour l'eleve.
$connus = $docs | ForEach-Object { $_.fields.file_path.stringValue }
Get-ChildItem (Join-Path $root 'lessons') -Filter *.html | ForEach-Object {
  $rel = "lessons/$($_.Name)"
  if ($connus -notcontains $rel) {
    Write-Host ("  ! {0} : fichier sans doc Firestore - invisible dans le catalogue" -f $rel) -ForegroundColor Yellow
  }
}

Write-Host ""
if ($problemes -eq 0) { Write-Host "Aucun probleme bloquant." -ForegroundColor Green }
else { Write-Host "$problemes probleme(s) a corriger." -ForegroundColor Red }
