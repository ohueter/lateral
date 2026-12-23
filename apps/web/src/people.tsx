import { useEffect, useState } from "react"
import type { Awareness } from "y-protocols/awareness"
import { PEOPLE_BADGES } from "@lateral/config/web"
import { useMediaQuery } from "@lateral/editor/hooks/use-media-query"
import { SMALL_SCREEN } from "@lateral/editor/ui/breakpoints"
import { COLORS, type Identity, initials } from "@lateral/web/identity"
import { Popover } from "@lateral/web/popover"

interface Person {
  clientId: number
  name: string
  color: string
}

const samePeople = (a: readonly Person[], b: readonly Person[]) =>
  a.length === b.length &&
  a.every((person, i) => {
    const other = b[i]
    return person.clientId === other.clientId && person.name === other.name && person.color === other.color
  })

/** Everyone with the document open right now, this person first. */
function usePeople(awareness: Awareness): Person[] {
  const [people, setPeople] = useState<Person[]>([])
  useEffect(() => {
    const read = () => {
      const list: Person[] = []
      awareness.getStates().forEach((state, clientId) => {
        const user = state.user as Partial<Identity> | undefined
        if (!user?.name) return
        list.push({ clientId, name: user.name, color: user.color ?? COLORS[0] })
      })
      list.sort((a, b) => Number(b.clientId === awareness.clientID) - Number(a.clientId === awareness.clientID))
      // Every key someone presses moves their cursor and comes by here too.
      // The list only changes when people or their names and colours do.
      setPeople((shown) => (samePeople(shown, list) ? shown : list))
    }
    read()
    awareness.on("change", read)
    return () => awareness.off("change", read)
  }, [awareness])
  return people
}

function Badge({ person }: { person: Pick<Person, "name" | "color"> }) {
  return (
    <span className="lateral-badge" style={{ backgroundColor: person.color }} aria-hidden="true">
      {initials(person.name)}
    </span>
  )
}

interface PeopleProps {
  awareness: Awareness
  identity: Identity
  onIdentity: (identity: Identity) => void
}

/**
 * How many of the others get a badge of their own where there is room for
 * `room` badges. If not all fit, the last one is a number for the rest.
 */
export const shownBadges = (others: number, room: number) => (others <= room ? others : room - 1)

/**
 * Who is there, as round badges that overlap a little. One's own badge opens a panel to change
 * one's name and colour.
 */
export function People({ awareness, identity, onIdentity }: PeopleProps) {
  const people = usePeople(awareness)
  const others = people.filter((person) => person.clientId !== awareness.clientID)
  const small = useMediaQuery(SMALL_SCREEN)
  const shown = shownBadges(others.length, small ? PEOPLE_BADGES.small : PEOPLE_BADGES.large)
  const rest = others.slice(shown)
  const [name, setName] = useState(identity.name)

  return (
    <div className="lateral-people">
      {others.slice(0, shown).map((person) => (
        <span key={person.clientId} title={person.name}>
          <Badge person={person} />
        </span>
      ))}
      {rest.length > 0 && (
        <span className="lateral-badge is-rest" title={rest.map((person) => person.name).join(", ")}>
          +{rest.length}
        </span>
      )}
      <Popover
        label={<Badge person={identity} />}
        title={`You: ${identity.name}`}
        buttonClassName="lateral-badge-button"
      >
        {() => (
          <form
            className="flex w-64 flex-col gap-3"
            onSubmit={(event) => {
              event.preventDefault()
              if (name.trim()) onIdentity({ ...identity, name: name.trim() })
            }}
          >
            <label className="flex flex-col gap-1 text-sm">
              Your name, as others see it
              <input
                className="lateral-input"
                value={name}
                maxLength={40}
                onChange={(event) => setName(event.target.value)}
                onBlur={() => name.trim() && onIdentity({ ...identity, name: name.trim() })}
              />
            </label>
            <div className="flex flex-wrap gap-1.5" role="radiogroup" aria-label="Your colour">
              {COLORS.map((color) => (
                <button
                  key={color}
                  type="button"
                  role="radio"
                  aria-checked={color === identity.color}
                  aria-label={color}
                  className="lateral-swatch"
                  style={{ backgroundColor: color }}
                  onClick={() => onIdentity({ ...identity, color })}
                />
              ))}
            </div>
            <p className="text-xs opacity-70">
              {others.length === 0
                ? "Nobody else has this document open."
                : `Also here: ${others.map((person) => person.name).join(", ")}.`}
            </p>
          </form>
        )}
      </Popover>
    </div>
  )
}
