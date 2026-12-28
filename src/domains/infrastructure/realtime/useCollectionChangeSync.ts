'use client'

import { db, doc, onSnapshot } from '@/firebase/firestore'
import { useQueryClient, type QueryKey } from '@tanstack/react-query'
import { useEffect, useRef } from 'react'

/** Document touché par une fonction serveur à chaque écriture de la collection. */
export const SYNC_MARKERS_COLLECTION = 'syncMarkers'

/**
 * Suivi multi-admin : quand une des collections change (écran, app mobile,
 * fonction ou tâche planifiée, suppressions comprises), les requêtes données
 * sont rafraîchies. On écoute un seul document par collection
 * (`syncMarkers/{collection}`) et non la collection entière, qui relisait
 * tous ses documents à chaque ouverture de page.
 */
export function useCollectionChangeSync(
  collections: readonly string[],
  queryKeys: readonly QueryKey[],
  enabled = true,
) {
  const queryClient = useQueryClient()
  const keysRef = useRef(queryKeys)
  keysRef.current = queryKeys
  const watched = collections.join('|')

  useEffect(() => {
    if (!enabled || !watched) return
    let timer: ReturnType<typeof setTimeout> | null = null
    const refresh = () => {
      if (timer) clearTimeout(timer)
      // Une rafale d'écritures ne relance les requêtes qu'une fois.
      timer = setTimeout(() => {
        for (const queryKey of keysRef.current) void queryClient.invalidateQueries({ queryKey })
      }, 250)
    }

    const unsubscribes = watched.split('|').map((name) => {
      // Le premier instantané décrit l'état à l'ouverture : rien à rafraîchir.
      let first = true
      return onSnapshot(
        doc(db, SYNC_MARKERS_COLLECTION, name),
        (snapshot) => {
          if (first || snapshot.metadata.hasPendingWrites) {
            first = false
            return
          }
          refresh()
        },
        (error) => console.error(`[useCollectionChangeSync] ${name} :`, error),
      )
    })

    return () => {
      unsubscribes.forEach((unsubscribe) => unsubscribe())
      if (timer) clearTimeout(timer)
    }
  }, [enabled, watched, queryClient])
}
