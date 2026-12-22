import { Search } from 'lucide-react'
import { Input } from '@/components/ui/input'

type CalendarPerson = { name: string; matricule?: string | null; phone?: string | null }

function normalize(value: string) {
  return value.normalize('NFD').replace(/\p{M}/gu, '').toLowerCase()
}

export function calendarPersonMatcher(query: string) {
  const words = normalize(query.trim()).split(/\s+/).filter(Boolean)
  const phoneDigits = /^[\d\s()+.-]+$/.test(query) ? query.replace(/\D/g, '') : ''
  return ({ name, matricule, phone }: CalendarPerson) => {
    const identity = normalize(`${name} ${matricule ?? ''}`)
    return words.every(word => identity.includes(word)) ||
      (!!phoneDigits && !!phone?.replace(/\D/g, '').includes(phoneDigits))
  }
}

export const NO_CALENDAR_PERSON_FOUND = 'Aucune personne ne correspond à la recherche.'

export function CalendarPersonSearch({ label, value, onChange }: {
  label: string
  value: string
  onChange: (value: string) => void
}) {
  return (
    <div className="relative w-full sm:max-w-xs">
      <Search aria-hidden="true" className="pointer-events-none absolute left-3 top-1/2 size-4 -translate-y-1/2 text-gray-500" />
      <Input
        type="search"
        aria-label={label}
        placeholder="Nom, matricule ou téléphone"
        value={value}
        onChange={event => onChange(event.target.value)}
        className="pl-9"
      />
    </div>
  )
}
