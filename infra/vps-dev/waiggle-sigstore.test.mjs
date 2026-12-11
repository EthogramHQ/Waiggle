// Tests of waiggle-sigstore, the daily refresh of Sigstore's keys on vps-dev (infra/vps-dev/contrat.md,
// A12), run by `node --test infra/vps-dev/*.test.mjs …` in the CI (A9).
// Since early December 2026 Google, which hosts Sigstore's usual copy of its keys, answers 403 to
// vps-dev: waiggle-deployer could no longer check any attestation. Decision of 11/12/2026: root
// rebuilds the keys file each day from GitHub's copy (sigstore.github.io/root-signing), starting
// from a root pinned in this repository, and waiggle-deployer reads only that file.
// The bench (infra/faux-programmes.mjs) fakes systemd-run (gh's output comes from the test), stat,
// id, curl and chown; jq, chmod, mv and rm stay the real programs. Linux only.
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import {
  chmodSync,
  existsSync,
  mkdirSync,
  readFileSync,
  rmSync,
  statSync,
  utimesSync,
  writeFileSync,
} from 'node:fs'
import { dirname, join } from 'node:path'
import { afterEach, describe, it } from 'node:test'
import {
  argumentsSystemdRunSigstore,
  CLES_DE_TEST,
  creerBanc,
  decouper,
  linux,
  MIROIR_SIGSTORE,
  racineDuDepot,
  raisonDuSaut,
  SECRETS,
  TYPE_CLES,
  valeursDuBloc,
} from '../faux-programmes.mjs'

const SIGSTORE = 'infra/vps-dev/waiggle-sigstore'
const RACINE_EPINGLEE = 'infra/vps-dev/sigstore-root.json'

/** The keys already in place before a run: a valid file, different from what gh will build. */
const ANCIENNES = `${JSON.stringify({
  mediaType: TYPE_CLES,
  tlogs: [{ baseUrl: 'https://ancien-rekor.example.invalid' }],
  certificateAuthorities: [{ uri: 'https://ancien-fulcio.example.invalid' }],
})}\n`

const bancs = []
afterEach(() => {
  while (bancs.length) bancs.pop().fermer()
})

const ecrire = (chemin, contenu, mode) => {
  mkdirSync(dirname(chemin), { recursive: true })
  writeFileSync(chemin, contenu)
  chmodSync(chemin, mode)
}

const maintenant = () => Math.floor(Date.now() / 1000)
const vieillir = (chemin, jours) => {
  const t = maintenant() - jours * 86400
  utimesSync(chemin, t, t)
}

function preparer() {
  const banc = creerBanc(SIGSTORE, { enPlus: ['chown'] })
  bancs.push(banc)
  const c = banc.chemins
  ecrire(c.NTFY, `url = "https://ntfy.example.invalid/${SECRETS.sujet}"\n`, 0o600)
  ecrire(c.RACINE_SIGSTORE, readFileSync(join(racineDuDepot, RACINE_EPINGLEE)), 0o644)
  chmodSync(dirname(c.RACINE_SIGSTORE), 0o755)
  ecrire(c.CLES_SIGSTORE, ANCIENNES, 0o644)
  mkdirSync(c.ETAT, { recursive: true, mode: 0o700 })
  return { banc, c }
}

const lancer = (banc, args = []) => banc.lancer(args, { env: { PATH: '/usr/bin:/bin' } })
const notifications = (banc) => banc.appels('curl').map((a) => a.texte.trim())
const lire = (chemin) => (existsSync(chemin) ? readFileSync(chemin, 'utf8') : null)

describe('waiggle-sigstore', { skip: !linux && raisonDuSaut }, () => {
  it("replaces the keys file with what gh builds from the pinned root and GitHub's copy of Sigstore, once checked, as root's file in mode 0644", async () => {
    const { banc, c } = preparer()
    const r = await lancer(banc)
    assert.equal(r.code, 0, r.stderr)
    assert.deepEqual(banc.refuses(), [], 'every call follows the contract')
    assert.equal(lire(c.CLES_SIGSTORE), CLES_DE_TEST)
    assert.equal(statSync(c.CLES_SIGSTORE).mode & 0o777, 0o644)
    const chown = banc.appels('chown').find((x) => x.args.at(-1) === `${c.CLES_SIGSTORE}.nouveau`)
    assert.deepEqual(
      chown?.args,
      ['root:root', '--', `${c.CLES_SIGSTORE}.nouveau`],
      'chown root:root before the file takes its place',
    )
    assert.equal(existsSync(`${c.CLES_SIGSTORE}.nouveau`), false, 'nothing left behind')
    assert.deepEqual(notifications(banc), [], 'a refresh that works sends nothing')
  })

  it("runs gh as a transient user without /home, from the pinned root and GitHub's copy of Sigstore, never Google's", async () => {
    const { banc, c } = preparer()
    assert.equal((await lancer(banc)).code, 0)
    assert.deepEqual(
      banc.appels('systemd-run').map((x) => x.args),
      [argumentsSystemdRunSigstore(c)],
    )
    const installe = valeursDuBloc(decouper(banc.source).bloc)
    assert.equal(installe.MIROIR, MIROIR_SIGSTORE)
    assert.equal(installe.RACINE_SIGSTORE, '/etc/waiggle-deploy/sigstore-root.json')
    assert.equal(installe.CLES_SIGSTORE, '/etc/waiggle-deploy/trusted_root.jsonl')
    assert.doesNotMatch(banc.source, /tuf-repo-cdn|googleapis/)
  })

  it('keeps the old keys file when gh fails or builds something that is not a trusted root of Sigstore', async () => {
    const cas = [
      ['gh fails', { code: 1, sortie: '' }],
      ['empty output', { sortie: '' }],
      ['not JSON', { sortie: 'Failed to verify the TUF repository\n' }],
      ['another type', { sortie: `${JSON.stringify({ mediaType: 'autre', tlogs: [1] })}\n` }],
      [
        'no transparency log',
        {
          sortie: `${JSON.stringify({ mediaType: TYPE_CLES, tlogs: [], certificateAuthorities: [{}] })}\n`,
        },
      ],
      [
        'no certificate authority',
        { sortie: `${JSON.stringify({ mediaType: TYPE_CLES, tlogs: [{}] })}\n` },
      ],
      ['a second line that is not a trusted root', { sortie: `${CLES_DE_TEST}[]\n` }],
    ]
    for (const [quoi, sigstore] of cas) {
      const { banc, c } = preparer()
      banc.configurer({ sigstore })
      const r = await lancer(banc)
      assert.notEqual(r.code, 0, quoi)
      assert.deepEqual(banc.refuses(), [], quoi)
      assert.equal(lire(c.CLES_SIGSTORE), ANCIENNES, `${quoi}: the old file stays`)
      assert.equal(existsSync(`${c.CLES_SIGSTORE}.nouveau`), false, `${quoi}: nothing left behind`)
    }
  })

  it('does not alert while the keys file is less than three days old', async () => {
    const { banc, c } = preparer()
    vieillir(c.CLES_SIGSTORE, 2)
    banc.configurer({ sigstore: { code: 1, sortie: '' } })
    assert.notEqual((await lancer(banc)).code, 0)
    assert.deepEqual(notifications(banc), [])
  })

  it('alerts at most once a day after three days without a refresh, and when the keys file is missing', async () => {
    const { banc, c } = preparer()
    vieillir(c.CLES_SIGSTORE, 4)
    banc.configurer({ sigstore: { code: 1, sortie: '' } })
    await lancer(banc)
    await lancer(banc)
    assert.deepEqual(notifications(banc), [
      "clés de Sigstore pas rafraîchies depuis 4 jours ; le déploiement s'arrêtera à 14 jours",
    ])
    assert.equal(banc.appels('curl')[0].args[6], 'Title: waiggle-sigstore')
    // A day later, one more.
    writeFileSync(join(c.ETAT, 'sigstore-derniere-alerte'), `${maintenant() - 86401}\n`)
    await lancer(banc)
    assert.equal(notifications(banc).length, 2)

    const b = preparer()
    rmSync(b.c.CLES_SIGSTORE)
    b.banc.configurer({ sigstore: { code: 1, sortie: '' } })
    await lancer(b.banc)
    assert.deepEqual(notifications(b.banc), [
      'clés de Sigstore absentes : aucun déploiement possible',
    ])
  })

  it('refuses to run when the user id is not 0, or with an argument, and changes nothing', async () => {
    for (const [quoi, uid, args] of [
      ['not root', 1000, []],
      ['an argument', 0, ['--force']],
    ]) {
      const { banc, c } = preparer()
      banc.configurer({ uid })
      const r = await lancer(banc, args)
      assert.equal(r.code, 2, quoi)
      assert.match(r.stderr, /^waiggle-sigstore : /m, quoi)
      assert.deepEqual(banc.appels('systemd-run'), [], quoi)
      assert.equal(lire(c.CLES_SIGSTORE), ANCIENNES, quoi)
    }
  })

  it('differs from the installed script only in the block of paths, calls no program by its bare name, and never puts the ntfy topic on a command line', async () => {
    const { banc, c } = preparer()
    const source = decouper(banc.source)
    const copie = decouper(banc.texteCopie)
    assert.deepEqual(copie.avant, source.avant)
    assert.deepEqual(copie.apres, source.apres)
    const nu =
      /(^|[;&|({]\s*|\$\(\s*|\b(then|do|else|if|while|until|!)\s+)(gh|curl|systemd-run|id|stat|jq|chown|chmod|mv|rm|date|cat|sudo)(\s|$)/
    for (const l of [...source.avant, ...source.apres].filter((x) => !/^\s*#/.test(x)))
      assert.doesNotMatch(l, nu, l)
    vieillir(c.CLES_SIGSTORE, 5)
    banc.configurer({ sigstore: { code: 1, sortie: '' } })
    await lancer(banc)
    for (const appel of banc.appels())
      assert.equal(JSON.stringify(appel.args).includes(SECRETS.sujet), false, appel.prog)
  })

  it('pins Sigstore root 16, exactly as sigstore/root-signing publishes it', () => {
    const octets = readFileSync(join(racineDuDepot, RACINE_EPINGLEE))
    assert.equal(
      createHash('sha256').update(octets).digest('hex'),
      '27aea7e372aa7864065174f0661784fcf8b0e28b1dbfebeada31a0f1fb19167f',
    )
    const { signed } = JSON.parse(octets.toString('utf8'))
    assert.equal(signed._type, 'root')
    assert.equal(signed.version, 16)
  })
})
