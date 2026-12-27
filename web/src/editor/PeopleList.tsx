import type { Person, PresenceState, RoomClient } from '@collab/shared';
import { useEffect, useState } from 'react';
import { useUser } from '../auth/AuthContext.tsx';

interface PeopleListProps {
  client: RoomClient;
  myColor: string;
}

/** Everybody who has the room open now. Each name has the colour of its cursor. */
export function PeopleList({ client, myColor }: PeopleListProps) {
  const me = useUser();
  const [others, setOthers] = useState<Person[]>([]);

  useEffect(() => {
    const update = () => setOthers(findOthers(client, me.id));
    update();
    client.awareness.on('change', update);
    return () => client.awareness.off('change', update);
  }, [client, me.id]);

  return (
    <ul className="people-here" aria-label="People in this room">
      <li style={{ borderColor: myColor }}>You</li>
      {others.map((person) => (
        <li key={person.id} style={{ borderColor: person.color }}>
          {person.name}
        </li>
      ))}
    </ul>
  );
}

/** One entry per person, even if somebody has the room open in several tabs. */
function findOthers(client: RoomClient, myId: string): Person[] {
  const people = new Map<string, Person>();
  for (const { user } of client.awareness.getStates().values() as Iterable<PresenceState>) {
    if (user && user.id !== myId) {
      people.set(user.id, user);
    }
  }
  return [...people.values()].sort((a, b) => a.name.localeCompare(b.name));
}
