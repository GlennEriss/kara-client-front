/**
 * Ouvre un document dont l'URL n'est connue qu'après un appel réseau.
 *
 * Safari (iOS surtout) bloque sans prévenir un `window.open` qui n'est pas
 * appelé directement dans le geste de l'utilisateur : après un `await` Firestore,
 * le clic « ne fait rien ». On ouvre donc un onglet vide tout de suite, dans le
 * clic, puis on y charge le document une fois l'URL obtenue.
 *
 * À appeler AVANT le premier `await` du gestionnaire de clic.
 */

/** Événement écouté par `useFileAccessAudit` : la navigation d'un onglet déjà
 * ouvert ne passe pas par `window.open`, qui sert d'ordinaire au journal. */
export const DOCUMENT_OPENED_EVENT = 'kara:document-opened'

export interface PendingWindow {
  /** Charge l'URL dans l'onglet ouvert, ou en ouvre un si le navigateur l'a refusé. */
  navigate: (url: string) => void
  /** Ferme l'onglet vide (URL introuvable, erreur). */
  close: () => void
}

export function openPendingWindow(): PendingWindow {
  const pending = typeof window !== 'undefined' ? window.open('about:blank', '_blank') : null
  if (pending) {
    try {
      // Équivalent de `noopener` : l'onglet ouvert ne peut pas agir sur l'admin.
      pending.opener = null
    } catch {
      /* certains navigateurs refusent l'affectation */
    }
  }

  return {
    navigate(url) {
      if (pending && !pending.closed) {
        pending.location.href = url
        window.dispatchEvent(new CustomEvent(DOCUMENT_OPENED_EVENT, { detail: { url } }))
        return
      }
      window.open(url, '_blank', 'noopener,noreferrer')
    },
    close() {
      if (pending && !pending.closed) pending.close()
    },
  }
}
