/**
 * Dates « calendrier » au Gabon (UTC+1, sans heure d'été).
 *
 * `date.toISOString().slice(0, 10)` donne la date en UTC : entre minuit et 1 h
 * au Gabon, c'est encore la veille. Ces fonctions donnent la date vue au Gabon,
 * que le code tourne dans le navigateur ou sur le serveur (en UTC).
 */
export const GABON_TIME_ZONE = 'Africa/Libreville'

const dayFormatter = new Intl.DateTimeFormat('en-CA', {
  timeZone: GABON_TIME_ZONE,
  year: 'numeric',
  month: '2-digit',
  day: '2-digit',
})

/** `yyyy-MM-dd` de l'instant donné (maintenant par défaut), au Gabon. */
export function gabonDateISO(date: Date = new Date()): string {
  return dayFormatter.format(date)
}
