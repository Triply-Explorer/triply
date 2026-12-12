import type { Destination } from '../types.ts'
import DestinationCard from './DestinationCard.tsx'

interface DestinationListProps {
  destinations: Destination[]
  selectedDestinationId: string | null
  onSelectDestination: (id: string) => void
}

function DestinationList({
  destinations,
  selectedDestinationId,
  onSelectDestination,
}: DestinationListProps) {
  return (
    // auto-fill creates as many 16rem+ columns as fit the available width.
    <ul className="grid grid-cols-[repeat(auto-fill,minmax(min(16rem,100%),1fr))] gap-4">
      {destinations.map((destination) => (
        <li key={destination.id}>
          <DestinationCard
            destination={destination}
            isSelected={destination.id === selectedDestinationId}
            onSelect={() => onSelectDestination(destination.id)}
          />
        </li>
      ))}
    </ul>
  )
}

export default DestinationList
