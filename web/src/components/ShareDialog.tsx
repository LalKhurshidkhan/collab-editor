import type { CreatedInvite, Invite, InviteRole, Member } from '@collab/shared';
import { useEffect, useRef, useState } from 'react';
import { api, errorMessage } from '../api.ts';
import { useFetch } from '../useFetch.ts';
import { useSubmit } from '../useSubmit.ts';

interface ShareDialogProps {
  roomId: string;
  onClose: () => void;
}

/** Where the owner creates invite links and manages people. */
export function ShareDialog({ roomId, onClose }: ShareDialogProps) {
  const dialog = useRef<HTMLDialogElement>(null);
  const members = useFetch<Member[]>(`/rooms/${roomId}/members`);
  const invites = useFetch<Invite[]>(`/rooms/${roomId}/invites`);
  const [error, setError] = useState<string | null>(null);

  // showModal is what makes the browser trap the keyboard focus inside the dialog.
  useEffect(() => dialog.current?.showModal(), []);

  async function change(action: Promise<unknown>): Promise<void> {
    try {
      await action;
      setError(null);
    } catch (problem) {
      setError(errorMessage(problem));
    }
    await Promise.all([members.reload(), invites.reload()]);
  }

  return (
    <dialog ref={dialog} className="dialog" aria-labelledby="share-title" onClose={onClose}>
      <header className="dialog-header">
        <h2 id="share-title">Share this room</h2>
        <button type="button" onClick={onClose}>
          Close
        </button>
      </header>
      <CreateInvite roomId={roomId} onCreated={invites.reload} />
      {error && <p role="alert">{error}</p>}
      {invites.data && invites.data.length > 0 && (
        <InviteList
          invites={invites.data}
          onTurnOff={(id) => change(api('DELETE', `/rooms/${roomId}/invites/${id}`))}
        />
      )}
      {members.data && (
        <MemberList
          members={members.data}
          onChangeRole={(id, role) =>
            change(api('PATCH', `/rooms/${roomId}/members/${id}`, { role }))
          }
          onRemove={(id) => change(api('DELETE', `/rooms/${roomId}/members/${id}`))}
        />
      )}
    </dialog>
  );
}

function CreateInvite({ roomId, onCreated }: { roomId: string; onCreated: () => Promise<void> }) {
  const [link, setLink] = useState<string | null>(null);
  const [isCopied, setIsCopied] = useState(false);
  const { onSubmit, error, isBusy } = useSubmit(async (form) => {
    const invite = await api<CreatedInvite>(
      'POST',
      `/rooms/${roomId}/invites`,
      Object.fromEntries(form),
    );
    setLink(`${window.location.origin}/join#${invite.token}`);
    setIsCopied(false);
    await onCreated();
  });

  async function copy(): Promise<void> {
    await navigator.clipboard.writeText(link ?? '');
    setIsCopied(true);
  }

  return (
    <section>
      <form className="row" onSubmit={onSubmit}>
        <label htmlFor="invite-role">Anyone with the link joins as</label>
        <RoleSelect id="invite-role" name="role" />
        <button type="submit" className="primary" disabled={isBusy}>
          Create link
        </button>
      </form>
      {error && <p role="alert">{error}</p>}
      {link && (
        <>
          <div className="row">
            <input
              className="grow"
              aria-label="Invite link"
              value={link}
              readOnly
              onFocus={(event) => event.target.select()}
            />
            <button type="button" onClick={copy}>
              {isCopied ? 'Copied' : 'Copy link'}
            </button>
          </div>
          <p className="muted">Copy it now. For safety, it is not shown again.</p>
        </>
      )}
    </section>
  );
}

interface InviteListProps {
  invites: Invite[];
  onTurnOff: (inviteId: string) => void;
}

function InviteList({ invites, onTurnOff }: InviteListProps) {
  return (
    <section>
      <h3>Active links</h3>
      <ul className="people">
        {invites.map((invite) => (
          <li key={invite.id} className="row">
            <span className="grow">
              Joins as {invite.role}{' '}
              <span className="muted">
                until {new Date(invite.expiresAt).toLocaleDateString(undefined, dateFormat)}
              </span>
            </span>
            <button type="button" onClick={() => onTurnOff(invite.id)}>
              Turn off
            </button>
          </li>
        ))}
      </ul>
    </section>
  );
}

const dateFormat = { day: 'numeric', month: 'long' } as const;

interface MemberListProps {
  members: Member[];
  onChangeRole: (userId: string, role: InviteRole) => void;
  onRemove: (userId: string) => void;
}

function MemberList({ members, onChangeRole, onRemove }: MemberListProps) {
  return (
    <section>
      <h3>People</h3>
      <ul className="people">
        {members.map((member) => (
          <li key={member.userId} className="row">
            <span className="grow">
              {member.displayName} <span className="muted">{member.email}</span>
            </span>
            {member.role === 'owner' ? (
              <span className="muted">owner</span>
            ) : (
              <>
                <RoleSelect
                  aria-label={`Role of ${member.displayName}`}
                  value={member.role}
                  onChange={(event) =>
                    onChangeRole(member.userId, event.target.value as InviteRole)
                  }
                />
                <button type="button" onClick={() => onRemove(member.userId)}>
                  Remove
                </button>
              </>
            )}
          </li>
        ))}
      </ul>
      {members.length > 1 && (
        <p className="muted">Removing a person also turns off all active links.</p>
      )}
    </section>
  );
}

function RoleSelect(props: React.ComponentProps<'select'>) {
  return (
    <select {...props}>
      <option value="editor">editor</option>
      <option value="viewer">viewer</option>
    </select>
  );
}
