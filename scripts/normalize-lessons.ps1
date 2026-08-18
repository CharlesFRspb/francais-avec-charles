# normalize-lessons.ps1
# Nettoyage de la collection Firestore `lessons` :
#   1. `category` normalisee en 4 familles (+ vocabulaire) au lieu de vide/grammaire/grammar
#   2. Les 5 docs a ID non-slug renommes (copie sur le bon ID, puis suppression de l'ancien)
#   3. `active` ajoute la ou il manque, `order_num` complete
#   4. Champs legacy `order` et `id` supprimes
#
# La progression des eleves n'est pas touchee : elle vit dans
# users/{uid}/progress/{progress_id}, resolu depuis file_path via PROGRESS_ID_MAP
# (dashboard.html), jamais depuis l'ID du doc lesson.
#
# Usage :  .\scripts\normalize-lessons.ps1            -> simulation (n'ecrit rien)
#          .\scripts\normalize-lessons.ps1 -Apply     -> ecrit pour de vrai

param([switch]$Apply)

$ErrorActionPreference = 'Stop'
$proj = 'francais-avec-charles'
$base = "https://firestore.googleapis.com/v1/projects/$proj/databases/(default)/documents/lessons"

$token = (Get-Content "$env:USERPROFILE\.config\configstore\firebase-tools.json" -Raw | ConvertFrom-Json).tokens.access_token
$hdr = @{ Authorization = "Bearer $token" }

# --- Taxonomie : ID courant du doc -> famille ---
$CATEGORY = @{
  # Conjugaison : temps et modes
  'a1-01'                             = 'conjugaison'
  'a1-imperatif-present'              = 'conjugaison'
  'a1-verbes-pronominaux'             = 'conjugaison'
  'a2-01'                             = 'conjugaison'
  'a2-02'                             = 'conjugaison'
  'a2-03'                             = 'conjugaison'
  'a2-futur-simple'                   = 'conjugaison'
  'b1-01'                             = 'conjugaison'
  'b1-concordance-des-temps'          = 'conjugaison'
  'b1-conditionnel-present'           = 'conjugaison'
  'b1-plus-que-parfait'               = 'conjugaison'
  'b1-subjonctif'                     = 'conjugaison'
  'b2-01'                             = 'conjugaison'
  'b2-02'                             = 'conjugaison'
  'b2-conditionnel-passe'             = 'conjugaison'
  'c1-subjonctif-imparfait-pqp'       = 'conjugaison'
  # Pronoms
  'a1-cod-coi-bases'                  = 'pronoms'
  'a2-pronom-y'                       = 'pronoms'
  'a2-pronoms-toniques'               = 'pronoms'
  'b1-pronoms-relatifs-simples'       = 'pronoms'
  'b2-pronoms-relatifs-composes'      = 'pronoms'
  # Groupe nominal
  'a1-articles-definis-indefinis'     = 'groupe-nominal'
  'a1-groupe-nominal'                 = 'groupe-nominal'
  'a2-superlatif'                     = 'groupe-nominal'
  'b1-02'                             = 'groupe-nominal'
  'b2-articles'                       = 'groupe-nominal'
  # Syntaxe de la phrase
  'b1-03'                             = 'syntaxe'
  'b1-discours-indirect-present'      = 'syntaxe'
  'b2-voix-passive'                   = 'syntaxe'
  'c1-discours-rapporte-modalisation' = 'syntaxe'
  'c1-inversion-stylistique'          = 'syntaxe'
  'c1-phrase-complexe'                = 'syntaxe'
  # Vocabulaire thematique (leçons tools-*)
  'b1-vocab-travail'                  = 'vocabulaire'
}

# --- IDs auto-generes / invalides -> slug attendu (= convention ID = slug) ---
$RENAME = @{
  # Vide : les 5 renommages ont ete appliques le 2026-08-18. Laisse en place pour
  # le cas ou un nouveau doc serait recree avec un ID auto-genere (addDoc).
}

# `order` est un doublon legacy de `order_num` ; `id` reproduit le nom du doc.
$DROP = @('order', 'id')

# order_num manquants a completer
$ORDER_FIX = @{ 'b2-02' = 2 }

$docs = (Invoke-RestMethod -Uri "${base}?pageSize=100" -Headers $hdr).documents
Write-Host "$($docs.Count) documents lus." -ForegroundColor Cyan
if (-not $Apply) { Write-Host "MODE SIMULATION - rien ne sera ecrit (relancer avec -Apply)`n" -ForegroundColor Yellow }

$uncategorized = @()

foreach ($d in $docs) {
  $id = ($d.name -split '/')[-1]
  $changes = @()

  # On repart des champs existants, en jetant les champs legacy.
  $fields = @{}
  $dropped = @()
  foreach ($p in $d.fields.PSObject.Properties) {
    if ($DROP -contains $p.Name) { $dropped += $p.Name } else { $fields[$p.Name] = $p.Value }
  }
  if ($dropped.Count) { $changes += "drop " + ($dropped -join ',') }

  $cat = $CATEGORY[$id]
  if ($cat) {
    if ($fields['category'].stringValue -ne $cat) { $changes += "category=$cat" }
    $fields['category'] = @{ stringValue = $cat }
  } else {
    $uncategorized += $id
  }

  if (-not $fields.ContainsKey('active')) {
    $fields['active'] = @{ booleanValue = $true }
    $changes += 'active=true'
  }

  if ($ORDER_FIX.ContainsKey($id) -and -not $fields.ContainsKey('order_num')) {
    $fields['order_num'] = @{ integerValue = "$($ORDER_FIX[$id])" }
    $changes += "order_num=$($ORDER_FIX[$id])"
  }

  # Titres saisis en minuscule ("futur proche") -> capitale initiale.
  $tf = $fields['title_fr'].stringValue
  if ($tf -and ($tf.Substring(0, 1) -cmatch '[a-z]')) {
    $tf2 = $tf.Substring(0, 1).ToUpper() + $tf.Substring(1)
    $fields['title_fr'] = @{ stringValue = $tf2 }
    $changes += 'title_fr capitalise'
  }

  $target = $RENAME[$id]
  $isRename = [bool]$target
  if (-not $target) { $target = $id }
  if ($isRename) { $changes += "RENOMME -> $target" }

  if (-not $changes.Count) { Write-Host "  = $id (rien a faire)" -ForegroundColor DarkGray; continue }
  Write-Host "  * $id : $($changes -join ' | ')" -ForegroundColor Green
  if (-not $Apply) { continue }

  $body = [System.Text.Encoding]::UTF8.GetBytes((@{ fields = $fields } | ConvertTo-Json -Depth 6 -Compress))
  $ct = 'application/json; charset=utf-8'

  if ($isRename) {
    # Creation sur le bon ID, puis suppression de l'ancien doc.
    Invoke-RestMethod -Uri "${base}?documentId=$target" -Method POST -Headers $hdr -ContentType $ct -Body $body | Out-Null
    Invoke-RestMethod -Uri "$base/$([uri]::EscapeDataString($id))" -Method DELETE -Headers $hdr | Out-Null
  } else {
    # updateMask : indispensable pour que les champs absents du body (order, id)
    # soient reellement supprimes du document.
    $mask = ($fields.Keys + $dropped | ForEach-Object { "updateMask.fieldPaths=$_" }) -join '&'
    Invoke-RestMethod -Uri "$base/$([uri]::EscapeDataString($id))?$mask" -Method PATCH -Headers $hdr -ContentType $ct -Body $body | Out-Null
  }
}

if ($uncategorized.Count) {
  Write-Host "`nSans categorie (a ajouter dans `$CATEGORY) : $($uncategorized -join ', ')" -ForegroundColor Yellow
}
Write-Host "`nTermine." -ForegroundColor Cyan
