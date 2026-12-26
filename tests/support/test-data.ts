/**
 * Marquage des données créées par les tests sur la base de dev, qui est
 * partagée : tout ce qu'un test crée porte TEST_MARKER pour être retrouvé et
 * supprimé, et un test ne modifie jamais une donnée qu'il n'a pas créée.
 *
 * Lettres et tirets seulement : les formulaires refusent chiffres et « _ » dans
 * les noms.
 */
export const TEST_MARKER = 'TEST-AUTO'

/** Identifiant de la série de tests en cours, pour distinguer deux lancements. */
export const TEST_RUN_ID = new Date().toISOString().replace(/\D/g, '').slice(0, 14)

/** Nom repérable d'une donnée de test, par exemple « TEST-AUTO Placement ». */
export function testName(name: string): string {
  return `${TEST_MARKER} ${name}`
}

export function isTestName(value: unknown): boolean {
  return typeof value === 'string' && value.includes(TEST_MARKER)
}
