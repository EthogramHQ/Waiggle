/// <reference types="node" />
// Règles d'écriture des tests de l'appli, vérifiées automatiquement (revue d'efficacité de R20 et
// R21, 29/11/2026). Avec React Native Testing Library 14, chaque geste (`fireEvent`, `fireEvent.press`,
// `fireEvent.changeText`…) rend une promesse : le rendu qu'il provoque ne se termine qu'une fois
// attendu. Un geste sans `await` laisse ce travail se finir pendant le test suivant, qui échoue alors
// pour une raison étrangère (« overlapping act() calls », un écran qui change trop tard). En R20,
// ces `await` manquants ont fait reprendre plusieurs tests.
// - chaque geste est attendu (`await`), ou rendu par la fonction qui l'appelle (`return`, ou le
//   corps d'une flèche : `const press = () => fireEvent.press(…)`), pour que l'appelant l'attende.
import { existsSync, readdirSync, readFileSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'

const root = join(__dirname, '..')

/** Tous les fichiers d'un dossier et de ses sous-dossiers (aucun si le dossier n'existe pas). */
const filesIn = (dir: string): string[] =>
  existsSync(dir)
    ? readdirSync(dir).flatMap((name) => {
        const path = join(dir, name)
        return statSync(path).isDirectory() ? filesIn(path) : [path]
      })
    : []

const testFiles = filesIn(join(root, 'src')).filter((file) => /\.(ts|tsx)$/.test(file))

// Un appel de geste : `fireEvent(` ou `fireEvent.<nom>(`. Les commentaires sont retirés d'abord,
// pour qu'un exemple écrit dans une explication ne compte pas.
const gesture = /\bfireEvent(\.\w+)?\(/g
const withoutComments = (source: string) =>
  source
    .replace(/\/\*[\s\S]*?\*\//g, (c) => c.replace(/[^\n]/g, ' '))
    .replace(/\/\/[^\n]*/g, (c) => ' '.repeat(c.length))

/** Les gestes ni attendus ni rendus d'un fichier, en `fichier:ligne`. */
const unawaitedGestures = (file: string): string[] => {
  const source = withoutComments(readFileSync(file, 'utf8'))
  const found: string[] = []
  for (const match of source.matchAll(gesture)) {
    // Ce qui précède le geste, blancs et retours à la ligne ignorés.
    const before = source.slice(0, match.index).trimEnd()
    if (/(\bawait|\breturn|=>)$/.test(before)) continue
    const line = source.slice(0, match.index).split('\n').length
    found.push(`${relative(root, file)}:${line}`)
  }
  return found
}

describe('test writing rules', () => {
  it('finds the test files', () => {
    expect(testFiles.length).toBeGreaterThan(100)
  })

  it('refuses an RNTL gesture that is not awaited', () => {
    expect(testFiles.flatMap(unawaitedGestures)).toEqual([])
  })
})
