'use client'

import { useCallback, useSyncExternalStore } from 'react'

/**
 * Affichage des explications de termes (cartes, onglets, totaux), comme le
 * bilan financier. Une seule préférence pour toutes les sections, retenue sur
 * ce navigateur : affichée par défaut, chacun peut la masquer.
 */
const STORAGE_KEY = 'kara.admin.termExplanations'
const listeners = new Set<() => void>()
/** Dernier choix de la session, si le stockage du navigateur est refusé. */
let memory: boolean | null = null

function read(): boolean {
  try {
    return window.localStorage.getItem(STORAGE_KEY) !== 'off'
  } catch {
    return true
  }
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  const onStorage = (event: StorageEvent) => {
    if (event.key !== STORAGE_KEY) return
    // Choix fait dans un autre onglet : le stockage redevient la référence.
    memory = null
    listener()
  }
  window.addEventListener('storage', onStorage)
  return () => {
    listeners.delete(listener)
    window.removeEventListener('storage', onStorage)
  }
}

export function setTermExplanations(visible: boolean) {
  try {
    window.localStorage.setItem(STORAGE_KEY, visible ? 'on' : 'off')
  } catch {
    // Stockage indisponible (navigation privée stricte) : le choix vaut pour la session.
  }
  memory = visible
  listeners.forEach((listener) => listener())
}

export function useTermExplanations(): [boolean, (visible: boolean) => void] {
  const visible = useSyncExternalStore(
    subscribe,
    () => memory ?? read(),
    () => true,
  )
  const update = useCallback((next: boolean) => setTermExplanations(next), [])
  return [visible, update]
}
