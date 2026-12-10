import type { DiffNote } from '../../store/changes-store';
import { useChangesStore } from '../../store/changes-store';
import { NoteCard } from '../diff/NoteCard';

export interface ChangeNotesProps {
  scope: string;
  notes: DiffNote[];
  agentName?: string;
}

/** Review notes on one line of the Changes diff. */
export function ChangeNotes({ scope, notes, agentName }: ChangeNotesProps) {
  const deleteNote = useChangesStore((s) => s.deleteNote);
  const sendNote = useChangesStore((s) => s.sendNote);
  return (
    <>
      {notes.map((note) => (
        <NoteCard
          key={note.id}
          note={note}
          agentName={agentName}
          sent={note.sentToAgent}
          onSend={note.author.kind === 'human' ? () => sendNote(scope, note.id) : undefined}
          onDelete={() => deleteNote(scope, note.id)}
        />
      ))}
    </>
  );
}
