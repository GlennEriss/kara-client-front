'use client'

import { useCallback, useEffect, useState, useSyncExternalStore } from 'react'

import {
  fetchMessageTemplateSettings,
  saveMessageTemplateOverrides,
  type MessageTemplateOverrides,
} from '../db/messageTemplates.db'
import { defaultTemplateBody } from '../constants/message-templates'
import { renderTemplate, type TemplateVariables } from '../utils/renderTemplate'
import { messageLinkVariables, type MessageTemplateUrls } from '../utils/message-template-links'

/**
 * Petit store global des modèles personnalisés.
 *
 * Volontairement indépendant de react-query : ce hook est consommé par des
 * composants feuilles (carte d'anniversaire, bouton de rappel) qui ne doivent
 * pas exiger un QueryClientProvider pour rendre un simple bouton.
 */
type State = {
  overrides: MessageTemplateOverrides
  urls: MessageTemplateUrls
  status: 'idle' | 'loading' | 'ready' | 'error'
  /** Code Firestore de l'échec ('permission-denied', 'unavailable', ...). */
  errorCode?: string
}

let state: State = { overrides: {}, urls: {}, status: 'idle' }
let inflight: Promise<void> | null = null
const listeners = new Set<() => void>()

function setState(next: State) {
  state = next
  listeners.forEach((listener) => listener())
}

function subscribe(listener: () => void) {
  listeners.add(listener)
  return () => {
    listeners.delete(listener)
  }
}

function getSnapshot(): State {
  return state
}

/** Snapshot serveur : aucun modèle chargé, les textes par défaut s'appliquent. */
const SERVER_STATE: State = { overrides: {}, urls: {}, status: 'idle' }
function getServerSnapshot(): State {
  return SERVER_STATE
}

/** Charge les modèles une seule fois ; les appels concurrents partagent la promesse. */
function loadOverrides(force = false): Promise<void> {
  if (!force && (state.status === 'ready' || state.status === 'loading')) {
    return inflight ?? Promise.resolve()
  }
  setState({ ...state, status: 'loading' })
  inflight = fetchMessageTemplateSettings()
    .then(({ overrides, urls }) => {
      setState({ overrides, urls, status: 'ready' })
    })
    .catch((error: unknown) => {
      console.error('[messageTemplates] chargement impossible', error)
      const code =
        error && typeof error === 'object' && 'code' in error
          ? String((error as { code: unknown }).code)
          : undefined
      // On reste sur les textes par défaut plutôt que de bloquer un envoi.
      setState({ overrides: {}, urls: {}, status: 'error', errorCode: code })
    })
    .finally(() => {
      inflight = null
    })
  return inflight
}

/** Réinitialise le cache — utile dans les tests. */
export function resetMessageTemplatesCache() {
  state = { overrides: {}, urls: {}, status: 'idle' }
  inflight = null
  listeners.forEach((listener) => listener())
}

/** Corps personnalisés enregistrés (vide tant qu'aucun modèle n'a été modifié). */
export function useMessageTemplateOverrides() {
  const snapshot = useSyncExternalStore(subscribe, getSnapshot, getServerSnapshot)

  useEffect(() => {
    void loadOverrides()
  }, [])

  return {
    data: snapshot.overrides,
    urls: snapshot.urls,
    isLoading: snapshot.status === 'idle' || snapshot.status === 'loading',
    isError: snapshot.status === 'error',
    errorCode: snapshot.errorCode,
    refetch: () => loadOverrides(true),
  }
}

export function useSaveMessageTemplates() {
  const [isPending, setIsPending] = useState(false)

  const save = useCallback(
    async (
      overrides: MessageTemplateOverrides,
      adminId?: string,
      urls: MessageTemplateUrls = state.urls,
      changedKeys: readonly string[] = [...new Set([...Object.keys(overrides), ...Object.keys(urls)])],
    ) => {
      setIsPending(true)
      try {
        await saveMessageTemplateOverrides(overrides, adminId, urls, changedKeys)
        // Seules les clés enregistrées changent : les autres gardent l'état connu.
        const nextOverrides = { ...state.overrides }
        const nextUrls = { ...state.urls }
        for (const key of changedKeys) {
          if (overrides[key]?.trim()) nextOverrides[key] = overrides[key].trim()
          else delete nextOverrides[key]
          if (urls[key]?.trim()) nextUrls[key] = urls[key].trim()
          else delete nextUrls[key]
        }
        setState({ overrides: nextOverrides, urls: nextUrls, status: 'ready' })
      } finally {
        setIsPending(false)
      }
    },
    []
  )

  return { save, isPending }
}

/**
 * Rend un message à partir de sa clé de modèle.
 *
 * `render` reste utilisable pendant le chargement : il retombe alors sur le
 * texte par défaut, ce qui évite de désactiver les boutons d'envoi.
 */
export function useRenderMessageTemplate() {
  const { data: overrides, urls } = useMessageTemplateOverrides()

  return useCallback(
    (key: string, variables: TemplateVariables = {}) => {
      const body = overrides?.[key]?.trim() || defaultTemplateBody(key)
      return renderTemplate(body, messageLinkVariables(variables, urls[key]))
    },
    [overrides, urls]
  )
}
