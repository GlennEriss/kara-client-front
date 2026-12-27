import { describe, expect, it, vi } from 'vitest'
import type { Firestore } from 'firebase/firestore'
import { createIfMissing, createWithFreeId } from '../createWithFreeId'

/** SDK factice : `taken` liste les identifiants déjà présents. */
function fakeSdk(taken: string[]) {
  const written: Array<{ id: string; data: unknown }> = []
  const sdk = {
    doc: vi.fn((_db: unknown, _collection: string, id: string) => ({ id }) as never),
    runTransaction: vi.fn(async (_db: unknown, update: (t: never) => Promise<unknown>) =>
      update({
        get: async (ref: { id: string }) => ({ exists: () => taken.includes(ref.id) }),
        set: (ref: { id: string }, data: unknown) => written.push({ id: ref.id, data }),
      } as never),
    ),
  }
  return { sdk: sdk as never, written }
}

const db = {} as Firestore

describe('createWithFreeId', () => {
  it('garde l’identifiant prévu quand il est libre', async () => {
    const { sdk, written } = fakeSdk([])
    await expect(createWithFreeId(sdk, db, 'placementDemands', 'MK_DEMANDE_PL_0001_261226_1652', { a: 1 })).resolves.toBe('MK_DEMANDE_PL_0001_261226_1652')
    expect(written).toEqual([{ id: 'MK_DEMANDE_PL_0001_261226_1652', data: { a: 1 } }])
  })

  it('ne remplace jamais un dossier créé la même minute : suffixe _2, _3…', async () => {
    const { sdk, written } = fakeSdk(['MK_BF_0001_261226_1652', 'MK_BF_0001_261226_1652_2'])
    await expect(createWithFreeId(sdk, db, 'placements', 'MK_BF_0001_261226_1652', { a: 2 })).resolves.toBe('MK_BF_0001_261226_1652_3')
    expect(written.map((w) => w.id)).toEqual(['MK_BF_0001_261226_1652_3'])
  })

  it('abandonne après le nombre d’essais prévu', async () => {
    const { sdk, written } = fakeSdk(['X', 'X_2'])
    await expect(createWithFreeId(sdk, db, 'placements', 'X', {}, 2)).rejects.toThrow('Aucun identifiant libre pour X')
    expect(written).toEqual([])
  })

  it('recopie l’identifiant retenu dans les champs quand data est une fonction', async () => {
    const { sdk, written } = fakeSdk(['MK_CI_CONTRACT_X'])
    await expect(createWithFreeId(sdk, db, 'contractsCI', 'MK_CI_CONTRACT_X', (id) => ({ id, a: 3 }))).resolves.toBe('MK_CI_CONTRACT_X_2')
    expect(written).toEqual([{ id: 'MK_CI_CONTRACT_X_2', data: { id: 'MK_CI_CONTRACT_X_2', a: 3 } }])
  })
})

describe('createIfMissing', () => {
  it('crée le document absent', async () => {
    const { sdk, written } = fakeSdk([])
    await expect(createIfMissing(sdk, db, 'contractsCI/C1/payments', 'month-0', { a: 1 })).resolves.toBe(true)
    expect(written).toEqual([{ id: 'month-0', data: { a: 1 } }])
  })

  it('laisse intact un document déjà créé', async () => {
    const { sdk, written } = fakeSdk(['month-0'])
    await expect(createIfMissing(sdk, db, 'contractsCI/C1/payments', 'month-0', { a: 2 })).resolves.toBe(false)
    expect(written).toEqual([])
  })
})
