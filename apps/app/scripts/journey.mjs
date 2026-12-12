// Le parcours réel d'un membre, joué dans un vrai navigateur à la place de Louis : deux personnes
// s'inscrivent, l'une suit l'autre et publie un projet avec des photos, l'autre le voit arriver dans
// son fil et le regarde, réagit et commente en mentionnant l'auteur (qui le voit dans ses notifications,
// répond, puis masque le commentaire). Un troisième membre signale un second commentaire, qu'un
// administrateur retire (tranche 7a) : celui qui a signalé est prévenu, l'auteur voit pourquoi, les
// autres ne le voient plus. Depuis la confirmation de son signalement, ce membre bloque aussi
// l'auteur du commentaire (tranche 7b) : chacun ne voit plus l'autre, puis il le débloque depuis
// ses « Réglages ». Au début, le premier membre change aussi d'adresse e-mail (tranche « adresse »),
// puis se reconnecte avec la nouvelle. Tranche R2 (« Le compte ») : « Mon compte » devient
// « Réglages », en rubriques (/settings/<rubrique>) ; le second membre renvoie son lien de
// vérification depuis « Vérifie ta boîte mail » ; le premier oublie son mot de passe, en choisit un
// nouveau par le lien reçu, puis le change depuis la rubrique « Sécurité » : chaque fois, son autre
// appareil est déconnecté. Puis le projet devient privé, est supprimé. Tranche R10 (« Ruches ») :
// Léa crée la ruche « Famille » et y invite Sam, qui la rejoint ; Léa publie un projet réservé à la
// ruche, que Sam voit (Actualité, Projets, Fil) et que Malik, hors de la ruche, ne trouve nulle part ;
// Sam quitte la ruche, puis Léa (la dernière) : le projet redevient privé. Tranche R11 (« La
// conformité ») : Max lit les Règles depuis l'accueil avant de s'inscrire (refusé sans les deux cases,
// accepté avec) ; Inès, dont l'accord aux règles manque, voit l'écran « Accepter », coche, et
// retrouve son Fil ; Léa supprime depuis « Mes commentaires » un commentaire sur un projet devenu
// privé. Tranche R12 (« Les projets publics ») : le Fil est à /feed, et / est la vitrine. Léa publie
// « Décollage ! » en « Public » ; un visiteur (sans cookie) l'ouvre par son adresse par langue, lit
// que les commentaires sont réservés aux membres, ouvre « Compte requis » et signale le projet avec
// une adresse ; un administrateur le met en vitrine (l'accueil le montre, Léa le lit dans Activité,
// Inès le voit dans « À la une ») ; Inès rend sa page publique sans sa bio ; Léa repasse le projet
// aux membres : le visiteur lit « Réservé aux membres » et la vitrine le perd. Enfin le compte de
// Léa est supprimé. À chaque
// étape, on vérifie ce que voit chacun (le membre, l'autre membre, une personne sans compte) et ce
// qui reste sur le disque du serveur.
//
// Usage : node apps/app/scripts/journey.mjs <adresse de l'appli> <adresse de l'API>
// Variables d'environnement :
//   JOURNEY_INVITE_CODE  le code d'invitation du serveur essayé ;
//   JOURNEY_MAIL_CMD     une commande qui affiche les logs de l'API, où le serveur d'essai écrit
//                        ses e-mails (ALLOW_CONSOLE_MAIL) : on y lit les liens de vérification ;
//   JOURNEY_MEDIA_CMD    (facultatif) une commande qui liste les fichiers du dossier des médias,
//                        pour vérifier que les fichiers disparaissent avec ce qu'ils illustrent ;
//   JOURNEY_ADMIN_CMD    (facultatif) une commande qui fait d'un membre un administrateur de la
//                        modération, son adresse ajoutée à la fin (infra/grant-admin.sh sur la
//                        pile d'essai). Sans elle, la base doit le faire seule : le parcours local
//                        (journey-local.mjs) prépare la sienne pour le compte « admin-… » ;
//   JOURNEY_FORGET_RULES_CMD  (facultatif, R11) une commande qui efface l'accord aux règles d'un
//                        membre, son adresse ajoutée à la fin : c'est ainsi qu'Inès « a oublié
//                        d'accepter ». Sans elle, le parcours local la remplace par un déclencheur de
//                        sa base (JOURNEY_RULES_TRIGGER=1, posé par journey-local.mjs) ; sans l'un ni
//                        l'autre, cette étape est passée, et le dit ;
//   JOURNEY_SCOUT_CODE   (facultatif, R20) le code des Éclaireuses du serveur (SCOUT_INVITE_CODE) :
//                        un membre devient Éclaireur, envoie un retour par la Goutte, et
//                        l'administrateur le passe en « Corrigé ». Sans lui, cette étape est passée ;
//   JOURNEY_SHELL        (facultatif) le shell de ces commandes (par défaut celui du système).
// La pile d'essai (infra/stack-test.sh) le lance sur https://ruche.localhost. Jamais sur le vrai site :
// il crée des comptes, et le vrai site n'écrit pas ses e-mails dans les logs.
import { execSync } from 'node:child_process'
import { randomBytes } from 'node:crypto'
import { crc32, deflateSync } from 'node:zlib'
import { chromium } from 'playwright'

const [appUrl, apiUrl] = process.argv.slice(2)
const inviteCode = process.env.JOURNEY_INVITE_CODE ?? ''
const mailCommand = process.env.JOURNEY_MAIL_CMD
const mediaCommand = process.env.JOURNEY_MEDIA_CMD
const shell = process.env.JOURNEY_SHELL
const adminCommand = process.env.JOURNEY_ADMIN_CMD
// R20 : le code des Éclaireuses du serveur essayé (SCOUT_INVITE_CODE de l'API). Facultatif : sans
// lui, l'étape des Éclaireuses est passée.
const scoutCode = process.env.JOURNEY_SCOUT_CODE ?? ''
// R11 : un membre dont l'accord aux règles manque (le cas d'un membre inscrit avant leur arrivée).
// Aucune route de l'API ne retire un accord : soit une commande l'efface dans la base une fois
// l'inscription faite, soit la base elle-même ne l'écrit pas (le parcours local pose un
// déclencheur, journey-local.mjs). Ni l'une ni l'autre : cette partie du parcours est passée, et
// elle le dit.
const forgetRulesCommand = process.env.JOURNEY_FORGET_RULES_CMD
const rulesDroppedByDatabase = process.env.JOURNEY_RULES_TRIGGER === '1'
const canForgetRules = Boolean(forgetRulesCommand) || rulesDroppedByDatabase
if (!appUrl?.startsWith('http') || !apiUrl?.startsWith('http') || !mailCommand) {
  console.error(
    'Usage : JOURNEY_MAIL_CMD=… node apps/app/scripts/journey.mjs <adresse de l’appli> <adresse de l’API>',
  )
  process.exit(2)
}

// --- Petits outils ---------------------------------------------------------------------------

const step = (text) => console.log(`\n▶ ${text}`)
const fail = (text) => {
  throw new Error(text)
}
/**
 * Cherche un élément par son rôle et son nom lu, en nom EXACT par défaut. Playwright, lui, cherche
 * par défaut « un nom qui contient » le texte, sans tenir compte de la casse : « Mon agent de
 * recettes » trouvait aussi le lien « Tester Mon agent de recettes, ouvre un site externe », et le
 * parcours échouait loin de la cause (R4). Ici, `exact: true` (nom entier, majuscules comprises) est
 * la règle ; une recherche partielle voulue le dit, `{ exact: false }`, avec la raison en commentaire.
 * `scope` est une page ou un morceau de page (un Locator). Sans `name`, on cherche le rôle seul.
 * Une expression régulière comme nom reste telle quelle (`exact` n'y change rien).
 */
const byRole = (scope, role, name, options = {}) =>
  scope.getByRole(role, name === undefined ? options : { exact: true, ...options, name })
/**
 * R5b : l'exemplaire visible d'un texte de commentaire. Il est aussi repris, caché, dans ce qui décrit
 * les boutons de sa carte, et dans la mesure de « Lire la suite » ; Playwright compte certaines de
 * ces copies comme visibles (elles occupent un peu de place) : on garde la première.
 */
const shownText = (page, text, exact = true) =>
  page.getByText(text, { exact }).filter({ visible: true }).first()
/** R5b : ce membre passe sur un téléphone (la feuille des commentaires), puis revient à l'ordinateur. */
const asPhone = (page) => page.setViewportSize({ width: 390, height: 844 })
const asDesktop = (page) => page.setViewportSize({ width: 1280, height: 900 })
const expectEqual = (what, actual, expected) => {
  if (actual !== expected) fail(`${what} : attendu ${expected}, obtenu ${actual}`)
  console.log(`  ok : ${what} (${actual})`)
}
// Attend qu'une condition devienne vraie : le serveur traite les envois les uns après les autres.
const waitFor = async (what, check, timeout = 15_000) => {
  const end = Date.now() + timeout
  for (;;) {
    const value = await check()
    if (value) return value
    if (Date.now() > end) fail(`délai dépassé : ${what}`)
    await new Promise((resolve) => setTimeout(resolve, 250))
  }
}

/**
 * Une image PNG d'une seule couleur, fabriquée ici même (sans fichier ni dépendance) : un PNG est
 * une signature suivie de « morceaux » (en-tête, pixels compressés, fin), chacun avec sa somme de
 * contrôle CRC.
 */
const png = (width, height, [r, g, b]) => {
  const chunk = (type, data) => {
    const length = Buffer.alloc(4)
    length.writeUInt32BE(data.length)
    const body = Buffer.concat([Buffer.from(type), data])
    const crc = Buffer.alloc(4)
    crc.writeUInt32BE(crc32(body))
    return Buffer.concat([length, body, crc])
  }
  const header = Buffer.alloc(13)
  header.writeUInt32BE(width, 0)
  header.writeUInt32BE(height, 4)
  header.set([8, 2, 0, 0, 0], 8) // 8 bits par couleur, en RVB, sans entrelacement
  // Chaque ligne commence par un octet « filtre » (0 : aucun), puis ses pixels.
  const row = Buffer.concat([Buffer.from([0]), Buffer.alloc(width * 3)])
  for (let x = 0; x < width; x++) row.set([r, g, b], 1 + x * 3)
  const pixels = deflateSync(Buffer.concat(Array.from({ length: height }, () => row)))
  return Buffer.concat([
    Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a]),
    chunk('IHDR', header),
    chunk('IDAT', pixels),
    chunk('IEND', Buffer.alloc(0)),
  ])
}
const image = (name, width, height, color) => ({
  name: `${name}.png`,
  mimeType: 'image/png',
  buffer: png(width, height, color),
})

/** Les fichiers du dossier des médias, rangés par sous-dossier. */
const mediaFiles = () => {
  const lines = execSync(mediaCommand, { encoding: 'utf8', shell })
    .split('\n')
    .map((line) => line.replaceAll('\\', '/')) // les chemins Windows séparent par « \ »
  const count = (folder) => lines.filter((line) => line.includes(`/${folder}/`)).length
  return { avatars: count('avatars'), visuals: count('visuals') }
}
// Ce qui est déjà sur le disque avant le parcours : on ne compte que ce qu'il ajoute ou retire.
const before = mediaCommand ? mediaFiles() : { avatars: 0, visuals: 0 }
const expectMedia = async (what, added) => {
  if (!mediaCommand) return console.log(`  (fichiers non vérifiés : ${what})`)
  const expected = {
    avatars: before.avatars + added.avatars,
    visuals: before.visuals + added.visuals,
  }
  // Un fichier est effacé juste après la réponse de l'API : on lui laisse un instant.
  const files = await waitFor(what, () => {
    const files = mediaFiles()
    return files.avatars === expected.avatars && files.visuals === expected.visuals && files
  }).catch(() => mediaFiles())
  expectEqual(`${what} : avatars sur le disque`, files.avatars, expected.avatars)
  expectEqual(`${what} : photos sur le disque`, files.visuals, expected.visuals)
}

/**
 * Le lien de vérification envoyé à cette adresse (la console de l'API écrit l'e-mail entier) : celui
 * du dernier e-mail reçu. `except` (tranche « adresse ») : un lien déjà lu, qu'on ne veut pas ; on
 * attend alors l'e-mail suivant (l'adresse de Léa a déjà reçu celui de son inscription).
 */
const verificationLink = (email, except) =>
  waitFor(`lien de vérification pour ${email}`, () => {
    const logs = execSync(mailCommand, { encoding: 'utf8', shell, maxBuffer: 64 * 1024 * 1024 })
    const block = logs.split(`E-mail pour ${email}`).at(-1)
    if (block === logs) return null
    const link = block.match(/https?:\/\/\S+verify-email\S+/)?.[0] ?? null
    return link === except ? null : link
  })

/**
 * Tranche R2 : les e-mails reçus à cette adresse, du plus ancien au plus récent, chacun coupé à sa
 * fin (« --- fin --- ») : la console écrit les e-mails les uns après les autres, à toutes les
 * adresses mêlées.
 */
const mailsTo = (email) => {
  const logs = execSync(mailCommand, { encoding: 'utf8', shell, maxBuffer: 64 * 1024 * 1024 })
  return logs
    .split(`E-mail pour ${email} ---`)
    .slice(1)
    .map((block) => block.split('--- fin ---')[0])
}
/**
 * Le lien qui répond à `pattern` dans un e-mail arrivé après les `count` premiers à cette adresse.
 * Deux liens de vérification fabriqués dans la même seconde peuvent être identiques : on compte les
 * e-mails au lieu de comparer les liens.
 */
const linkAfter = (email, count, pattern, what) =>
  waitFor(`${what} pour ${email}`, () =>
    mailsTo(email)
      .slice(count)
      .map((mail) => mail.match(pattern)?.[0])
      .find(Boolean),
  )
const resetLink = /https?:\/\/\S+reset-password\?token=\S+/

// --- Le navigateur ---------------------------------------------------------------------------

const problems = []
const browser = await chromium.launch()
const person = async (who) => {
  // ignoreHTTPSErrors : la pile d'essai utilise les certificats locaux de Caddy.
  const context = await browser.newContext({
    locale: 'fr-FR',
    viewport: { width: 1280, height: 900 },
    ignoreHTTPSErrors: true,
  })
  const page = await context.newPage()
  page.on('pageerror', (error) => problems.push(`${who}, ${page.url()} : ${error.message}`))
  return { context, page, request: context.request }
}
/** Le code HTTP d'une adresse, demandée avec la session de cette personne (ou sans session). */
const statusFor = async (someone, url) => (await someone.request.get(url)).status()
/** Le projet, lu par l'API avec la session de son auteur. */
const readProject = async (someone, id) => {
  const res = await someone.request.get(`${apiUrl}/v1/projects/${id}`)
  if (!res.ok()) fail(`lecture du projet : HTTP ${res.status()}`)
  return res.json()
}
/**
 * Ouvre une page et attend qu'elle soit prête. La page arrive pré-rendue, puis React « l'hydrate »
 * (y branche son code) : un champ rempli avant ce moment serait vidé.
 */
const open = async (page, url) => {
  try {
    await page.goto(url)
  } catch (error) {
    // Chromium coupe une navigation quand le réseau de la machine change : sur la pile Docker de la
    // CI, l'API redémarrée juste avant recrée son interface réseau (ERR_NETWORK_CHANGED, 16/11/2026).
    // Ce n'est pas une réponse du site : on reprend une fois, sans délai à l'aveugle.
    if (!String(error?.message).includes('net::ERR_NETWORK_CHANGED')) throw error
    console.log(`  navigation reprise (réseau changé) : ${url}`)
    await page.goto(url)
  }
  // Le calme réseau, au plus 5 secondes : une page « introuvable » peut réessayer en arrière-plan.
  await page.waitForLoadState('networkidle', { timeout: 5_000 }).catch(() => {})
  await page.waitForTimeout(800) // comme site-check.mjs : le temps de l'hydratation
}
/**
 * R6a : la catégorie (obligatoire pour publier) se choisit dans la seconde feuille « Catégorie et
 * outils », ouverte par la ligne « Catégorie », puis « OK ».
 */
const chooseCategory = async (page, category) => {
  await page.getByRole('button', { name: /^Catégorie(?! et outils)/ }).click()
  await page.getByRole('checkbox', { name: new RegExp(`^${category}`) }).click()
  await byRole(page, 'button', 'OK').click()
}
/**
 * R6a : « Publier » d'un projet visible des membres ramène au fil avec `?published=<id>` (la danse
 * de l'abeille, puis « Projet publié »), et l'adresse est nettoyée ensuite : on lit l'identifiant au
 * passage.
 */
const publishToFeed = async (page) => {
  await Promise.all([
    page.waitForURL((url) => url.searchParams.has('published')),
    byRole(page, 'button', 'Publier').last().click(), // le premier est celui de la barre du haut
  ])
  return new URL(page.url()).searchParams.get('published')
}
/** Touche un bouton qui ouvre le choix d'un fichier, et donne ce fichier. */
const pick = async (page, button, file) => {
  const [chooser] = await Promise.all([page.waitForEvent('filechooser'), button.click()])
  await chooser.setFiles(file)
}

/** Efface l'accord aux règles de cette adresse, quand c'est une commande qui le fait (la pile d'essai). */
const forgetAgreement = async (email) => {
  if (forgetRulesCommand) execSync(`${forgetRulesCommand} ${email}`, { shell, stdio: 'inherit' })
}

const password = `parcours-${randomBytes(8).toString('hex')}`
/**
 * S'inscrire, puis ouvrir le lien de vérification. Avec `resend` (tranche R2), la personne touche
 * d'abord « Renvoyer l'e-mail » sur « Vérifie ta boîte mail », et c'est le lien renvoyé qui active
 * son compte.
 */
const signUp = async (
  someone,
  name,
  { resend = false, refusedFirst = false, onPage = false, forgetRules = false } = {},
) => {
  const email = `${name.toLowerCase()}-${randomBytes(4).toString('hex')}@example.com`
  const { page } = someone
  // `onPage` : la personne est déjà sur « Créer un compte » (elle y est venue de l'accueil).
  if (!onPage) await open(page, `${appUrl}/sign-up`)
  await page.getByLabel('Nom affiché', { exact: true }).fill(name)
  await page.getByLabel('Adresse e‑mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await page.getByLabel('Code d’invitation').fill(inviteCode)
  // R11 : les deux accords, deux cases séparées sous le mot de passe (chacun a sa preuve). Sans
  // elles, l'API refuse l'inscription ; avec elles, elle écrit l'accord du membre
  // (table rules_acceptance, version en vigueur), si bien que chaque membre du parcours a le sien.
  // Noms lus par expression régulière : l'apostrophe typographique (’) et une précision ajoutée
  // au nom lu ne font pas échouer le parcours loin de sa cause.
  const rulesBox = byRole(page, 'checkbox', /^J.accepte les règles de /)
  const ageBox = byRole(page, 'checkbox', /^J.ai 15 ans ou plus/)
  // R2 : sur ordinateur, « Créer un compte » est l'onglet ; le bouton dit « Créer mon compte ».
  const submit = byRole(page, 'button', 'Créer mon compte')
  if (refusedFirst) {
    // R11 : sans case cochée, le formulaire refuse et dit ce qui manque (rien ne part) ; avec la
    // seule case des règles, il dit qu'il manque l'âge. Les espaces avant « : » sont insécables,
    // d'où `\s`.
    await submit.click()
    await page
      .getByText(/^Il manque deux choses\s*: ton accord aux règles et ton âge\.$/)
      .filter({ visible: true })
      .first()
      .waitFor()
    expectEqual('page après le refus sans case', new URL(page.url()).pathname, '/sign-up')
    await rulesBox.click()
    await submit.click()
    await page
      .getByText(/^Il manque une chose\s*: ton âge\.$/)
      .filter({ visible: true })
      .first()
      .waitFor()
    expectEqual('page après le refus sans l’âge', new URL(page.url()).pathname, '/sign-up')
    // Le formulaire n'est pas la seule barrière : l'API, appelée sans les deux accords, refuse
    // aussi (le contrôle de l'écran n'est qu'un confort), et aucun e-mail ne part. Une seule
    // demande : l'inscription est limitée à 10 par heure et par adresse IP en production.
    const refused = await someone.request.post(`${apiUrl}/api/auth/sign-up/email`, {
      headers: { Origin: appUrl },
      data: { name, email, password, inviteCode, language: 'fr' },
    })
    expectEqual('inscription sans accord, par l’API', refused.status(), 400)
    expectEqual('code du refus', (await refused.json()).code, 'RULES_NOT_ACCEPTED')
    expectEqual('e-mails envoyés après le refus', mailsTo(email).length, 0)
    await ageBox.click() // reste l'âge : la case des règles est déjà cochée
  } else {
    await rulesBox.click()
    await ageBox.click()
  }
  await submit.click()
  await page.waitForURL(/\/check-email/)
  // `forgetRules` : l'accord que l'inscription vient d'écrire est effacé (voir `forgetAgreement`).
  if (forgetRules) await forgetAgreement(email)
  // Le lien connecte au compte, puis mène à la page « Adresse vérifiée ».
  let link = await verificationLink(email)
  if (resend) {
    // Le premier e-mail est arrivé : on compte les e-mails reçus, puis on demande le suivant.
    const received = mailsTo(email).length
    await byRole(page, 'button', /^Renvoyer l.e‑mail$/).click()
    // La phrase reste vraie dans les cas que l'API cache (relecture juridique de R2, B1).
    await page
      .getByText('Si cette adresse attend sa vérification, un nouvel e‑mail vient de partir.', {
        exact: true,
      })
      .waitFor()
    link = await linkAfter(email, received, /https?:\/\/\S+verify-email\S+/, 'lien renvoyé')
    console.log(`  ok : ${name} a reçu un second lien de vérification`)
  }
  await open(page, link)
  if (forgetRules) {
    // Sans accord, l'écran « Accepter » passe au-dessus de la page « Adresse vérifiée » : on lit
    // la vérification dans l'API plutôt qu'à l'écran.
    await waitFor(
      `adresse de ${name} vérifiée`,
      async () => (await (await someone.request.get(`${apiUrl}/v1/me`)).json()).emailVerified,
    )
  } else await page.getByText('Adresse vérifiée').waitFor()
  console.log(`  ok : ${name} inscrite et vérifiée${resend ? ' par le lien renvoyé' : ''}`)
  return { email, link }
}

/** Se connecter depuis la page « Se connecter », comme une personne. */
const signIn = async (someone, email, secret) => {
  const { page } = someone
  await open(page, `${appUrl}/sign-in`)
  await page.getByLabel('Adresse e‑mail').fill(email)
  await page.getByLabel('Mot de passe', { exact: true }).fill(secret)
  await byRole(page, 'button', 'Me connecter').click()
  await page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
}

/**
 * Les réglages, ouverts comme un membre (R3) : la photo « Moi » de la barre du haut mène à sa page,
 * dont la roue « Réglages » ouvre les réglages ; puis la rubrique (`name`) dans la colonne des
 * rubriques, et on attend son adresse (`path`).
 */
const openSettings = async (someone, name, path) => {
  const { page } = someone
  await open(page, `${appUrl}/feed`)
  await byRole(page, 'link', 'Moi').first().click()
  await page.waitForURL((url) => url.pathname === '/me')
  // La roue est un bouton ou un lien selon la plateforme : on accepte les deux.
  await byRole(page, 'button', 'Réglages')
    .or(byRole(page, 'link', 'Réglages'))
    .first()
    .click()
  await page.waitForURL((url) => url.pathname === '/settings')
  if (!name) return
  await byRole(byRole(page, 'navigation', 'Réglages'), 'link', name).click()
  await page.waitForURL((url) => url.pathname === path)
}

const lea = await person('Léa')
const sam = await person('Sam')
const visitor = await person('Visiteur')
// Tranche 7a : Malik signale un commentaire, l'administrateur de la modération le traite.
const malik = await person('Malik')
const admin = await person('Admin')
// Tranche 7c : Karim, que l'administrateur suspend 7 jours, puis dont il lève la suspension.
const karim = await person('Karim')
// Tranche R11 (« La conformité ») : Max lit les règles avant de s'inscrire ; Inès, dont l'accord
// manque, doit l'écrire avant de retrouver son Fil.
const max = await person('Max')
const ines = await person('Ines')

try {
  // --- Tranche R11 : les règles, avant et après l'inscription. ---
  step('Max lit les Règles depuis l’accueil, puis revient et touche « Créer un compte »')
  await open(max.page, `${appUrl}/`)
  // Le pied de l'accueil : une navigation nommée, dont « Règles » est un lien (sans compte).
  const footer = byRole(max.page, 'navigation', 'Les pages de Waiggle')
  await byRole(footer, 'link', 'Règles').click()
  // R12 : derrière Caddy (la pile de production), le visiteur arrive sur l'accueil de sa langue,
  // `/fr/`, et ses liens gardent la langue (`/fr/rules`) ; sans Caddy, les adresses n'en ont pas.
  await max.page.waitForURL((url) => ['/rules', '/fr/rules'].includes(url.pathname))
  await byRole(max.page, 'heading', 'Les règles de Waiggle', { level: 1 }).waitFor()
  // La date de version, et l'« En bref » : de quoi lire ce qu'il va accepter.
  await max.page
    .getByText(/^Version du /)
    .first()
    .waitFor()
  await byRole(max.page, 'heading', 'En bref').first().waitFor()
  console.log('  ok : Max lit les règles sans compte, avec leur version et leur « En bref »')
  await max.page.goBack()
  await max.page.waitForURL((url) => ['/', '/fr/'].includes(url.pathname))
  await byRole(max.page, 'button', 'Créer un compte').click()
  await max.page.waitForURL((url) => url.pathname === '/sign-up')
  console.log('  ok : Max revient à l’accueil, puis à « Créer un compte »')

  step('Max crée son compte : refusé sans les deux cases, accepté avec')
  await signUp(max, 'Max', { refusedFirst: true, onPage: true })
  const maxRules = await (await max.request.get(`${apiUrl}/v1/me`)).json()
  expectEqual('accord de Max, écrit à l’inscription', maxRules.rulesAccepted, true)

  step(
    'Inès, dont l’accord aux règles manque, voit l’écran « Accepter » ; elle coche et retrouve son Fil',
  )
  if (!canForgetRules) {
    console.log(
      '  (étape passée : ni JOURNEY_FORGET_RULES_CMD ni le déclencheur du parcours local ne retirent son accord)',
    )
  } else {
    // Inscrite avec les deux cases, mais sans la ligne d'accord (base ou commande, voir plus haut).
    await signUp(ines, 'Ines', { forgetRules: true })
    const inesBefore = await (await ines.request.get(`${apiUrl}/v1/me`)).json()
    expectEqual('accord d’Inès avant l’écran', inesBefore.rulesAccepted, false)
    // L'écran « Accepter » passe au-dessus de la page ouverte : le titre des règles, en niveau 1.
    await open(ines.page, `${appUrl}/feed`)
    await byRole(ines.page, 'heading', 'Les règles de Waiggle', { level: 1 }).waitFor()
    // Ses écritures sont refusées par l'API tant qu'elle n'a pas accepté (403, avant tout le reste).
    const blocked = await ines.request.post(`${apiUrl}/v1/projects`, {
      headers: { Origin: appUrl },
      data: {},
    })
    expectEqual('écriture d’Inès sans accord', blocked.status(), 403)
    // « Continuer » sans case dit ce qui manque ; rien ne part.
    await byRole(ines.page, 'button', 'Continuer').click()
    await ines.page
      .getByText(/^Il manque deux choses\s*: ton accord aux règles et ton âge\.$/)
      .filter({ visible: true })
      .first()
      .waitFor()
    expectEqual(
      'accord d’Inès après « Continuer » sans case',
      (await (await ines.request.get(`${apiUrl}/v1/me`)).json()).rulesAccepted,
      false,
    )
    await byRole(ines.page, 'checkbox', /^J.accepte les règles de /).click()
    await byRole(ines.page, 'checkbox', /^J.ai 15 ans ou plus/).click()
    await byRole(ines.page, 'button', 'Continuer').click()
    // L'écran s'efface de lui-même ; l'API garde l'accord, et le Fil l'accueille.
    await byRole(ines.page, 'heading', 'Les règles de Waiggle', { level: 1 }).waitFor({
      state: 'hidden',
    })
    await waitFor(
      'accord d’Inès enregistré',
      async () => (await (await ines.request.get(`${apiUrl}/v1/me`)).json()).rulesAccepted === true,
    )
    await open(ines.page, `${appUrl}/feed`)
    await ines.page
      .getByText(/^Bonjour Ines\s*!$/)
      .first()
      .waitFor()
    console.log('  ok : Inès a accepté les règles et retrouve son Fil')
  }

  step('Deux personnes s’inscrivent avec le code d’invitation, et vérifient leur adresse')
  const leaSignUp = await signUp(lea, 'Lea')
  // Tranche R2 : Sam ne trouve pas le premier e-mail ; il en demande un autre, qui active son compte.
  await signUp(sam, 'Sam', { resend: true })

  step('Léa choisit une photo de profil, depuis la rubrique « Mon profil » des réglages')
  await openSettings(lea, 'Mon profil', '/settings/profile')
  const avatarImage = image('avatar', 600, 600, [240, 180, 0])
  /**
   * Toucher « Changer la photo » et attendre le choix du fichier, 10 s au plus. Rend ce qui a
   * manqué (le clic refusé et pourquoi, ou aucun choix de fichier), ou null si la photo est partie.
   */
  const changeAvatar = async () => {
    const chooser = lea.page.waitForEvent('filechooser', { timeout: 10_000 }).catch(() => null)
    const refused = await byRole(lea.page, 'button', 'Changer la photo')
      .click({ timeout: 10_000 })
      .then(
        () => null,
        (error) => error.message.split('\n').slice(0, 4).join(' '),
      )
    const picked = await chooser
    if (!picked) return refused ?? 'clic reçu, mais aucun choix de fichier ne s’ouvre'
    await picked.setFiles(avatarImage)
    await lea.page.getByText('Photo mise à jour.').waitFor()
    return null
  }
  const avatarMissed = await changeAvatar()
  if (avatarMissed) {
    // Un défaut de l'appli, pas du parcours : on le note (le parcours finira en échec), on essaie
    // encore après un rechargement de la page, puis, au besoin, on envoie la photo par l'API pour
    // que les étapes suivantes gardent leur sens.
    problems.push(`« Changer la photo », arrivé par les réglages : ${avatarMissed}`)
    console.error(`  ÉCHEC : « Changer la photo », arrivé par les réglages : ${avatarMissed}`)
    await open(lea.page, `${appUrl}/settings/profile`)
    const missedAgain = await changeAvatar()
    console.error(`  après rechargement : ${missedAgain ?? 'la photo part'}`)
    if (missedAgain) {
      problems.push(`« Changer la photo », page rechargée : ${missedAgain}`)
      const sent = await lea.request.post(`${apiUrl}/v1/me/avatar`, {
        headers: { Origin: appUrl },
        multipart: { avatar: avatarImage },
      })
      console.error(`  photo envoyée par l’API : HTTP ${sent.status()}`)
      await open(lea.page, `${appUrl}/settings/profile`)
    }
  }
  const me = await (await lea.request.get(`${apiUrl}/v1/me`)).json()
  const avatarUrl = me.avatarUrl ?? fail('pas d’adresse d’avatar')
  await expectMedia('après l’avatar', { avatars: 1, visuals: 0 })

  // Tranche 6a : un pseudo lui a été donné à la vérification ; elle en choisit un autre, tapé
  // avec le « @ » comme on l'écrit souvent : l'appli le retire avant d'envoyer.
  step('Léa change de pseudo')
  const handle = `lea_${randomBytes(3).toString('hex')}`
  await lea.page.getByLabel('Pseudo', { exact: true }).fill(`@${handle}`)
  await byRole(lea.page, 'button', 'Enregistrer').last().click()
  await lea.page.getByText('Profil enregistré.').waitFor()
  const renamed = await (await lea.request.get(`${apiUrl}/v1/me`)).json()
  expectEqual('pseudo de Léa', renamed.handle, handle)

  // Tranche 6c : un réglage d'e-mail s'enregistre dès qu'on le touche, sans « Enregistrer ».
  // R2 : les réglages d'e-mail sont la rubrique « Notifications ». R8 : « Le récap » est un
  // interrupteur parmi les lignes de choix, et plus aucune phrase ne confirme l'enregistrement : la
  // page rechargée et l'API disent si le réglage est parti.
  step('Léa coupe le récap ; la page rechargée le montre coupé')
  await openSettings(lea, 'Notifications', '/settings/notifications')
  await byRole(lea.page, 'switch', 'Le récap', { checked: true }).click()
  await byRole(lea.page, 'switch', 'Le récap', { checked: false }).waitFor()
  await waitFor(
    'récap coupé enregistré',
    async () =>
      (await (await lea.request.get(`${apiUrl}/v1/me/email-preferences`)).json()).weeklyRecap ===
      false,
  )
  await open(lea.page, `${appUrl}/settings/notifications`)
  await byRole(lea.page, 'switch', 'Le récap', { checked: false }).waitFor()
  const emails = await (await lea.request.get(`${apiUrl}/v1/me/email-preferences`)).json()
  expectEqual('récap de Léa', emails.weeklyRecap, false)

  // Tranche « adresse » : deux liens, l'un à l'ancienne adresse (son accord), l'autre à la nouvelle
  // (sa vérification). Léa les ouvre dans son navigateur, où elle est connectée : elle le reste. R2
  // (décision D1) : le second lien n'aboutit d'ailleurs que dans sa session.
  step(
    'Léa change d’adresse e‑mail (rubrique « Compte ») : un lien à l’ancienne, puis à la nouvelle',
  )
  const newEmail = `lea-nouvelle-${randomBytes(4).toString('hex')}@example.com`
  await openSettings(lea, 'Compte', '/settings/account')
  // Une ligne-lien, dont le nom lu dit l'action puis l'adresse actuelle.
  await byRole(lea.page, 'link', /^Changer d.adresse e‑mail/).click()
  await lea.page.waitForURL((url) => url.pathname === '/settings/account/email')
  await lea.page.getByLabel('Nouvelle adresse e‑mail').fill(newEmail)
  await lea.page.getByLabel('Confirme avec ton mot de passe').fill(password)
  await byRole(lea.page, 'button', 'Envoyer le lien').click()
  await lea.page.getByText('Regarde ta boîte mail actuelle').waitFor()
  // Le premier lien part vers l'adresse ACTUELLE, qui a déjà reçu celui de l'inscription.
  await open(lea.page, await verificationLink(leaSignUp.email, leaSignUp.link))
  await lea.page.waitForURL((url) => url.pathname === '/email-change/confirmed')
  await byRole(lea.page, 'heading', 'Plus qu’une étape').waitFor()
  // Rien n'a encore changé : il faut aussi le second lien.
  const halfway = await (await lea.request.get(`${apiUrl}/v1/me`)).json()
  expectEqual('adresse de Léa après le premier lien', halfway.email, leaSignUp.email)
  await open(lea.page, await verificationLink(newEmail))
  await lea.page.waitForURL((url) => url.pathname === '/email-change/done')
  await byRole(lea.page, 'heading', 'Adresse changée').waitFor()
  // La page lit la nouvelle adresse dans la session, jamais dans l'adresse de la page (scénario).
  await lea.page.getByText(newEmail, { exact: false }).first().waitFor()
  const doneUrl = lea.page.url()
  expectEqual(
    'adresse e‑mail absente de l’URL',
    doneUrl.includes(newEmail) || doneUrl.includes(encodeURIComponent(newEmail)),
    false,
  )
  const changed = await (await lea.request.get(`${apiUrl}/v1/me`)).json()
  expectEqual('nouvelle adresse de Léa', changed.email, newEmail)
  expectEqual('nouvelle adresse vérifiée', changed.emailVerified, true)

  // Tranche R2 : Léa est aussi connectée sur un autre appareil (un second navigateur). Le mot de
  // passe choisi par le lien « oublié », puis celui changé dans les réglages, l'en déconnectent.
  // Peu de connexions en tout : sur la pile d'essai, la connexion n'en permet que 5 par quart
  // d'heure depuis une même adresse IP (AUTH_RATE_RULES de l'API) ; le parcours en fait 4.
  step('Léa se connecte aussi sur son téléphone, avec sa nouvelle adresse')
  const leaPhone = await person('Léa (téléphone)')
  const meUrl = `${apiUrl}/v1/me`
  await signIn(leaPhone, newEmail, password)
  expectEqual('session du téléphone de Léa', await statusFor(leaPhone, meUrl), 200)

  step('Léa se déconnecte (rubrique « Compte ») : l’ancienne adresse ne la connecte plus')
  await openSettings(lea, 'Compte', '/settings/account')
  await byRole(lea.page, 'button', 'Me déconnecter').click()
  await lea.page.waitForURL((url) => url.pathname === '/')
  await open(lea.page, `${appUrl}/sign-in`)
  await lea.page.getByLabel('Adresse e‑mail').fill(leaSignUp.email)
  await lea.page.getByLabel('Mot de passe', { exact: true }).fill(password)
  await byRole(lea.page, 'button', 'Me connecter').click()
  await lea.page.getByText('Adresse e‑mail ou mot de passe incorrect.').waitFor()
  console.log('  ok : l’ancienne adresse est refusée')

  // Tranche R2 : « Mot de passe oublié ? », l'adresse, puis le lien reçu (lu dans le journal de
  // l'API, comme les liens de vérification) ; le nouveau mot de passe déconnecte tous ses appareils.
  step('Léa a oublié son mot de passe : elle en choisit un nouveau par le lien reçu')
  await byRole(lea.page, 'link', /^Mot de passe oublié/).click()
  await lea.page.waitForURL((url) => url.pathname === '/forgot-password')
  // Par le rôle : sous Expo Router web, « Se connecter » reste dans la page, cachée, avec son
  // propre champ « Adresse e-mail » (getByLabel trouverait les deux ; getByRole ignore le caché).
  await byRole(lea.page, 'textbox', 'Adresse e‑mail').fill(newEmail)
  // On compte les e-mails déjà reçus à cette adresse : le lien attendu est dans le suivant.
  const mailsBeforeReset = mailsTo(newEmail).length
  await byRole(lea.page, 'button', 'Envoyer le lien').click()
  await lea.page
    .getByText('Si un compte existe pour cette adresse, un e‑mail vient de partir.')
    .waitFor()
  await open(
    lea.page,
    await linkAfter(newEmail, mailsBeforeReset, resetLink, 'lien du mot de passe oublié'),
  )
  // La page range le jeton et le retire de l'adresse affichée.
  await lea.page.waitForURL((url) => url.pathname === '/reset-password')
  const passwordAfterReset = `oubli-${randomBytes(8).toString('hex')}`
  await lea.page.getByLabel('Nouveau mot de passe', { exact: true }).fill(passwordAfterReset)
  await byRole(lea.page, 'button', 'Enregistrer le mot de passe').click()
  await lea.page.waitForURL((url) => url.pathname === '/sign-in')
  await lea.page.getByText('Mot de passe changé. Connecte-toi avec le nouveau.').waitFor()
  console.log('  ok : « Se connecter » dit « Mot de passe changé »')
  await waitFor(
    'téléphone de Léa déconnecté par le nouveau mot de passe',
    async () => (await statusFor(leaPhone, meUrl)) === 401,
  )
  console.log('  ok : la session du téléphone, ouverte avant, est coupée (401)')
  await lea.page.getByLabel('Adresse e‑mail').fill(newEmail)
  await lea.page.getByLabel('Mot de passe', { exact: true }).fill(passwordAfterReset)
  await byRole(lea.page, 'button', 'Me connecter').click()
  await lea.page.waitForURL((url) => !url.pathname.startsWith('/sign-in'))
  const again = await (await lea.request.get(meUrl)).json()
  expectEqual('Léa reconnectée, nouvelle adresse et nouveau mot de passe', again.email, newEmail)

  // Tranche R2 : changer son mot de passe depuis les réglages coupe les autres appareils, et garde
  // celui-ci (le serveur l'impose).
  step('Léa change son mot de passe (rubrique « Sécurité ») : son téléphone est déconnecté')
  await signIn(leaPhone, newEmail, passwordAfterReset)
  expectEqual('téléphone de Léa reconnecté', await statusFor(leaPhone, meUrl), 200)
  await openSettings(lea, 'Sécurité', '/settings/security')
  await byRole(lea.page, 'link', 'Changer mon mot de passe').click()
  await lea.page.waitForURL((url) => url.pathname === '/settings/security/password')
  const passwordAfterChange = `change-${randomBytes(8).toString('hex')}`
  await lea.page.getByLabel('Mot de passe actuel', { exact: true }).fill(passwordAfterReset)
  await lea.page.getByLabel('Nouveau mot de passe', { exact: true }).fill(passwordAfterChange)
  await byRole(lea.page, 'button', 'Changer le mot de passe').click()
  // Le toast se lit sur la rubrique où l'on revient.
  await lea.page.waitForURL((url) => url.pathname === '/settings/security')
  // La couche des toasts peut aussi porter le texte, cachée, pour les lecteurs d'écran : le visible.
  await lea.page
    .getByText('Mot de passe changé', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  await waitFor(
    'téléphone de Léa déconnecté par le changement',
    async () => (await statusFor(leaPhone, meUrl)) === 401,
  )
  console.log('  ok : la session du téléphone est coupée (401)')
  expectEqual('session de cet appareil, gardée', await statusFor(lea, meUrl), 200)
  await leaPhone.context.close()

  step(
    'Sam ne suit personne : son fil l’attend ; il lit le pseudo de Léa et la suit depuis sa page',
  )
  await open(sam.page, `${appUrl}/feed`)
  // R4 (F-Fil9) : le premier lancement accueille au lieu de constater un vide. R11 (« Moins de
  // mots ») : le salut « Bonjour Sam ! » est le titre de cette section (l'espace avant « ! » est
  // insécable, d'où `\s`).
  await sam.page
    .getByText(/^Bonjour Sam\s*!$/)
    .first()
    .waitFor()
  await open(sam.page, `${appUrl}/members/${me.id}`)
  await sam.page.getByText(`@${handle}`, { exact: true }).waitFor()
  await byRole(sam.page, 'switch', 'Suivre Lea').click()
  // Une fois suivie, le nom lu reprend le texte affiché : « Tu suis Lea » (R3), activé.
  await byRole(sam.page, 'switch', /^Tu suis Lea/, { checked: true }).waitFor()
  // L'interrupteur passe à « Suivi » avant la réponse de l'API (affichage optimiste) : on attend
  // que l'API ait enregistré l'abonnement, comme pour les réactions plus bas (course vue en CI, 6c).
  const readLeaForSam = async () => (await sam.request.get(`${apiUrl}/v1/members/${me.id}`)).json()
  await waitFor('abonnement enregistré', async () => (await readLeaForSam()).isFollowed === true)
  const leaForSam = await readLeaForSam()
  expectEqual('Léa suivie par Sam', leaForSam.isFollowed, true)
  expectEqual('abonnés de Léa', leaForSam.followerCount, 1)

  step('Léa publie un projet avec trois photos et une couverture verticale')
  await open(lea.page, `${appUrl}/projects/new`)
  await lea.page.getByLabel('Titre').fill('Mon agent de recettes')
  await lea.page.getByLabel('En une phrase').fill('Il propose un dîner avec ce qui reste.')
  // Un lien de démo : la carte du fil de Sam portera « Tester » (R4).
  await lea.page.getByLabel('Lien de la démo, facultatif').fill('https://example.com/recettes')
  await chooseCategory(lea.page, 'Cuisine')
  // Chaque photo est d'abord réduite sur l'appareil : comme une personne, on attend de voir sa
  // vignette (et son bouton « Retirer ») avant de passer à la suivante, puis de publier.
  const add = byRole(lea.page, 'button', 'Ajouter des photos')
  const colors = { rouge: [200, 40, 40], vert: [40, 160, 60], bleu: [40, 80, 200] }
  for (const [n, [name, color]] of Object.entries(colors).entries()) {
    await pick(lea.page, add, image(name, 1200, 800, color))
    await byRole(lea.page, 'button', `Retirer la photo ${n + 1}`).waitFor()
  }
  await pick(
    lea.page,
    byRole(lea.page, 'button', 'Choisir une couverture verticale'),
    image('portrait', 600, 1000, [120, 60, 160]),
  )
  await byRole(lea.page, 'button', 'Retirer la couverture verticale').waitFor()
  const projectId = await publishToFeed(lea.page)
  await lea.page.getByText('Projet publié').waitFor()
  let project = await readProject(lea, projectId)
  expectEqual('photos de la galerie', project.visuals.length, 3)
  expectEqual('couverture verticale', project.portraitCover !== null, true)
  await expectMedia('après la publication', { avatars: 1, visuals: 4 })
  const [red, green, blue] = project.visuals.map((visual) => visual.id)

  step('Léa met la troisième photo en couverture, puis retire la deuxième')
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  await byRole(lea.page, 'button', 'Modifier').click()
  await lea.page.waitForURL(/\/edit$/)
  await byRole(lea.page, 'button', 'Déplacer la photo 3').click()
  await byRole(lea.page, 'menuitem', 'Mettre en couverture').click()
  await waitFor('nouvelle couverture', async () => {
    project = await readProject(lea, projectId)
    return project.visuals[0].id === blue
  })
  // L'ordre est maintenant bleu, rouge, vert : la deuxième est la rouge. Le serveur a fini, mais
  // l'écran peut encore montrer l'ancien ordre, boutons désactivés, le temps que la réponse arrive.
  // Cliquer tout de suite viserait la vignette qui portait « photo 2 » avant (la verte, que React
  // déplace ensuite) : on attend que l'écran soit redessiné, ses boutons de nouveau actifs.
  const removeSecond = byRole(lea.page, 'button', 'Retirer la photo 2')
  await waitFor('galerie redessinée', async () => removeSecond.isEnabled())
  await removeSecond.click()
  await waitFor('photo retirée', async () => {
    project = await readProject(lea, projectId)
    return project.visuals.length === 2
  })
  expectEqual(
    'ordre de la galerie',
    project.visuals.map((visual) => visual.id).join(),
    [blue, green].join(),
  )
  expectEqual(
    'photo retirée',
    project.visuals.some((visual) => visual.id === red),
    false,
  )
  await expectMedia('après le retrait', { avatars: 1, visuals: 3 })
  const photoUrl = project.visuals[0].url

  step('Le projet de Léa arrive dans le fil de Sam ; il le teste, revient, et il est à jour')
  await open(sam.page, `${appUrl}/feed`)
  // Nom exact (défaut de byRole) : « Tester Mon agent de recettes, … » est aussi un lien de la carte (R4).
  await byRole(sam.page, 'link', 'Mon agent de recettes').waitFor()
  // La date relative de la carte (R4, F-Fil2) : « publié à l'instant », sans heure ni jour.
  await sam.page.getByText('à l’instant').first().waitFor()
  // « Tester » sort de l'appli : son nom lu le dit, et il passe par la page d'avertissement.
  await byRole(sam.page, 'link', 'Tester Mon agent de recettes, ouvre un site externe').click()
  await sam.page.waitForURL((url) => url.pathname === '/out')
  await byRole(sam.page, 'button', 'Ouvrir le site').waitFor()
  await byRole(sam.page, 'button', 'Rester sur Waiggle').click()
  await sam.page.waitForURL((url) => url.pathname === '/feed')
  await sam.page.getByText('Tu es à jour').waitFor()
  console.log('  ok : le projet est dans le fil de Sam, « Tester » mène à l’avertissement')

  step('Sam voit le projet et ses photos ; une personne sans compte ne voit rien')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await sam.page.getByText('Mon agent de recettes').first().waitFor()
  // L'auteur mène à sa page de membre, où le projet figure.
  await byRole(sam.page, 'link', 'Voir la page de Lea').click()
  await sam.page.waitForURL(/\/members\//)
  await byRole(sam.page, 'link', 'Mon agent de recettes').waitFor()
  console.log('  ok : Sam trouve le projet sur la page de Léa')
  expectEqual('photo, pour Sam', await statusFor(sam, photoUrl), 200)
  expectEqual('photo, sans compte', await statusFor(visitor, photoUrl), 404)
  expectEqual('avatar de Léa, pour Sam', await statusFor(sam, avatarUrl), 200)
  expectEqual('avatar de Léa, sans compte', await statusFor(visitor, avatarUrl), 404)

  // R7a : les testeurs et les mises à jour. Sam suit le projet et devient testeur ; Léa publie une
  // mise à jour (deux lignes, deux photos en avant / après) ; Sam voit la cloche, compare au clavier,
  // puis quitte les testeurs.
  step('Sam suit le projet, qui devient « Testable », et devient testeur')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await byRole(sam.page, 'switch', 'Suivre ce projet').click()
  await byRole(sam.page, 'switch', 'Projet suivi', { checked: true }).waitFor()
  // Le statut se change par l'API (le formulaire de modification est couvert plus haut) : « Rejoindre
  // les testeurs » n'existe que pour un projet « Testable » qui a une démo.
  const testable = await lea.request.patch(`${apiUrl}/v1/projects/${projectId}`, {
    headers: { Origin: appUrl },
    data: { status: 'testable' },
  })
  expectEqual('statut changé', testable.status(), 200)
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await byRole(sam.page, 'button', 'Rejoindre les testeurs').click()
  await sam.page.getByRole('heading', { name: 'Rejoindre les testeurs', exact: true }).waitFor()
  await sam.page.waitForTimeout(800) // la feuille ignore les tapes de ses 600 premières ms
  await byRole(sam.page.getByRole('dialog'), 'button', 'Rejoindre les testeurs').click()
  // R7b : une fois inscrit, le bouton mène au coin des testeurs ; il se lit « lien » (correction 7).
  await byRole(sam.page, 'link', 'Le coin des testeurs').waitFor()
  await waitFor(
    'inscription aux testeurs enregistrée',
    async () => (await readProject(sam, projectId)).isTester === true,
  )
  console.log('  ok : Sam est testeur du projet de Léa')

  // R7b : le coin des testeurs. Sam envoie un retour ; Léa lance un appel et répond ; sa mise à jour
  // (plus bas) règle le retour.
  const samId = (await (await sam.request.get(`${apiUrl}/v1/me`)).json()).id
  const cornerApi = `${apiUrl}/v1/projects/${projectId}`
  step('Sam ouvre « Le coin des testeurs » et envoie un retour')
  await byRole(sam.page, 'link', 'Le coin des testeurs').click()
  await sam.page.waitForURL(`**/projects/${projectId}/testers`)
  await byRole(sam.page, 'tab', 'Retours').click()
  await byRole(sam.page, 'button', 'Envoyer un retour').click()
  await sam.page.getByRole('heading', { name: 'Ton retour', exact: true }).waitFor()
  await sam.page.waitForTimeout(800) // la feuille ignore les tapes de ses 600 premières ms
  await byRole(sam.page, 'radio', 'En partie').click()
  await byRole(sam.page, 'radio', 'Téléphone').click()
  await sam.page.getByLabel('Raconte, facultatif').fill('le score repart à zéro au niveau 3')
  await byRole(sam.page, 'button', 'Envoyer', { exact: true }).last().click()
  // La feuille se ferme sur le coin, où le retour paraît dans le fil de Sam.
  await sam.page.getByText('le score repart à zéro au niveau 3', { exact: true }).waitFor()
  await waitFor('retour enregistré', async () => {
    const res = await sam.request.get(`${cornerApi}/threads/${samId}/messages`)
    const { items } = await res.json()
    return (
      items.length === 1 &&
      items[0].kind === 'feedback' &&
      items[0].outcome === 'partly' &&
      items[0].device === 'phone' &&
      items[0].text === 'le score repart à zéro au niveau 3'
    )
  })
  console.log('  ok : le retour de Sam est dans son fil (« En partie », Téléphone)')

  step('Léa lance un appel, puis répond au retour de Sam')
  await open(lea.page, `${appUrl}/projects/${projectId}/testers`)
  await byRole(lea.page, 'button', 'Lancer un appel').click()
  await lea.page.getByRole('heading', { name: 'Nouvel appel', exact: true }).waitFor()
  await lea.page.waitForTimeout(800) // la feuille ignore les tapes de ses 600 premières ms
  await lea.page.getByLabel('Ton appel').fill('Essayez le niveau 3 ce week-end')
  await byRole(lea.page, 'button', 'Envoyer', { exact: true }).last().click()
  await lea.page.getByText('Essayez le niveau 3 ce week-end', { exact: true }).waitFor()
  await waitFor('appel enregistré', async () => {
    const { items } = await (await lea.request.get(`${cornerApi}/calls`)).json()
    return items.length === 1 && items[0].text === 'Essayez le niveau 3 ce week-end'
  })
  console.log('  ok : l’appel de Léa est publié')
  await byRole(lea.page, 'tab', 'Retours').click()
  await lea.page.getByRole('link', { name: /^Sam/ }).first().click()
  await lea.page.waitForURL(`**/projects/${projectId}/testers/threads/${samId}`)
  await lea.page.getByLabel(/^Répondre à /).fill('Merci Sam, je regarde ça')
  await byRole(lea.page, 'button', 'Envoyer la réponse').click()
  await waitFor('réponse enregistrée', async () => {
    const { items } = await (await lea.request.get(`${cornerApi}/threads/${samId}/messages`)).json()
    return items.length === 2 && items.some((one) => one.text === 'Merci Sam, je regarde ça')
  })
  console.log('  ok : Léa a répondu au retour de Sam')

  step('Léa publie une mise à jour : deux lignes, deux photos en avant / après')
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  await byRole(lea.page, 'button', 'Publier une mise à jour').first().click()
  await lea.page.waitForURL(/\/update$/)
  await lea.page.getByLabel('Titre, facultatif').fill('Le dessert')
  await lea.page.getByLabel('Numéro de version, facultatif').fill('v1.3')
  await lea.page.getByLabel(/^Changement 1 sur /).fill('Il propose aussi un dessert')
  await byRole(lea.page, 'button', 'Ajouter une ligne').click()
  await lea.page.getByLabel(/^Changement 2 sur /).fill('Les quantités se calculent par personne')
  // La famille de la deuxième ligne : « Réparé » (une des trois que propose le bouton rond).
  await lea.page
    .getByRole('button', { name: /^Famille : /, exact: false })
    .nth(1)
    .click()
  await byRole(lea.page, 'menuitemradio', 'Réparé').click()
  // Deux photos, une à une (comme pour le projet : on attend la vignette avant la suivante).
  const addUpdatePhoto = lea.page.getByRole('button', { name: /^Ajouter des photos|choisis-les/ })
  for (const [n, color] of [
    [1, [200, 120, 60]],
    [2, [60, 140, 200]],
  ]) {
    await pick(lea.page, addUpdatePhoto.first(), image(`maj-${n}`, 1200, 800, color))
    await byRole(lea.page, 'button', `Retirer la photo ${n}`).waitFor()
  }
  // La vignette paraît dès le choix, avant la fin de l'envoi : « Publier » trop tôt répond
  // « Attends la fin de l'envoi des photos. ». On attend que plus aucune ne s'envoie.
  await waitFor('photos de la mise à jour envoyées', async () => {
    const sending = lea.page.getByRole('progressbar', { name: /^Envoi de la photo/ })
    return (await sending.count()) === 0
  })
  await byRole(lea.page, 'switch', 'Avant / après').click()
  // R7b : la partie « Retours réglés » propose le retour de Sam ; Léa le coche.
  await lea.page.getByText('Retours réglés', { exact: true }).waitFor()
  await lea.page.getByRole('checkbox', { name: /· En partie/ }).click()
  await byRole(lea.page, 'button', 'Publier', { exact: true }).last().click()
  await lea.page.getByText('Mise à jour publiée.').waitFor()
  await waitFor('mise à jour enregistrée', async () => {
    const res = await lea.request.get(`${apiUrl}/v1/projects/${projectId}/updates`)
    const { items } = await res.json()
    return items.length === 1 && items[0].beforeAfter === true && items[0].photos.length === 2
  })
  await waitFor('retour de Sam réglé par la mise à jour', async () => {
    const res = await lea.request.get(`${cornerApi}/threads/${samId}/messages`)
    const { items } = await res.json()
    return items.some((one) => one.kind === 'feedback' && one.settled?.update?.version === 'v1.3')
  })
  console.log('  ok : la mise à jour de Léa est publiée, avec son avant / après')

  step('Sam voit la cloche s’allumer, ouvre la frise et compare au clavier')
  await open(sam.page, `${appUrl}/feed`)
  await byRole(sam.page, 'button', /^Notifications, \d+ nouvelles?$/)
    .first()
    .click()
  // R8 : la ligne d'Activité nomme le projet, pas l'auteur (« … a une mise à jour v1.3 »).
  await byRole(sam.page, 'link', /Mon agent de recettes a une mise à jour v1\.3/).click()
  await sam.page.waitForURL(`**/projects/${projectId}/updates`)
  // Le curseur « Avant / après » : 50 au départ ; la flèche droite ajoute 10, Fin va au bout.
  const compare = byRole(sam.page, 'slider', 'Comparer avant et après')
  await compare.waitFor()
  expectEqual('curseur au départ', await compare.getAttribute('aria-valuenow'), '50')
  await compare.focus()
  await sam.page.keyboard.press('ArrowRight')
  await waitFor(
    'curseur déplacé',
    async () => (await compare.getAttribute('aria-valuenow')) === '60',
  )
  await sam.page.keyboard.press('End')
  await waitFor(
    'curseur au bout',
    async () => (await compare.getAttribute('aria-valuenow')) === '100',
  )
  console.log('  ok : Sam a comparé l’avant et l’après au clavier')

  // R7b : le retour de Sam est réglé par la mise à jour de Léa ; Sam le lit sous son retour.
  step('Sam lit « Réglé dans la v1.3 » sous son retour, dans le coin des testeurs')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await byRole(sam.page, 'link', 'Le coin des testeurs').click()
  await sam.page.waitForURL(`**/projects/${projectId}/testers`)
  await byRole(sam.page, 'tab', 'Retours').click()
  await sam.page.getByText('Réglé dans la v1.3', { exact: true }).waitFor()
  console.log('  ok : Sam lit « Réglé dans la v1.3 » sous son retour')

  // R7b : « Quitter les testeurs » est dans le menu « … » de la page du projet (la feuille « membre »
  // n'existe plus), avec une confirmation ; après quoi la page revient, « Rejoindre » reprend le focus.
  step('Sam quitte les testeurs, par le menu « … » de la page du projet')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await byRole(sam.page, 'button', 'Plus d’actions').click()
  await byRole(sam.page, 'menuitem', 'Quitter les testeurs').click()
  await sam.page.getByRole('dialog').waitFor()
  await sam.page.waitForTimeout(800) // la fenêtre ignore les tapes de ses 600 premières ms
  await byRole(sam.page.getByRole('dialog'), 'button', 'Quitter', { exact: true }).click()
  await byRole(sam.page, 'button', 'Rejoindre les testeurs').waitFor()
  await waitFor(
    'départ des testeurs enregistré',
    async () => (await readProject(sam, projectId)).isTester === false,
  )
  console.log('  ok : Sam a quitté les testeurs')

  step('Sam réagit « Waggle ! » et commente ; Léa répond, puis masque le commentaire de Sam')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  step('Temps réel : Léa, page ouverte sans recharger, voit la réaction et le commentaire de Sam')
  // R21 (« Le temps réel ») : deux navigateurs. Léa garde la page de son projet ouverte, sur
  // ordinateur, sans la recharger ; ce que fait Sam y paraît en moins de 2 secondes, par le flux
  // (`GET /v1/live`) : la page écoute `project:<id>`, et un signal fait relire ce qui a changé.
  // Témoin : chez l'auteur, le bloc des réactions dit « Pas encore de réaction » tant que tout est à 0.
  console.log('  temps réel : Léa garde la page de son projet ouverte')
  // La promesse du scénario : moins de 2 s. Sur une machine de développement, le signal arrive en
  // 0,1 à 1 s. Les machines de la CI font tourner toute la pile de production à côté du navigateur ;
  // elles ont dépassé 2 s de peu (28/11/2026). En CI (`CI`, posée par GitHub Actions), le parcours
  // accorde donc 5 s, et dit tout dépassement des 2 s sans échouer.
  const liveLimit = process.env.CI ? 5_000 : 2_000
  const liveTook = (what, ms) =>
    console.log(
      ms > 2_000
        ? `  attention : ${what} sans recharger, mais en ${ms} ms (plus que les 2 s promises)`
        : `  ok : ${what} sans recharger (${ms} ms)`,
    )
  await asDesktop(lea.page)
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  const noReaction = lea.page.getByText('Pas encore de réaction', { exact: true })
  await noReaction.waitFor()
  // Le nom lu de chaque réaction dit son nombre, et « réagi » une fois posée.
  await byRole(sam.page, 'button', 'Waggle\u202f!, 0').click()
  await byRole(sam.page, 'button', 'Waggle\u202f!, 1, ta réaction').waitFor()
  // R19 : une réaction rapporte 2 pollen ; la pastille « +2 pollen » monte de la capsule, puis
  // s'efface (elle est seulement dessinée : le lecteur d'écran l'entend par une région polie).
  const reactedAt = Date.now()
  await sam.page.getByText('+2 pollen', { exact: true }).first().waitFor()
  console.log('  ok : la pastille « +2 pollen » monte de la réaction de Sam')
  // R21 : sur la page de Léa, jamais rechargée, la réaction compte en moins de 2 secondes (depuis
  // la réaction posée chez Sam ; `liveLimit` en CI).
  await noReaction
    .waitFor({ state: 'detached', timeout: Math.max(0, liveLimit - (Date.now() - reactedAt)) })
    .catch(() =>
      fail(`temps réel : la réaction de Sam n’a pas paru chez Léa en ${liveLimit / 1000} secondes`),
    )
  liveTook('la réaction de Sam paraît chez Léa', Date.now() - reactedAt)
  await waitFor(
    'réaction enregistrée',
    async () => (await readProject(lea, projectId)).reactions.counts.bravo === 1,
  )
  console.log('  ok : Léa voit « Waggle ! » compté une fois')
  // Le total de la carte du fil (R4) : le nombre dessiné est caché au lecteur, le nom lu l'écrit.
  await open(sam.page, `${appUrl}/feed`)
  await sam.page.getByText('1 réaction', { exact: true }).waitFor()
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  // R5b : Sam commente depuis un téléphone. Aucun commentaire encore : le bouton ouvre la feuille,
  // le champ prêt à écrire. Il mentionne Léa par la suggestion, trouvée par le début de son nom
  // (« @Le » ; l'appli écrit « @pseudo » et une espace), puis finit sa phrase.
  const samSays = 'une soupe parfaite.'
  await asPhone(sam.page)
  await byRole(sam.page, 'button', 'Écrire un commentaire').click()
  const samField = sam.page.getByRole('combobox', { name: 'Écrire un commentaire' })
  await samField.fill('Testé ce soir, @Le')
  await byRole(sam.page, 'option', new RegExp(`^Lea, @${handle}`)).click()
  await samField.pressSequentially(samSays)
  await byRole(sam.page, 'button', 'Envoyer le commentaire').click()
  // L'avis n'est que lu par les lecteurs d'écran : c'est le commentaire qui apparaît, dans la feuille.
  await shownText(sam.page, samSays, false).waitFor()
  // R21 : chez Léa, sans recharger, en moins de 2 secondes : le commentaire à sa place, ou, s'il
  // arrive hors de vue, le bouton « 1 nouveau commentaire » qui y mène (la liste ne saute pas).
  const commentedAt = Date.now()
  await shownText(lea.page, samSays, false)
    .or(byRole(lea.page, 'button', /^1 nouveau commentaire/))
    .first()
    .waitFor({ timeout: liveLimit })
    .catch(() =>
      fail(
        `temps réel : le commentaire de Sam n’a pas paru chez Léa en ${liveLimit / 1000} secondes`,
      ),
    )
  liveTook('le commentaire de Sam paraît chez Léa', Date.now() - commentedAt)
  await waitFor(
    'commentaire de Sam enregistré',
    async () => (await readProject(lea, projectId)).commentCount === 1,
  )
  await byRole(sam.page, 'button', 'Fermer').click()
  await asDesktop(sam.page)

  // R8 : Léa est sur son téléphone. La ligne d'Activité (en miel : elle est nouvelle) mène à la page du
  // projet, dont l'adresse porte `?comment=<id>` : la feuille des commentaires s'ouvre sur la mention,
  // éclairée (sur le web, la carte éclairée est un groupe nommé « auteur : début du texte »).
  // Recharger la page rouvre la feuille sur le même commentaire ; la fermer retire le paramètre.
  step(
    'Léa voit la cloche, ouvre Activité : la mention mène à la réponse éclairée, dans la feuille',
  )
  await asPhone(lea.page)
  // Le nombre n'est relu que chaque minute : on recharge l'accueil pour le lire tout de suite.
  await open(lea.page, `${appUrl}/feed`)
  await byRole(lea.page, 'button', /^Notifications, \d+ nouvelles?$/)
    .first()
    .click()
  const mentionName = 'Sam parle de toi dans un commentaire sur Mon agent de recettes'
  // Le nom de la ligne finit par « Nouveau. » tant qu'elle est en miel ; la phrase, la date et
  // l'extrait passent avant (d'où l'expression régulière).
  await byRole(lea.page, 'link', new RegExp(`${mentionName}.*Nouveau\\.$`)).click()
  await lea.page.waitForURL(
    (url) => url.pathname === `/projects/${projectId}` && url.searchParams.has('comment'),
  )
  const contextUrl = lea.page.url()
  const litComment = byRole(lea.page, 'group', /^Sam : Testé ce soir/)
  await litComment.first().waitFor()
  console.log('  ok : la mention arrive éclairée dans la feuille des commentaires')
  // Le paramètre reste dans l'adresse tant que la feuille est ouverte : recharger la rouvre, sur le
  // même commentaire.
  await open(lea.page, contextUrl)
  await litComment.first().waitFor()
  expectEqual('adresse après rechargement', lea.page.url(), contextUrl)
  // Fermer la feuille retire le paramètre : la page redevient celle du projet.
  await byRole(lea.page, 'button', 'Fermer').click()
  await lea.page.waitForURL(
    (url) => url.pathname === `/projects/${projectId}` && !url.searchParams.has('comment'),
  )
  console.log('  ok : fermer la feuille retire ?comment= de l’adresse')
  await asDesktop(lea.page)

  step(
    'Léa règle « Commentaires sur tes projets » sur « Tout de suite » ; la mention n’est plus en miel',
  )
  await openSettings(lea, 'Notifications', '/settings/notifications')
  // Un seul type ouvert à la fois ; le nom de la ligne dit son choix actuel (« libellé, choix »).
  await byRole(lea.page, 'button', /^Commentaires sur tes projets, /).click()
  await byRole(lea.page, 'radio', 'Tout de suite').click()
  await byRole(lea.page, 'radio', 'Tout de suite', { checked: true }).waitFor()
  await waitFor(
    'réglage des commentaires enregistré',
    async () =>
      (await (await lea.request.get(`${apiUrl}/v1/me/email-preferences`)).json()).comments ===
      'now',
  )
  // De retour dans Activité : la même ligne, mais sans « Nouveau » (plus en miel). On attend d'abord
  // la ligne lue (elle prouve que la liste est arrivée), puis on compte celles encore nouvelles.
  await open(lea.page, `${appUrl}/notifications`)
  await byRole(lea.page, 'link', new RegExp(`${mentionName}(?!.*Nouveau)`)).waitFor()
  expectEqual(
    'lignes de mention encore en miel',
    await byRole(lea.page, 'link', new RegExp(`${mentionName}.*Nouveau\\.$`)).count(),
    0,
  )
  const unread = await (await lea.request.get(`${apiUrl}/v1/notifications/unread`)).json()
  expectEqual('nouveautés après la visite', unread.count, 0)
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  // Dans le texte publié, la mention est une pastille : un lien vers la page de Léa, lu par son nom.
  await byRole(lea.page, 'link', 'Lea, ouvre son profil').waitFor()
  await byRole(lea.page, 'button', 'Répondre').click()
  await lea.page.getByText(/Réponse à\s*Sam/).waitFor()
  await lea.page
    .getByRole('combobox', { name: 'Écrire un commentaire' })
    .fill('Merci Sam, la version dessert arrive.')
  await byRole(lea.page, 'button', 'Envoyer le commentaire').click()
  await shownText(lea.page, 'Merci Sam, la version dessert arrive.').waitFor()
  // Sa propre réponse, Léa la supprimerait ; celui de Sam, elle peut le masquer, par le menu « … ».
  await byRole(lea.page, 'button', 'Actions du commentaire de Sam').click()
  await byRole(lea.page, 'menuitem', 'Masquer').click()
  // C'est elle qui l'a masqué : sa pastille le dit ainsi ; Sam lit « Masqué par l'auteur du projet ».
  await lea.page.getByText('Masqué par toi').waitFor()
  // Un commentaire masqué ne compte plus : reste la réponse de Léa.
  expectEqual('commentaires comptés', (await readProject(lea, projectId)).commentCount, 1)
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await sam.page.getByText('Masqué par l’auteur du projet').waitFor()
  await shownText(sam.page, samSays, false).waitFor()
  console.log('  ok : Sam voit son commentaire, marqué « masqué »')
  expectEqual(
    'commentaires, sans compte',
    await statusFor(visitor, `${apiUrl}/v1/projects/${projectId}/comments`),
    401,
  )

  // Tranche R19 (« La récolte ») : Léa ouvre « Ma récolte » et choisit son défi de la semaine ; Sam,
  // qui a butiné cette semaine (devenir testeur, son retour, son commentaire : 5 miel), offre du
  // miel au projet de Léa, qui le lit dans son Activité. La feuille d'offre ignore les touchers de
  // ses 600 premières millisecondes (contre un double toucher) : on attend avant de confirmer.
  step('Léa ouvre « Ma récolte » et choisit son défi de la semaine')
  await asDesktop(lea.page)
  await open(lea.page, `${appUrl}/harvest`)
  await byRole(lea.page, 'heading', 'Ma récolte').waitFor()
  await lea.page
    .getByRole('radiogroup', { name: 'Choisis ton défi' })
    .getByRole('radio')
    .first()
    .click()
  await byRole(lea.page, 'button', 'Choisir ce défi').click()
  await waitFor('défi de Léa choisi', async () => {
    const res = await lea.request.get(`${apiUrl}/v1/me/harvest`)
    return res.ok() && (await res.json()).personalChallenge.state === 'active'
  })
  // La jauge porte le nom du défi ; son avancée, « 0 sur 5 », s'écrit à côté d'elle.
  await lea.page
    .getByText(/^\d+ sur \d+$/)
    .first()
    .waitFor()
  console.log('  ok : le défi de Léa est en cours, sa jauge à l’écran')

  step('Sam offre du miel au projet de Léa ; Léa le lit dans son Activité')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await byRole(sam.page, 'button', 'Offrir du miel').click()
  await byRole(sam.page, 'heading', /^Offrir du miel à /).waitFor()
  await sam.page.waitForTimeout(700)
  await byRole(sam.page, 'button', 'Offrir 5 miel').click()
  await byRole(sam.page, 'button', 'Miel offert').waitFor()
  expectEqual('miel offert, relu', (await readProject(sam, projectId)).honeyGiven, true)
  console.log('  ok : le bouton devient « Miel offert », et le projet le sait')
  await open(lea.page, `${appUrl}/notifications`)
  await byRole(lea.page, 'link', /^Sam t’a offert du miel pour Mon agent de recettes/).waitFor()
  console.log('  ok : Léa lit « Sam t’a offert du miel » dans son Activité')

  // Tranche 7b : Sam publie à son tour un projet, pour qu'on voie plus bas le blocage le cacher.
  // Un nouveau membre, Malik, le trouve d'abord dans Explorer (le témoin d'avant le blocage). R3 :
  // son titre porte un accent, que la recherche retrouve sans lui (« eleve » → « Élève »).
  step('Sam publie un projet ; Malik, nouveau membre, le trouve dans Explorer')
  const samProject = 'Le carnet de l’Élève'
  await open(sam.page, `${appUrl}/projects/new`)
  await sam.page.getByLabel('Titre').fill(samProject)
  await sam.page.getByLabel('En une phrase').fill('Il range mes essais de prompts.')
  await chooseCategory(sam.page, 'Code et outils')
  const samProjectId = await publishToFeed(sam.page)
  await signUp(malik, 'Malik')
  /**
   * R3 : « Découvrir » est devenu « Récents », dans l'onglet Explorer. On attend le projet de Léa
   * (la liste est chargée) ; un projet peut aussi être dans le carrousel des testeurs, d'où `first`.
   */
  const openDiscover = async () => {
    await open(malik.page, `${appUrl}/explore`)
    await byRole(malik.page, 'link', 'Mon agent de recettes').first().waitFor()
  }
  await openDiscover()
  await byRole(malik.page, 'link', samProject).first().waitFor()
  console.log('  ok : Malik voit le projet de Sam dans Explorer')
  const samMe = await (await sam.request.get(`${apiUrl}/v1/me`)).json()
  const malikMe = await (await malik.request.get(`${apiUrl}/v1/me`)).json()
  const samHandle = samMe.handle

  // R3 : passer d'un onglet à l'autre par la barre du haut (l'ordinateur), l'actif marqué.
  step('Malik passe d’un onglet à l’autre : Fil, Explorer, Ruches')
  const mainNav = byRole(malik.page, 'navigation', 'Navigation principale').first()
  for (const [tab, path] of [
    ['Fil', '/feed'],
    ['Ruches', '/hives'],
    ['Explorer', '/explore'],
  ]) {
    await byRole(mainNav, 'link', tab).click()
    await malik.page.waitForURL((url) => url.pathname === path)
    await mainNav.locator(`[aria-current="page"]`).filter({ hasText: tab }).first().waitFor()
    if (tab === 'Ruches') await malik.page.getByText('Pas encore de ruche').first().waitFor()
  }
  console.log('  ok : chaque onglet ouvre sa page et devient l’onglet actif')

  // R3 (F-Fil8) : suivre l'auteur d'une carte de « Récents » par sa pastille, sans ouvrir le projet.
  step('Malik suit Sam depuis la pastille de sa carte, dans Explorer')
  await byRole(malik.page, 'switch', 'Suivre Sam').first().click()
  await byRole(malik.page, 'switch', /^Tu suis Sam/, { checked: true })
    .first()
    .waitFor()
  expectEqual('Malik toujours sur Explorer', new URL(malik.page.url()).pathname, '/explore')
  await waitFor(
    'abonnement de Malik à Sam, dans l’API',
    async () =>
      (await (await malik.request.get(`${apiUrl}/v1/members/${samMe.id}`)).json()).isFollowed ===
      true,
  )
  console.log('  ok : Malik suit Sam, depuis Explorer')

  // R3 (F-Nav7) : chercher par mots. Taper ne crée pas une page d'historique par lettre (jur-J5) ;
  // les accents ne comptent pas.
  step('Malik cherche « carnaval », puis « eleve », qui trouve le projet de Sam')
  // Le lien qui a l'air d'un champ lit le nom du champ, puis le texte affiché (R3, relecture C4).
  await byRole(malik.page, 'link', 'Rechercher, Un projet, une personne, un outil').first().click()
  await malik.page.waitForURL((url) => url.pathname === '/search')
  // Les pages précédentes restent montées (cachées) sous la page affichée, avec leur barre du haut :
  // sur /search, chacune dessine aussi le champ. On vise celui qu'on voit.
  const field = malik.page
    .getByLabel('Rechercher', { exact: true })
    .filter({ visible: true })
    .first()
  await field.waitFor()
  const historyBefore = await malik.page.evaluate(() => history.length)
  await field.pressSequentially('carnaval', { delay: 40 })
  // Les guillemets français portent des espaces insécables : on cherche par une expression.
  await malik.page
    .getByText(/^Aucun résultat pour .{1,3}carnaval.{1,3}$/)
    .filter({ visible: true })
    .first()
    .waitFor()
  expectEqual(
    'pages d’historique ajoutées en tapant « carnaval »',
    (await malik.page.evaluate(() => history.length)) - historyBefore,
    0,
  )
  await field.fill('')
  await field.pressSequentially('eleve', { delay: 40 })
  await byRole(malik.page, 'link', new RegExp(`^${samProject}`))
    .first()
    .click()
  await malik.page.waitForURL(/\/projects\/[0-9a-f-]{36}$/)
  console.log('  ok : « eleve » trouve « Le carnet de l’Élève », qui s’ouvre')

  // Tranche 7a : signaler, puis traiter le signalement. Sam publie un second commentaire, que
  // Malik signale ; l'administrateur le retire.
  step('Sam publie un second commentaire ; Malik le signale')
  const spam = 'Gagne 500 € par jour depuis chez toi, écris-moi en privé.'
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await sam.page.getByRole('combobox', { name: 'Écrire un commentaire' }).fill(spam)
  await byRole(sam.page, 'button', 'Envoyer le commentaire').click()
  await shownText(sam.page, spam).waitFor()
  await open(malik.page, `${appUrl}/projects/${projectId}`)
  // Le premier commentaire de Sam est masqué : pour Malik, il ne reste que celui-ci à son nom.
  await byRole(malik.page, 'button', 'Actions du commentaire de Sam').click()
  await byRole(malik.page, 'menuitem', 'Signaler').click()
  await malik.page.waitForURL(/\/report\?/)
  // La page vise bien le commentaire de Sam : son identifiant, lu par l'API, est celui de l'adresse.
  // Et elle le montre (le dernier exemplaire du texte : la page du projet, sous celle-ci dans la
  // pile de navigation, garde le sien).
  const spamId = await (async () => {
    const json = await (
      await malik.request.get(`${apiUrl}/v1/projects/${projectId}/comments`)
    ).json()
    const find = (value) =>
      value && typeof value === 'object'
        ? value.body === spam
          ? value.id
          : Object.values(value).map(find).find(Boolean)
        : undefined
    return find(json) ?? fail('commentaire de Sam introuvable dans l’API')
  })()
  expectEqual('commentaire visé', new URL(malik.page.url()).searchParams.get('id'), spamId)
  // R9 : une feuille posée sur le projet. Un commentaire n'a pas de partie : elle commence au
  // motif, sous le rappel de ce qui est signalé (« Un commentaire de Sam »).
  await byRole(malik.page, 'heading', 'Signaler ce commentaire').waitFor()
  await malik.page
    .getByText(/^Un commentaire de Sam$/)
    .filter({ visible: true })
    .first()
    .waitFor()
  await byRole(malik.page, 'radio', 'Arnaque ou spam').click()
  await malik.page
    .getByLabel('Ajoute un détail, facultatif')
    .fill('Une offre d’argent facile, sans rapport avec le projet.')

  // Tranche 7b, refaite en R9 : la case « Bloquer aussi » (jamais cochée d'avance) ouvre la fenêtre
  // de blocage avant l'envoi ; « Bloquer » y envoie le signalement, puis bloque. Le dialogue est le
  // plus petit bloc qui contient son titre et son « Annuler » : son « Bloquer » est le sien.
  step('Malik coche « Bloquer aussi Sam » : la fenêtre dit ce qui change, puis tout part')
  /** Le dialogue ouvert dont le titre répond à `title` (une espace fine précède le « ? »). */
  const dialogOf = (someone, title) =>
    someone.page
      .locator('div')
      .filter({ has: byRole(someone.page, 'heading', title) })
      .filter({ has: byRole(someone.page, 'button', 'Annuler') })
      .last()
  const alsoBlock = byRole(malik.page, 'checkbox', `Bloquer aussi Sam (@${samHandle})`)
  expectEqual('case « Bloquer aussi », à l’ouverture', await alsoBlock.isChecked(), false)
  await alsoBlock.check()
  await byRole(malik.page, 'button', 'Envoyer le signalement').click()
  // « Bloquer Sam (@pseudo) ? » : le nom et le pseudo (une espace fine précède le « ? »).
  const blockDialog = dialogOf(malik, new RegExp(`^Bloquer Sam \\(@${samHandle}\\)\\s*\\?$`))
  await blockDialog.getByText(/Bloquer ne prévient pas la modération\./).waitFor()
  // Depuis « Bloquer aussi », le signalement part déjà : pas de case « Signaler aussi son profil ».
  expectEqual(
    'case « Signaler aussi son profil », depuis « Bloquer aussi »',
    await blockDialog.getByText('Signaler aussi son profil').count(),
    0,
  )
  await byRole(blockDialog, 'button', 'Bloquer').click()
  await malik.page
    .getByText('Merci, ton signalement a été envoyé.', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  await malik.page
    .getByText('Tu as aussi bloqué Sam.', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  console.log('  ok : Malik lit le remerciement, et que Sam est bloqué')
  const readSamForMalik = async () =>
    (await malik.request.get(`${apiUrl}/v1/members/${samMe.id}`)).json()
  await waitFor('blocage enregistré', async () => (await readSamForMalik()).isBlocked === true)
  console.log('  ok : Malik a bloqué Sam')

  step('Malik ne voit plus le projet de Sam ; la page de Sam lui dit « Tu as bloqué »')
  await openDiscover()
  expectEqual(
    'projet de Sam, dans « Découvrir » de Malik',
    await byRole(malik.page, 'link', samProject).count(),
    0,
  )
  await open(malik.page, `${appUrl}/members/${samMe.id}`)
  // Le même texte qu'après le geste (corrections 7b), et « Débloquer » à la place de « Suivre ».
  await malik.page.getByText(`Tu as bloqué @${samHandle}.`, { exact: true }).waitFor()
  await byRole(malik.page, 'button', `Débloquer @${samHandle}`).waitFor()
  console.log('  ok : Malik lit « Tu as bloqué » sur la page de Sam, sans ses projets')
  expectEqual(
    'projet de Sam, sur sa page vue par Malik',
    await byRole(malik.page, 'link', samProject).count(),
    0,
  )
  // Dans le fil du projet de Léa, le commentaire de Sam devient un emplacement, pour Malik seul.
  await open(malik.page, `${appUrl}/projects/${projectId}`)
  await malik.page.getByText('Commentaire d’un membre que tu as bloqué').first().waitFor()
  expectEqual('commentaire de Sam, à l’écran de Malik', await malik.page.getByText(spam).count(), 0)

  step('Sam ouvre la page de Malik : pour lui, elle n’existe pas')
  await open(sam.page, `${appUrl}/members/${malikMe.id}`)
  await sam.page.getByText('Ce membre est introuvable').waitFor()
  expectEqual(
    'page de Malik, pour Sam',
    await statusFor(sam, `${apiUrl}/v1/members/${malikMe.id}`),
    404,
  )

  // R2 : « Membres bloqués » est une ligne-lien de la rubrique « Sécurité ».
  step('Malik ouvre « Membres bloqués » depuis la rubrique « Sécurité », et débloque Sam')
  await openSettings(malik, 'Sécurité', '/settings/security')
  await byRole(malik.page, 'link', 'Membres bloqués').click()
  await malik.page.waitForURL(/\/blocks$/)
  // Le nom lu de chaque « Débloquer » dit qui il débloque.
  await byRole(malik.page, 'button', `Débloquer @${samHandle}`).click()
  const unblockDialog = dialogOf(malik, new RegExp(`^Débloquer @${samHandle}\\s*\\?$`))
  await byRole(unblockDialog, 'button', 'Débloquer').click()
  await malik.page.getByText(`Tu as débloqué @${samHandle}.`, { exact: true }).waitFor()
  await malik.page.getByText('Tu n’as bloqué personne.').waitFor()
  console.log('  ok : la liste des membres bloqués de Malik est vide')
  await waitFor('déblocage enregistré', async () => (await readSamForMalik()).isBlocked === false)
  await openDiscover()
  await byRole(malik.page, 'link', samProject).waitFor()
  console.log('  ok : le projet de Sam est de retour dans « Découvrir »')
  expectEqual(
    'page de Malik, pour Sam',
    await statusFor(sam, `${apiUrl}/v1/members/${malikMe.id}`),
    200,
  )

  // Léa n'est pas prévenue du signalement. Elle répond au commentaire de Sam : une fois celui-ci
  // retiré, sa réponse doit rester, sous un emplacement (comme sous un commentaire supprimé).
  step('Léa répond au second commentaire de Sam')
  const leaAnswer = 'Ce n’est pas le lieu pour ça, Sam.'
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  await byRole(
    lea.page
      .locator('div')
      .filter({ has: lea.page.getByText(spam, { exact: true }) })
      .filter({ has: byRole(lea.page, 'button', 'Répondre') })
      .last(),
    'button',
    'Répondre',
  ).click()
  await lea.page.getByRole('combobox', { name: 'Écrire un commentaire' }).fill(leaAnswer)
  await byRole(lea.page, 'button', 'Envoyer le commentaire').click()
  await shownText(lea.page, leaAnswer).waitFor()
  console.log('  ok : Léa a répondu au commentaire signalé')

  // R9 : on signale une partie, pas seulement un tout. Malik choisit « La 2e photo » du projet de
  // Léa (étape « Quelle partie ? »), puis le motif, puis envoie.
  step('Malik signale la 2e photo du projet de Léa : « Lien, démo ou prompt dangereux »')
  await open(malik.page, `${appUrl}/projects/${projectId}`)
  await byRole(malik.page, 'button', 'Plus d’actions').first().click()
  await byRole(malik.page, 'menuitem', 'Signaler ce projet').click()
  await malik.page.waitForURL(/\/report\?/)
  await byRole(malik.page, 'heading', 'Signaler ce projet').waitFor()
  await byRole(malik.page, 'heading', 'Quelle partie ?').waitFor()
  // « Tout le projet » est coché d'avance : la partie se choisit, jamais par défaut.
  expectEqual(
    '« Tout le projet », à l’ouverture',
    await byRole(malik.page, 'radio', 'Tout le projet').isChecked(),
    true,
  )
  await byRole(malik.page, 'radio', 'La 2e photo').click()
  await byRole(malik.page, 'button', 'Continuer').click()
  await byRole(malik.page, 'heading', 'Qu’est-ce qui ne va pas ?').waitFor()
  // « Envoyer le signalement » prend la place de « Continuer » : il ignore une tape pendant
  // 600 ms (la seconde d'une double tape). Une personne met plus de temps à lire les motifs.
  await malik.page.waitForTimeout(700)
  await byRole(malik.page, 'radio', 'Lien, démo ou prompt dangereux').click()
  await malik.page
    .getByLabel('Ajoute un détail, facultatif')
    .fill('La photo montre un code QR qui mène vers un faux site.')
  await byRole(malik.page, 'button', 'Envoyer le signalement').click()
  await malik.page
    .getByText('Merci, ton signalement a été envoyé.', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  // « Merci » rappelle ce qui est parti : la partie, le contenu, le motif.
  await malik.page
    .getByText(/^La 2e photo de Mon agent de recettes, .+ · Lien, démo ou prompt dangereux$/)
    .waitFor()
  // Deux « Fermer » : la croix de la tête, et le bouton du pied ; on prend celui du pied.
  await byRole(malik.page, 'button', 'Fermer').last().click()
  console.log('  ok : Malik a signalé la 2e photo seule')

  step('Un administrateur ouvre « Modération » depuis ses réglages, et retire le commentaire')
  const { email: adminEmail } = await signUp(admin, 'Admin')
  // Le rôle ne se donne par aucune route de l'API. Sur la pile d'essai, le script de production
  // (infra/grant-admin.sh, JOURNEY_ADMIN_CMD) l'écrit dans la base ; le parcours local, lui, a
  // préparé sa base pour qu'un compte « admin-… » vérifié le reçoive (journey-local.mjs).
  if (adminCommand) execSync(`${adminCommand} ${adminEmail}`, { shell, stdio: 'inherit' })
  await waitFor(
    'rôle d’administrateur',
    async () => (await (await admin.request.get(`${apiUrl}/v1/me`)).json()).isAdmin === true,
  )
  console.log('  ok : Admin est administrateur')
  // R2 : une rubrique de la colonne, pour un administrateur seulement, qui mène à sa propre page.
  await openSettings(admin, 'Modération', '/moderation')
  // R9 : sur ordinateur, trois colonnes : la file (des liens, un par élément), le détail de
  // l'élément choisi, l'historique. Le signalement de Malik est un lien de la file, nommé par son
  // motif ; on le choisit, comme une personne, et le détail montre la copie gardée à l'envoi, le
  // motif et son nombre, et la précision de Malik.
  await byRole(admin.page, 'link', /^Arnaque ou spam, Commentaire/).click()
  await admin.page.waitForURL(/\/moderation\?.*item=/)
  await admin.page.getByText(/Arnaque ou spam\s*:\s*1/).waitFor()
  await admin.page.getByText('Une offre d’argent facile, sans rapport avec le projet.').waitFor()
  expectEqual(
    'copie du commentaire, dans le détail',
    (await admin.page.getByText(spam, { exact: true }).count()) >= 1,
    true,
  )
  await byRole(admin.page, 'button', 'Retirer').click()
  // La feuille « Retirer ce contenu ? » (une feuille nommée par son titre). Le fondement se choisit
  // dans un menu, rien n'est choisi d'avance ; son bouton « Retirer » est le sien.
  const removeDialog = admin.page.getByRole('dialog', { name: /^Retirer ce contenu\s*\?$/ })
  await byRole(removeDialog, 'button', 'Fondement, À choisir').click()
  await byRole(admin.page, 'menuitemradio', /^Les règles de /).click()
  const explanation = 'Les messages publicitaires ne sont pas admis dans les commentaires.'
  await removeDialog.getByLabel('Explication', { exact: true }).fill(explanation)
  await byRole(removeDialog, 'button', 'Retirer').click()
  await admin.page.getByText('Contenu retiré.', { exact: true }).waitFor()
  console.log('  ok : l’administrateur a retiré le commentaire')

  step('Malik est prévenu que son signalement a été traité')
  await open(malik.page, `${appUrl}/notifications`)
  await malik.page
    .getByText(/^Ton signalement d’un commentaire a été traité\s*: le commentaire a été retiré\.$/)
    .waitFor()
  console.log('  ok : Malik lit « traité » dans ses notifications')

  step('Sam voit son commentaire « Retiré par la modération » ; Léa ne le voit plus')
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await sam.page.getByText('Retiré par la modération', { exact: true }).waitFor()
  await sam.page.getByText(new RegExp(`^Explication\\s*: ${explanation}$`)).waitFor()
  await shownText(sam.page, spam).waitFor()
  console.log('  ok : Sam lit le bandeau, l’explication et son texte')
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  // Pour Léa, le commentaire retiré n'est plus qu'un emplacement, sans auteur ; sa réponse reste.
  await lea.page.getByText('Contenu retiré par la modération', { exact: true }).waitFor()
  await shownText(lea.page, leaAnswer).waitFor()
  console.log('  ok : Léa voit « Contenu retiré par la modération », et sa réponse dessous')
  expectEqual('commentaire retiré, à l’écran de Léa', await lea.page.getByText(spam).count(), 0)
  const leaComments = await (
    await lea.request.get(`${apiUrl}/v1/projects/${projectId}/comments`)
  ).text()
  expectEqual('commentaire retiré, dans l’API pour Léa', leaComments.includes(spam), false)

  // R9 : retirer la 2e photo seule. Le projet reste ; Léa, l'autrice, voit la photo marquée
  // « retirée » avec de quoi contester ; les autres membres ne la voient plus.
  step('L’administrateur retire la 2e photo seule, avec son fondement et son explication')
  const greenUrl = (await readProject(lea, projectId)).visuals[1].url
  const greenId = (await readProject(lea, projectId)).visuals[1].id
  await open(admin.page, `${appUrl}/moderation`)
  await byRole(
    admin.page,
    'link',
    /^Lien, démo ou prompt dangereux, Projet\s·\s*la photo 2/,
  ).click()
  await admin.page.waitForURL(/\/moderation\?.*item=/)
  await byRole(admin.page, 'heading', 'La photo 2 de Mon agent de recettes').waitFor()
  await byRole(admin.page, 'button', 'Retirer').click()
  const removePhoto = admin.page.getByRole('dialog', {
    name: /^Retirer la photo 2 de « Mon agent de recettes »\s*\?$/,
  })
  // « Seulement cette partie » est choisi d'avance ; « Tout le projet » reste possible.
  await byRole(removePhoto, 'radio', /^Seulement cette partie/).waitFor()
  await byRole(removePhoto, 'radio', /^Tout le projet/).waitFor()
  await byRole(removePhoto, 'button', 'Fondement, À choisir').click()
  await byRole(admin.page, 'menuitemradio', 'La loi').click()
  const photoExplanation = 'Le code QR de cette photo mène vers un site frauduleux.'
  await removePhoto.getByLabel('Explication', { exact: true }).fill(photoExplanation)
  await byRole(removePhoto, 'button', 'Retirer la photo 2').click()
  await admin.page.getByText('Contenu retiré.', { exact: true }).waitFor()
  await waitFor(
    'photo 2 retirée, dans l’API pour Léa',
    async () => (await readProject(lea, projectId)).removedParts.length === 1,
  )
  const [removedPart] = (await readProject(lea, projectId)).removedParts
  expectEqual('partie retirée', `${removedPart.field}:${removedPart.mediaId}`, `photo:${greenId}`)
  console.log('  ok : l’administrateur a retiré la 2e photo, le projet reste')

  step('Léa voit la photo « Retirée par la modération » avec « Contester » ; Sam ne la voit plus')
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  const retiredPhoto = byRole(lea.page, 'group', 'La photo 2 a été retirée par la modération')
  await retiredPhoto.waitFor()
  await retiredPhoto.getByText('Pour contester :').waitFor()
  await retiredPhoto.getByText(new RegExp(`^Explication\\s*: ${photoExplanation}$`)).waitFor()
  await byRole(retiredPhoto, 'button', 'Remplacer').waitFor()
  await byRole(retiredPhoto, 'button', 'Supprimer').waitFor()
  // Dans son Activité, la notification porte « Contester » (un lien vers sa messagerie).
  await open(lea.page, `${appUrl}/notifications`)
  await lea.page
    .getByText(/^La 2e photo de Mon agent de recettes a été retirée par la modération$/)
    .first()
    .waitFor()
  await lea.page.getByText('Contester', { exact: true }).first().waitFor()
  console.log('  ok : Léa lit la décision, « Contester », « Remplacer » et « Supprimer »')
  const projectForSam = await readProject(sam, projectId)
  expectEqual(
    '2e photo, dans l’API pour Sam',
    projectForSam.visuals.some((visual) => visual.id === greenId),
    false,
  )
  expectEqual('parties retirées, vues par Sam', projectForSam.removedParts.length, 0)
  expectEqual('2e photo retirée, adresse pour Sam', await statusFor(sam, greenUrl), 404)
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await sam.page.getByText('Mon agent de recettes').first().waitFor()
  expectEqual(
    'encadré « retirée », à l’écran de Sam',
    await sam.page.getByText(/a été retirée par la modération/).count(),
    0,
  )
  console.log('  ok : Sam ne voit plus la 2e photo, ni son encadré')

  step('Malik voit son signalement de la photo traité, dans son Activité')
  await open(malik.page, `${appUrl}/notifications`)
  // Relectures de R9 (14/11/2026) : seule la photo a été retirée, Malik lit « la partie », jamais
  // « le projet a été retiré ».
  await malik.page
    .getByText(/^Ton signalement a été traité\s*: la partie que tu as signalée a été retirée\.$/)
    .waitFor()
  console.log('  ok : Malik lit « la partie que tu as signalée a été retirée »')

  // --- Tranche R20 : les Éclaireuses. Sam entre par le code, dans ses réglages ; il envoie un
  // retour par la Goutte, le relit dans « Mes retours » ; l'administrateur le passe en « Corrigé »,
  // avec une note, et Sam lit l'avis dans son Activité, puis la note sous son retour. Le code vient
  // de JOURNEY_SCOUT_CODE (journey-local.mjs le tire au hasard pour SCOUT_INVITE_CODE de l'API) ;
  // sans lui (une pile où le serveur n'en a pas), l'étape est passée, et le dit.
  if (scoutCode) {
    step('Sam devient Éclaireur avec le code, depuis Réglages > Les Éclaireuses')
    await openSettings(sam, 'Les Éclaireuses', '/settings/scouts')
    // « J'ai un code » est un dépliant : son nom peut porter sa phrase d'aide.
    await byRole(sam.page, 'button', /^J’ai un code/).click()
    await byRole(sam.page, 'textbox', 'Code des Éclaireuses').fill(scoutCode)
    await byRole(sam.page, 'button', 'Rejoindre les Éclaireuses').click()
    await waitFor(
      'Sam Éclaireur',
      async () => (await (await sam.request.get(`${apiUrl}/v1/me`)).json()).scout?.active === true,
    )
    await byRole(sam.page, 'switch', 'Afficher la Goutte').waitFor()
    console.log('  ok : Sam est Éclaireur, « Afficher la Goutte » est là')

    step('Sam touche la Goutte sur son Fil et envoie un retour : un bug gênant')
    const scoutText = `Le fil saute en haut quand je reviens d’un projet (${randomBytes(3).toString('hex')})`
    await open(sam.page, `${appUrl}/feed`)
    await byRole(sam.page, 'button', /^Faire un retour sur /).click()
    const sheet = sam.page.getByRole('dialog', { name: 'Ton retour' })
    await byRole(sheet, 'radio', 'Bug').click()
    await byRole(sheet, 'radio', 'Gênant').click()
    await byRole(sheet, 'textbox', 'Raconte').fill(scoutText)
    await byRole(sheet, 'button', 'Envoyer').click()
    await sam.page.getByText('Merci, c’est noté', { exact: true }).first().waitFor()
    const sentReport = await waitFor('le retour de Sam, dans l’API', async () => {
      const { reports = [] } = await (await sam.request.get(`${apiUrl}/v1/me/scout/reports`)).json()
      return reports.find((report) => report.text === scoutText)
    })
    // La Goutte joint l'écran d'où elle est partie (sans les paramètres), sauf refus du membre.
    expectEqual('écran joint au retour', sentReport.context?.screen, '/feed')
    expectEqual('statut du retour envoyé', sentReport.status, 'sent')

    step('L’administrateur publie une mission ; Sam y répond depuis « Missions de la semaine »')
    const missionText = `Cherche un outil par son nom (${randomBytes(2).toString('hex')})`
    await open(admin.page, `${appUrl}/moderation/scouts`)
    await byRole(admin.page, 'button', /^(Écrire|Modifier)$/).click()
    const editor = admin.page.getByRole('dialog', { name: 'Missions de la semaine' })
    const firstMission = byRole(editor, 'textbox', 'En français, Mission 1')
    if ((await firstMission.count()) === 0) {
      await byRole(editor, 'button', 'Ajouter une mission').click()
    }
    await firstMission.fill(missionText)
    await byRole(editor, 'button', 'Publier les missions').click()
    const missionId = await waitFor('la mission, chez Sam', async () => {
      const { missions = [] } = await (
        await sam.request.get(`${apiUrl}/v1/me/scout/missions`)
      ).json()
      return missions.find((mission) => mission.text === missionText)?.id
    })
    await open(sam.page, `${appUrl}/scout/missions`)
    await shownText(sam.page, missionText).waitFor()
    await byRole(sam.page, 'button', 'Répondre').first().click()
    const answerSheet = sam.page.getByRole('dialog', { name: 'Ton retour' })
    await answerSheet.getByText(`Mission : ${missionText}`).first().waitFor()
    await byRole(answerSheet, 'radio', 'Idée').click()
    await byRole(answerSheet, 'textbox', 'Raconte').fill(
      'Trouvé tout de suite, la recherche est rapide.',
    )
    // « Continuer » puis « Envoyer » : la garde de double tape des feuilles (pieges/parcours.md).
    await sam.page.waitForTimeout(700)
    await byRole(answerSheet, 'button', 'Envoyer').click()
    await waitFor('mission faite, dans l’API', async () => {
      const { missions = [] } = await (
        await sam.request.get(`${apiUrl}/v1/me/scout/missions`)
      ).json()
      return missions.find((mission) => mission.id === missionId)?.done === true
    })
    // La feuille se ferme par une navigation de l'appli (retour aux missions) : la page n'est
    // rechargée qu'une fois la feuille partie, sinon Chromium coupe l'une des deux (ERR_ABORTED).
    await answerSheet.waitFor({ state: 'hidden' })
    await open(sam.page, `${appUrl}/scout/missions`)
    // La page relue : la mission répondue porte « Faite ».
    await sam.page.getByText('Faite', { exact: true }).first().waitFor()
    console.log('  ok : la mission est « Faite » pour Sam')

    step('Sam relit son retour dans « Mes retours », marqué « Envoyé »')
    await open(sam.page, `${appUrl}/settings/scouts`)
    await shownText(sam.page, scoutText).waitFor()
    console.log('  ok : Sam lit son retour dans « Mes retours »')

    step('L’administrateur ouvre le retour dans « Éclaireuses » et le passe en « Corrigé »')
    await open(admin.page, `${appUrl}/moderation/scouts`)
    // La rangée se nomme par tout ce qu'elle montre (sorte, gravité, texte, auteur, statut).
    await byRole(admin.page, 'button', new RegExp(scoutText.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')))
      .first()
      .click()
    await byRole(admin.page, 'radio', 'Corrigé').click()
    const fixDialog = admin.page.getByRole('dialog', { name: /^Marquer comme corrigé\s*\?$/ })
    const fixedNote = 'Réglé, merci Sam !'
    await fixDialog.getByRole('textbox').first().fill(fixedNote)
    await byRole(fixDialog, 'button', 'Marquer corrigé').click()
    await waitFor('retour corrigé, dans l’API', async () => {
      const { reports = [] } = await (await sam.request.get(`${apiUrl}/v1/me/scout/reports`)).json()
      return reports.find((report) => report.id === sentReport.id)?.status === 'fixed'
    })
    console.log('  ok : le retour est « Corrigé »')

    step('Sam lit l’avis « Ta danse a été entendue » dans son Activité, puis la note du correctif')
    await open(sam.page, `${appUrl}/notifications`)
    await sam.page
      .getByText(/^Ta danse a été entendue\s*:/)
      .first()
      .waitFor()
    console.log('  ok : Sam lit l’avis du correctif dans son Activité')
    await open(sam.page, `${appUrl}/settings/scouts`)
    await shownText(sam.page, `« ${fixedNote} »`).waitFor()
    console.log('  ok : Sam lit la note de l’administrateur sous son retour')
  } else {
    step('Les Éclaireuses : étape passée (JOURNEY_SCOUT_CODE absent, le serveur n’a pas de code)')
  }

  // --- Tranche 7c : suspendre un compte, puis lever la suspension ---
  step('Karim s’inscrit : il a « Publier un projet » sur son accueil')
  await signUp(karim, 'Karim')
  const karimMe = async () => (await karim.request.get(`${apiUrl}/v1/me`)).json()
  const karimId = (await karimMe()).id
  await open(karim.page, `${appUrl}/feed`)
  // Le témoin de l'absence qui suivra : avant la suspension, le bouton est bien là.
  await byRole(karim.page, 'button', 'Publier un projet').first().waitFor()
  console.log('  ok : Karim voit « Publier »')

  step('L’administrateur suspend Karim 7 jours, depuis la page de Karim')
  await open(admin.page, `${appUrl}/members/${karimId}`)
  await byRole(admin.page, 'button', 'Plus d’actions').click()
  await byRole(admin.page, 'menuitem', 'Suspendre le compte').click()
  await admin.page.waitForURL(/\/suspend\?/)
  // R9 : une feuille posée sur la page du membre (à l'adresse /suspend), nommée par son titre.
  const suspendSheet = admin.page.getByRole('dialog', { name: 'Suspendre le compte de Karim' })
  await suspendSheet.waitFor()
  await byRole(suspendSheet, 'radio', '7 jours').click()
  await byRole(suspendSheet, 'radio', /^Les règles de /).click()
  const suspensionExplanation = 'Des messages publicitaires répétés sous les projets des autres.'
  await suspendSheet.getByLabel('Explication', { exact: true }).fill(suspensionExplanation)
  await byRole(suspendSheet, 'button', 'Suspendre le compte').click()
  await admin.page.getByText('Compte suspendu.', { exact: true }).waitFor()
  await waitFor(
    'suspension de Karim, dans l’API',
    async () => (await karimMe()).suspension !== null,
  )
  const { suspension } = await karimMe()
  // La fin à la seconde près : l'heure de la pose, 7 jours plus tard (relecture juridique J4).
  expectEqual(
    'durée de la suspension, en millisecondes',
    Date.parse(suspension.endsAt) - Date.parse(suspension.since),
    7 * 24 * 60 * 60 * 1000,
  )
  console.log('  ok : Karim est suspendu 7 jours')

  step('Karim voit le bandeau de la suspension, et n’a plus « Publier »')
  await open(karim.page, `${appUrl}/feed`)
  const banner = byRole(karim.page, 'status').filter({ hasText: 'Ton compte est suspendu' })
  await banner.first().waitFor()
  await banner.first().getByText(new RegExp(suspensionExplanation)).waitFor()
  expectEqual(
    '« Publier » pour Karim suspendu',
    await byRole(karim.page, 'button', 'Publier un projet').count(),
    0,
  )
  console.log('  ok : Karim lit le bandeau et son explication ; « Publier » a disparu')

  step('L’administrateur lève la suspension, plus tôt que prévu')
  await open(admin.page, `${appUrl}/members/${karimId}`)
  // La ligne que seul un administrateur lit, avec l'heure de Paris.
  await admin.page.getByText(/^Compte suspendu jusqu’au .+\(heure de Paris\)$/).waitFor()
  await byRole(admin.page, 'button', 'Plus d’actions').click()
  await byRole(admin.page, 'menuitem', 'Lever la suspension').click()
  await admin.page.waitForURL(/\/suspend\?/)
  const liftSheet = admin.page.getByRole('dialog', { name: 'Lever la suspension de Karim' })
  await liftSheet.waitFor()
  await byRole(liftSheet, 'radio', 'Plus tôt que prévu').click()
  await liftSheet
    .getByLabel('Explication', { exact: true })
    .fill('Karim a supprimé ses messages et s’est excusé.')
  await byRole(liftSheet, 'button', 'Lever la suspension').click()
  await admin.page.getByText('Suspension levée.', { exact: true }).waitFor()
  await waitFor(
    'levée de la suspension, dans l’API',
    async () => (await karimMe()).suspension === null,
  )
  await open(karim.page, `${appUrl}/feed`)
  await byRole(karim.page, 'button', 'Publier un projet').first().waitFor()
  expectEqual('bandeau pour Karim, après la levée', await banner.count(), 0)
  console.log('  ok : Karim retrouve « Publier », sans bandeau')

  step('L’historique de modération de Karim montre la suspension et la levée')
  await open(admin.page, `${appUrl}/members/${karimId}`)
  await byRole(admin.page, 'button', 'Plus d’actions').click()
  await byRole(admin.page, 'menuitem', 'Historique de modération').click()
  await admin.page.waitForURL(/\/moderation\?.*member=/)
  await admin.page.getByText(/^Décisions qui visent @/).waitFor()
  await admin.page.getByText('Levée de la suspension', { exact: true }).first().waitFor()
  await admin.page.getByText('Suspension', { exact: true }).first().waitFor()
  await admin.page.getByText(suspensionExplanation).first().waitFor()
  console.log('  ok : l’historique montre les deux décisions')

  step('Léa passe le projet en privé : la photo devient introuvable, même pour qui a l’adresse')
  await open(lea.page, `${appUrl}/projects/${projectId}/edit`)
  await byRole(lea.page, 'radio', 'Privé').click()
  await byRole(lea.page, 'button', 'Enregistrer').last().click()
  await lea.page.waitForURL(/\/projects\/[0-9a-f-]{36}$/)
  expectEqual('visibilité', (await readProject(lea, projectId)).visibility, 'private')
  expectEqual('photo, pour Léa', await statusFor(lea, photoUrl), 200)
  expectEqual('photo, pour Sam', await statusFor(sam, photoUrl), 404)
  expectEqual('photo, sans compte', await statusFor(visitor, photoUrl), 404)
  await open(sam.page, `${appUrl}/projects/${projectId}`)
  await sam.page.getByText('Ce projet est introuvable').waitFor()
  console.log('  ok : la page du projet est introuvable pour Sam')
  await open(sam.page, `${appUrl}/feed`)
  // R4 (F-Fil5) : un fil vidé par l'auteur finit sur « Tu es à jour », sans la carte du projet.
  await sam.page.getByText('Tu es à jour').waitFor()
  expectEqual(
    'carte du projet privé, dans le fil de Sam',
    await byRole(sam.page, 'link', 'Mon agent de recettes').count(),
    0,
  )
  console.log('  ok : le projet a quitté le fil de Sam')

  step('La page de Léa : Sam n’y voit plus le projet, Léa le voit, marqué « Privé »')
  await open(sam.page, `${appUrl}/members/${me.id}`)
  await sam.page.getByText('Pas encore de projet visible des membres.').waitFor()
  console.log('  ok : la page de Léa ne montre aucun projet à Sam')
  await open(lea.page, `${appUrl}/members/${me.id}`)
  await byRole(lea.page, 'link', 'Mon agent de recettes').waitFor()
  await lea.page.getByText('Privé', { exact: true }).waitFor()
  console.log('  ok : Léa voit son projet privé sur sa page')

  step('Léa supprime le projet : ses photos disparaissent du disque')
  await open(lea.page, `${appUrl}/projects/${projectId}`)
  await byRole(lea.page, 'button', 'Plus d’actions').click()
  await byRole(lea.page, 'menuitem', 'Supprimer').click()
  await byRole(lea.page.getByRole('dialog'), 'button', 'Supprimer').click()
  await lea.page.waitForURL((url) => url.pathname === '/me')
  expectEqual('photo, pour Léa', await statusFor(lea, photoUrl), 404)
  await expectMedia('après la suppression du projet', { avatars: 1, visuals: 0 })

  // --- Tranche R10 : les ruches. Léa crée « Famille » et y invite Sam (l'invité) ; Malik, resté en
  // dehors, est celui qui ne doit rien en voir. Le projet de la ruche n'a pas de photo : le disque
  // n'a donc rien à compter ici. ---
  const hiveProject = 'La marmite de Famille'
  const hiveWord = 'marmite' // le mot que la recherche doit retrouver (ou pas)
  const hiveRegexp = new RegExp(hiveProject)
  const reserved = 'Réservé à Famille'
  const unknownProject = '00000000-0000-4000-8000-000000000000'

  step(
    'Léa n’a pas de ruche : elle en crée une, « Famille », qui l’attend avec « Ta ruche est prête »',
  )
  await open(lea.page, `${appUrl}/hives`)
  await lea.page.getByText('Pas encore de ruche').first().waitFor()
  await byRole(lea.page, 'button', 'Créer une ruche').first().click()
  await lea.page.waitForURL((url) => url.pathname === '/hives/new')
  const createSheet = lea.page.getByRole('dialog', { name: 'Créer une ruche' })
  await createSheet.waitFor()
  await createSheet.getByLabel('Nom de la ruche', { exact: false }).fill('Famille')
  await byRole(createSheet, 'button', 'Créer').click()
  await lea.page.waitForURL(/\/hives\/[0-9a-f-]{36}$/)
  const hiveId = new URL(lea.page.url()).pathname.split('/').at(-1)
  await lea.page.getByText('Ta ruche est prête').first().waitFor()
  const hiveOfLea = await waitFor('ruche de Léa, dans l’API', async () => {
    const res = await lea.request.get(`${apiUrl}/v1/hives`)
    const mine = res.ok() ? await res.json() : null
    return mine?.hives.length === 1 ? mine.hives[0] : null
  })
  expectEqual('nom de la ruche', hiveOfLea.name, 'Famille')
  expectEqual('rôle de Léa', hiveOfLea.role, 'animator')
  console.log('  ok : Léa a créé la ruche « Famille » et en est l’animatrice')

  step('Léa invite Sam depuis la feuille « Inviter dans Famille »')
  await byRole(lea.page, 'button', 'Inviter des proches').click()
  await lea.page.waitForURL((url) => url.pathname === `/hives/${hiveId}/invite`)
  const inviteSheet = lea.page.getByRole('dialog', { name: 'Inviter dans Famille' })
  await inviteSheet.waitFor()
  await inviteSheet.getByLabel('Chercher un membre', { exact: true }).fill('Sam')
  // La feuille de la garde de double tape ignore les clics de ses premières 600 ms (R9).
  await lea.page.waitForTimeout(800)
  await byRole(inviteSheet, 'button', 'Inviter Sam').click()
  await byRole(inviteSheet, 'button', 'Invitation envoyée').waitFor()
  console.log('  ok : le bouton de Sam devient « Invitation envoyée »')
  // L'API : Sam voit l'invitation, Léa en a une de moins à envoyer (sa ruche en attend une).
  const samInvitations = await waitFor('invitation de Sam, dans l’API', async () => {
    const mine = await (await sam.request.get(`${apiUrl}/v1/hives`)).json()
    return mine.invitations.length === 1 ? mine : null
  })
  expectEqual('ruches de Sam avant d’accepter', samInvitations.hives.length, 0)

  step('Sam reçoit l’invitation dans son Activité et dans l’onglet Ruches, et rejoint la ruche')
  await open(sam.page, `${appUrl}/notifications`)
  // L'apostrophe de « t’invite » est typographique ; le nom de la ruche est en gras, d'où l'expression.
  await sam.page
    .getByText(/t’invite dans la ruche\s+Famille/)
    .first()
    .waitFor()
  console.log('  ok : l’Activité de Sam dit « t’invite dans la ruche Famille »')
  await open(sam.page, `${appUrl}/hives`)
  await sam.page.getByText('Invitations', { exact: true }).first().waitFor()
  await byRole(sam.page, 'button', 'Refuser l’invitation de Lea').first().waitFor()
  await byRole(sam.page, 'button', 'Rejoindre la ruche Famille').click()
  await sam.page.waitForURL((url) => url.pathname === `/hives/${hiveId}`)
  const samHives = await waitFor('Sam membre, dans l’API', async () => {
    const mine = await (await sam.request.get(`${apiUrl}/v1/hives`)).json()
    return mine.hives.length === 1 && mine.invitations.length === 0 ? mine : null
  })
  expectEqual('ruche de Sam', samHives.hives[0].id, hiveId)
  expectEqual('rôle de Sam', samHives.hives[0].role, 'member')
  console.log('  ok : Sam a rejoint la ruche ; l’invitation a disparu')

  step('Léa publie un projet réservé à Famille, par « Une ruche » dans « Qui peut le voir ? »')
  await open(lea.page, `${appUrl}/projects/new`)
  await lea.page.getByLabel('Titre').fill(hiveProject)
  await lea.page.getByLabel('En une phrase').fill('Une recette qui ne sort pas de la famille.')
  await chooseCategory(lea.page, 'Cuisine')
  await byRole(lea.page, 'radio', 'Une ruche').click()
  await byRole(lea.page, 'radio', 'Famille').click()
  const hiveProjectId = await publishToFeed(lea.page)
  const hiveProjectUrl = `${apiUrl}/v1/projects/${hiveProjectId}`
  const reservedProject = await readProject(lea, hiveProjectId)
  expectEqual('visibilité du projet', reservedProject.visibility, 'hive')
  expectEqual('ruche du projet', reservedProject.hive?.name, 'Famille')
  console.log('  ok : le projet est réservé à la ruche « Famille »')

  step(
    'Sam le voit dans la ruche (Actualité, Projets), sous la pastille « Famille » du Fil, et l’ouvre',
  )
  expectEqual('projet réservé, pour Sam', await statusFor(sam, hiveProjectUrl), 200)
  await open(sam.page, `${appUrl}/hives/${hiveId}`)
  // La ligne de l'Actualité se lit en entier : le projet, puis la pastille « Réservé à Famille ».
  await byRole(sam.page, 'link', new RegExp(`${hiveProject}.*${reserved}`))
    .first()
    .waitFor()
  console.log('  ok : l’Actualité de la ruche montre le projet à Sam, « Réservé à Famille »')
  await byRole(sam.page, 'tab', /^Projets/)
    .first()
    .click()
  await byRole(sam.page, 'link', new RegExp(`^${hiveProject}`))
    .first()
    .waitFor()
  console.log('  ok : l’onglet Projets de la ruche le montre aussi')
  await open(sam.page, `${appUrl}/feed`)
  await byRole(sam.page, 'tab', 'Famille').click()
  await sam.page.waitForURL((url) => url.searchParams.get('hive') === hiveId)
  const cardInFeed = byRole(sam.page, 'link', hiveRegexp).first()
  await cardInFeed.waitFor()
  await cardInFeed.click()
  await sam.page.waitForURL((url) => url.pathname === `/projects/${hiveProjectId}`)
  await sam.page.getByText('Publié à l’instant').first().waitFor()
  console.log('  ok : le Fil de « Famille » montre la carte, qui ouvre la page du projet')
  // La recherche de Sam le trouve : le témoin de l'absence de Malik plus bas.
  await open(sam.page, `${appUrl}/search?q=${hiveWord}`)
  await byRole(sam.page, 'link', hiveRegexp).first().waitFor()
  console.log('  ok : la recherche de Sam trouve le projet de la ruche')

  step(
    'Malik, hors de la ruche, ne le trouve ni dans Explorer, ni dans la recherche, ni par son adresse',
  )
  await open(malik.page, `${appUrl}/explore`)
  // La liste est chargée quand le projet de Sam (visible des membres) y est : alors l'absence compte.
  await byRole(malik.page, 'link', samProject).first().waitFor()
  expectEqual(
    'carte du projet réservé, dans Explorer pour Malik',
    await byRole(malik.page, 'link', hiveRegexp).count(),
    0,
  )
  await open(malik.page, `${appUrl}/search?q=${hiveWord}`)
  await malik.page
    .getByText(new RegExp(`^Aucun résultat pour .{1,3}${hiveWord}.{1,3}$`))
    .filter({ visible: true })
    .first()
    .waitFor()
  expectEqual(
    'projet réservé, dans la recherche de Malik',
    await byRole(malik.page, 'link', hiveRegexp).count(),
    0,
  )
  // L'adresse répond comme pour un projet privé ou inconnu : 404, même corps (rien ne dit qu'il existe).
  const forMalik = await malik.request.get(hiveProjectUrl)
  const forUnknown = await malik.request.get(`${apiUrl}/v1/projects/${unknownProject}`)
  expectEqual('projet réservé, pour Malik', forMalik.status(), 404)
  expectEqual('projet inconnu, pour Malik', forUnknown.status(), 404)
  expectEqual(
    'corps de la réponse, réservé et inconnu',
    await forMalik.text(),
    await forUnknown.text(),
  )
  expectEqual('projet réservé, sans compte', await statusFor(visitor, hiveProjectUrl), 401)
  await open(malik.page, `${appUrl}/projects/${hiveProjectId}`)
  await malik.page.getByText('Ce projet est introuvable').waitFor()
  await open(malik.page, `${appUrl}/members/${me.id}`)
  await malik.page.getByText('Pas encore de projet visible des membres.').waitFor()
  console.log('  ok : Malik ne voit le projet de la ruche nulle part')
  // Le témoin de la page de Léa : Sam, membre de la ruche, y voit la tuile « Réservé à Famille ».
  await open(sam.page, `${appUrl}/members/${me.id}`)
  await byRole(sam.page, 'link', hiveRegexp).first().waitFor()
  console.log('  ok : la page de Léa montre le projet à Sam, pas à Malik')

  step('Sam quitte la ruche : le projet ne s’ouvre plus pour lui')
  await open(sam.page, `${appUrl}/hives/${hiveId}`)
  await byRole(sam.page, 'button', 'Plus d’options pour la ruche Famille').click()
  await byRole(sam.page, 'menuitem', 'Quitter la ruche').click()
  const quitSheet = sam.page.getByRole('dialog', { name: /^Quitter la ruche Famille/ })
  await quitSheet.waitFor()
  await byRole(quitSheet, 'button', 'Quitter').click()
  await waitFor('Sam hors de la ruche, dans l’API', async () => {
    const mine = await (await sam.request.get(`${apiUrl}/v1/hives`)).json()
    return mine.hives.length === 0
  })
  expectEqual('projet réservé, pour Sam parti', await statusFor(sam, hiveProjectUrl), 404)
  await open(sam.page, `${appUrl}/projects/${hiveProjectId}`)
  await sam.page.getByText('Ce projet est introuvable').waitFor()
  await open(sam.page, `${appUrl}/hives`)
  await sam.page.getByText('Pas encore de ruche').first().waitFor()
  console.log('  ok : Sam n’a plus de ruche et le projet est introuvable pour lui')

  step('Léa, dernière de la ruche, la quitte : la ruche disparaît et son projet redevient privé')
  await open(lea.page, `${appUrl}/hives/${hiveId}`)
  await byRole(lea.page, 'button', 'Plus d’options pour la ruche Famille').click()
  await byRole(lea.page, 'menuitem', 'Quitter la ruche').click()
  const lastSheet = lea.page.getByRole('dialog', { name: /^Quitter la ruche Famille/ })
  await lastSheet.waitFor()
  await lastSheet.getByText(/dernier membre\s*:\s*la ruche sera supprimée/).waitFor()
  await byRole(lastSheet, 'button', 'Quitter').click()
  const kept = await waitFor('projet redevenu privé, dans l’API', async () => {
    const project = await readProject(lea, hiveProjectId)
    return project.visibility === 'private' ? project : null
  })
  expectEqual('ruche du projet, après le départ', kept.hive, null)
  expectEqual(
    'ruche supprimée, pour Léa',
    await statusFor(lea, `${apiUrl}/v1/hives/${hiveId}`),
    404,
  )
  expectEqual('projet redevenu privé, pour Sam', await statusFor(sam, hiveProjectUrl), 404)
  console.log('  ok : le projet est privé, jamais « Membres »')

  // --- Tranche R11 : « Mes commentaires ». Léa commente le projet de Sam ; Sam le passe en privé :
  // Léa ne le voit plus, et son commentaire y reste, sans qu'elle puisse l'ouvrir. Elle le supprime
  // depuis ses réglages (« Mes données », « Mes commentaires »). ---
  step('Léa commente le projet de Sam ; Sam le passe en privé : Léa ne le voit plus')
  const leaRemark = 'Joli carnet, merci de l’avoir partagé.'
  await open(lea.page, `${appUrl}/projects/${samProjectId}`)
  await lea.page.getByRole('combobox', { name: 'Écrire un commentaire' }).fill(leaRemark)
  await byRole(lea.page, 'button', 'Envoyer le commentaire').click()
  await shownText(lea.page, leaRemark).waitFor()
  await waitFor(
    'commentaire de Léa enregistré',
    async () => (await readProject(sam, samProjectId)).commentCount === 1,
  )
  await open(sam.page, `${appUrl}/projects/${samProjectId}/edit`)
  await byRole(sam.page, 'radio', 'Privé').click()
  await byRole(sam.page, 'button', 'Enregistrer').last().click()
  await sam.page.waitForURL(/\/projects\/[0-9a-f-]{36}$/)
  expectEqual(
    'visibilité du projet de Sam',
    (await readProject(sam, samProjectId)).visibility,
    'private',
  )
  expectEqual(
    'projet de Sam devenu privé, pour Léa',
    await statusFor(lea, `${apiUrl}/v1/projects/${samProjectId}`),
    404,
  )
  await open(lea.page, `${appUrl}/projects/${samProjectId}`)
  await lea.page.getByText('Ce projet est introuvable').waitFor()
  console.log('  ok : le projet de Sam est introuvable pour Léa')

  step(
    'Léa supprime son commentaire depuis « Mes commentaires », sur un projet qu’elle ne voit plus',
  )
  await openSettings(lea, 'Mes données', '/settings/data')
  await byRole(lea.page, 'link', /^Mes commentaires/).click()
  await lea.page.waitForURL((url) => url.pathname === '/settings/data/comments')
  // La ligne ne nomme pas le projet : « Projet qui n'est plus visible », sans lien pour l'ouvrir.
  await lea.page.getByText('Projet qui n’est plus visible').first().waitFor()
  await shownText(lea.page, leaRemark).waitFor()
  const removeRemark = byRole(lea.page, 'button', /^Supprimer le commentaire\s*: /)
  expectEqual('commentaires de Léa, à l’écran', await removeRemark.count(), 1)
  await removeRemark.click()
  // La fenêtre de confirmation ignore les tapes de ses 600 premières ms (garde de double tape).
  const removeRemarkDialog = lea.page.getByRole('dialog')
  await removeRemarkDialog.waitFor()
  await lea.page.waitForTimeout(800)
  await byRole(removeRemarkDialog, 'button', 'Supprimer', { exact: true }).click()
  // Sa seule ligne partie, la page dit qu'il ne reste rien ; l'API ne le liste plus.
  await lea.page.getByText('Tu n’as encore écrit aucun commentaire.').waitFor()
  expectEqual('ligne supprimée, à l’écran', await removeRemark.count(), 0)
  await waitFor('liste des commentaires de Léa vidée, dans l’API', async () => {
    const { items } = await (await lea.request.get(`${apiUrl}/v1/me/comments`)).json()
    return !items.some((item) => item.body === leaRemark)
  })
  // Sam, l'auteur du projet, ne le lit plus non plus.
  expectEqual(
    'commentaires du projet de Sam',
    (await readProject(sam, samProjectId)).commentCount,
    0,
  )
  console.log('  ok : Léa a supprimé son commentaire, sur un projet qu’elle ne voit plus')

  // --- Tranche R12 (« Les projets publics ») : un projet que tout le monde peut ouvrir. Sans Caddy
  // (le parcours local n'en a pas), ni la redirection de l'ancienne adresse, ni la redirection d'un
  // membre vers le Fil, ni les métadonnées de la page ne se jouent ici : `infra/stack-test.sh` les
  // vérifie en CI. Le visiteur ouvre donc directement l'adresse par langue, `/fr/projects/<id>`, et
  // le membre ouvre `/feed`. Un visiteur est le contexte « Visiteur » : un navigateur sans cookie. ---
  step('Léa publie « Décollage ! » en « Public » et lit la phrase du bas')
  const publicTitle = 'Décollage !'
  await open(lea.page, `${appUrl}/projects/new`)
  await lea.page.getByLabel('Titre').fill(publicTitle)
  await lea.page.getByLabel('En une phrase').fill('Une fusée en carton, lancée au salon.')
  await chooseCategory(lea.page, 'Code et outils')
  await byRole(lea.page, 'radio', 'Public').click()
  // La phrase du bas dit ce que « Public » change, avant l'envoi.
  await lea.page
    .getByText(/^Tout le monde pourra le voir, même sans compte\./)
    .filter({ visible: true })
    .first()
    .waitFor()
  const publicId = await publishToFeed(lea.page)
  // L'API garde « Public » sous `web` : `public` y veut dire « Membres de Waiggle ».
  expectEqual('visibilité de « Décollage ! »', (await readProject(lea, publicId)).visibility, 'web')
  console.log('  ok : Léa a publié « Décollage ! » en « Public »')

  step(
    'Un visiteur ouvre /fr/projects/<id> : le titre, les commentaires réservés, « Compte requis », puis il signale avec une adresse',
  )
  const publicProjectUrl = `${appUrl}/fr/projects/${publicId}`
  expectEqual(
    'projet public, lu sans compte',
    await statusFor(visitor, `${apiUrl}/v1/public/projects/${publicId}`),
    200,
  )
  await open(visitor.page, publicProjectUrl)
  await byRole(visitor.page, 'heading', publicTitle).first().waitFor()
  await visitor.page
    .getByText('Les commentaires sont réservés aux membres.')
    .filter({ visible: true })
    .first()
    .waitFor()
  console.log('  ok : le visiteur lit le projet, et la phrase à la place des commentaires')
  // « Réagir » ouvre la feuille « Compte requis » : son titre suffit, sans rien envoyer.
  await byRole(visitor.page, 'button', 'Réagir').first().click()
  const accountRequired = visitor.page
    .getByText('Pour réagir, crée ton compte')
    .filter({ visible: true })
    .first()
  await accountRequired.waitFor()
  await visitor.page.keyboard.press('Escape')
  await accountRequired.waitFor({ state: 'hidden' })
  expectEqual(
    'adresse après la feuille',
    new URL(visitor.page.url()).pathname,
    `/fr/projects/${publicId}`,
  )
  console.log('  ok : « Réagir » ouvre « Compte requis », qui se referme sans quitter la page')

  // Le signalement d'un visiteur : les mêmes étapes que celui d'un membre, plus une adresse
  // facultative (celle-ci est une adresse de test).
  await byRole(visitor.page, 'link', 'Signaler ce projet').click()
  await visitor.page.waitForURL(/\/report\?/)
  await byRole(visitor.page, 'heading', 'Signaler ce projet').waitFor()
  await byRole(visitor.page, 'heading', 'Quelle partie ?').waitFor()
  await byRole(visitor.page, 'button', 'Continuer').click()
  await byRole(visitor.page, 'heading', 'Qu’est-ce qui ne va pas ?').waitFor()
  // « Continuer » puis « Envoyer » : la garde de double tape ignore les 600 premières ms.
  await visitor.page.waitForTimeout(700)
  await byRole(visitor.page, 'radio', 'Arnaque ou spam').click()
  await visitor.page.getByLabel(/^Ton adresse e.mail, facultative/).fill('visiteur@example.org')
  await byRole(visitor.page, 'button', 'Envoyer le signalement').click()
  await visitor.page
    .getByText('Merci, ton signalement a été envoyé.', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  // Avec une adresse, « Merci » promet l'e-mail de la décision.
  await visitor.page
    .getByText(/Un e.mail te dira quand il aura été traité\./)
    .filter({ visible: true })
    .first()
    .waitFor()
  await byRole(visitor.page, 'button', 'Fermer').last().click()
  console.log('  ok : le visiteur a signalé le projet, avec une adresse')

  step(
    'Louis met « Décollage ! » en vitrine : l’accueil la montre ; Léa lit la ligne dans Activité',
  )
  await open(admin.page, `${appUrl}/moderation?tab=showcase`)
  await byRole(admin.page, 'button', new RegExp(`^Mettre en avant ${publicTitle}`)).click()
  /** Les projets de la vitrine, lus sans compte (l'accueil lit la même route). */
  const showcaseIds = async () => {
    const res = await visitor.request.get(`${apiUrl}/v1/public/showcase`)
    return res.ok() ? JSON.stringify(await res.json()) : ''
  }
  await waitFor('« Décollage ! » dans la vitrine, lue sans compte', async () =>
    (await showcaseIds()).includes(publicId),
  )
  await open(visitor.page, `${appUrl}/`)
  await byRole(visitor.page, 'heading', 'Des projets à voir').waitFor()
  await byRole(visitor.page, 'link', publicTitle).click()
  await visitor.page.waitForURL((url) => url.pathname === `/fr/projects/${publicId}`)
  console.log('  ok : le visiteur voit « Décollage ! » sur l’accueil, et l’ouvre')
  await open(lea.page, `${appUrl}/notifications`)
  await byRole(lea.page, 'link', /Décollage ! est sur l.accueil de Waiggle/).waitFor()
  await byRole(lea.page, 'button', 'Retirer de l’accueil').waitFor()
  console.log(
    '  ok : Léa lit « Décollage ! est sur l’accueil de Waiggle », avec « Retirer de l’accueil »',
  )

  step('Inès arrive sur le Fil, puis voit « Décollage ! » dans « À la une » d’Explorer')
  // Inès est inscrite plus haut quand la base ou une commande sait retirer son accord ; sinon, ici.
  if (!canForgetRules) await signUp(ines, 'Ines')
  await open(ines.page, `${appUrl}/feed`)
  await ines.page
    .getByText(/^Bonjour Ines\s*!$/)
    .first()
    .waitFor()
  await open(ines.page, `${appUrl}/explore`)
  await byRole(ines.page, 'heading', 'À la une').waitFor()
  await byRole(ines.page, 'link', publicTitle).first().waitFor()
  console.log('  ok : « À la une » d’Explorer montre « Décollage ! »')

  step('Inès rend sa page publique et décoche « Ma bio » : le visiteur ne la lit plus')
  const inesBio = 'Je teste des idées de jeux de société.'
  const inesId = (await (await ines.request.get(`${apiUrl}/v1/me`)).json()).id
  await open(ines.page, `${appUrl}/settings/profile`)
  await ines.page.getByLabel('Bio', { exact: true }).fill(inesBio)
  await byRole(ines.page, 'button', 'Enregistrer').last().click()
  await ines.page.getByText('Profil enregistré.').waitFor()
  await open(ines.page, `${appUrl}/settings/public-page`)
  await byRole(ines.page, 'switch', /^Rendre ma page publique/).click()
  const bioBox = byRole(ines.page, 'checkbox', /^Ma bio/)
  await bioBox.waitFor()
  // Le témoin d'abord : la bio cochée, la page la montre à un visiteur.
  if (!(await bioBox.isChecked())) await bioBox.click()
  const publicMember = async () => {
    const res = await visitor.request.get(`${apiUrl}/v1/public/members/${inesId}`)
    return res.ok() ? await res.text() : ''
  }
  await waitFor('page publique d’Inès, avec sa bio', async () =>
    (await publicMember()).includes(inesBio),
  )
  await open(visitor.page, `${appUrl}/fr/members/${inesId}`)
  await shownText(visitor.page, inesBio).waitFor()
  console.log('  ok : bio cochée, le visiteur la lit sur la page publique d’Inès')
  await bioBox.click()
  await waitFor('bio retirée de la page publique', async () => {
    const body = await publicMember()
    return body !== '' && !body.includes(inesBio)
  })
  // L'aperçu « comme un visiteur » ne la montre pas non plus ; la page d'un visiteur non plus.
  await byRole(ines.page, 'button', 'Voir ma page comme un visiteur').click()
  await byRole(ines.page, 'link', 'Signaler ce profil').waitFor({ state: 'hidden' })
  await ines.page.getByText('Ines', { exact: true }).filter({ visible: true }).first().waitFor()
  expectEqual('bio dans l’aperçu', await ines.page.getByText(inesBio).count(), 0)
  // Un autre visiteur : l'API des pages publiques répond `private, max-age=60` (décision du plan R12),
  // si bien que le navigateur du premier visiteur garderait la page d'avant pendant une minute.
  const bioVisitor = await person('Visiteur (page d’Inès)')
  await open(bioVisitor.page, `${appUrl}/fr/members/${inesId}`)
  await bioVisitor.page
    .getByText('Ines', { exact: true })
    .filter({ visible: true })
    .first()
    .waitFor()
  await byRole(bioVisitor.page, 'link', 'Signaler ce profil').waitFor()
  expectEqual('bio sur la page du visiteur', await bioVisitor.page.getByText(inesBio).count(), 0)
  console.log('  ok : bio décochée, ni l’aperçu ni la page publique ne la montrent')

  step(
    'Léa repasse « Décollage ! » en « Membres » : le visiteur lit « Réservé aux membres », et la vitrine le perd',
  )
  await open(lea.page, `${appUrl}/projects/${publicId}/edit`)
  await byRole(lea.page, 'radio', 'Membres de Waiggle').click()
  await byRole(lea.page, 'button', 'Enregistrer').last().click()
  await lea.page.waitForURL(/\/projects\/[0-9a-f-]{36}$/)
  expectEqual(
    'visibilité, après le retour',
    (await readProject(lea, publicId)).visibility,
    'public',
  )
  await waitFor('« Décollage ! » sorti de la vitrine', async () => {
    const body = await showcaseIds()
    return body !== '' && !body.includes(publicId)
  })
  expectEqual(
    'projet repassé aux membres, lu sans compte',
    await statusFor(visitor, `${apiUrl}/v1/public/projects/${publicId}`),
    404,
  )
  // Encore un visiteur neuf, pour la même raison que plus haut (la page et la vitrine sont gardées
  // une minute par le navigateur de celui qui les a déjà ouvertes).
  const lastVisitor = await person('Visiteur (retour aux membres)')
  await open(lastVisitor.page, publicProjectUrl)
  await byRole(lastVisitor.page, 'heading', 'Réservé aux membres').waitFor()
  // L'écran « Réservé aux membres » propose « Me connecter » (texte `home.signIn`) ; « Se connecter »
  // est celui de la barre d'une page publique, absente ici : un projet repassé aux membres est
  // « introuvable » pour un visiteur, comme n'importe quelle page réservée.
  await byRole(lastVisitor.page, 'button', 'Me connecter')
    .or(byRole(lastVisitor.page, 'link', 'Me connecter'))
    .first()
    .waitFor()
  await open(lastVisitor.page, `${appUrl}/`)
  await byRole(lastVisitor.page, 'button', 'Créer un compte').waitFor()
  expectEqual(
    '« Décollage ! » sur l’accueil du visiteur',
    await byRole(lastVisitor.page, 'link', publicTitle).count(),
    0,
  )
  console.log('  ok : le projet est réservé aux membres, et il a quitté la vitrine')

  step('Léa supprime son compte : son avatar disparaît du disque')
  // R2 : depuis la rubrique « Compte », une feuille posée sur les réglages
  // (/settings/account/delete), avec le mot de passe choisi dans la rubrique « Sécurité ».
  await openSettings(lea, 'Compte', '/settings/account')
  await byRole(lea.page, 'link', 'Supprimer mon compte').click()
  await lea.page.waitForURL((url) => url.pathname === '/settings/account/delete')
  await lea.page.getByLabel('Confirme avec ton mot de passe').fill(passwordAfterChange)
  await byRole(lea.page, 'button', 'Supprimer définitivement').click()
  await lea.page.waitForURL((url) => url.pathname === '/')
  expectEqual('avatar de Léa, pour Sam', await statusFor(sam, avatarUrl), 404)
  await expectMedia('après la suppression du compte', { avatars: 0, visuals: 0 })
} catch (error) {
  // Une capture de chaque navigateur, et le texte qu'il affiche : de quoi comprendre où le
  // parcours s'est arrêté, même sans ouvrir les captures (gardées par la CI).
  for (const [who, someone] of Object.entries({
    lea,
    sam,
    malik,
    admin,
    karim,
    max,
    ines,
    visitor,
  })) {
    await someone.page.screenshot({ path: `journey-${who}.png`, fullPage: true }).catch(() => {})
    const text = await someone.page
      .locator('body')
      .innerText()
      .catch(() => '')
    console.error(`\n${who}, ${someone.page.url()} :\n${text.slice(0, 600)}`)
  }
  console.error(`\nParcours interrompu : ${error.message}`)
  problems.push(error.message)
} finally {
  await browser.close()
}

if (problems.length > 0) {
  console.error(`\nProblèmes :\n- ${[...new Set(problems)].join('\n- ')}`)
  process.exit(1)
}
console.log(
  '\nok : le parcours complet fonctionne, et chacun ne voit que ce qu’il a le droit de voir',
)
