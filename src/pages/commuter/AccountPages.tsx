import { useState, type FormEvent } from 'react';
import { useNavigate } from 'react-router-dom';
import { Bell, CheckCheck, KeyRound, LogOut, Share2, UserRound } from 'lucide-react';
import type { UserNotification } from '../../types';
import { BlueHeader, PageBody } from '../../components/layout/MobileShell';
import { ChangePasswordForm } from '../../components/auth/LoginForm';
import { Button, Card, EmptyState, Field, KeyValue, LinkButton, Modal, Notice, Pill, SectionCaption, cx } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { useCurrentUser, useDb, useStore } from '../../store/useStore';
import { useNow } from '../../hooks/useNow';
import { api } from '../../services/api';
import { formatDateTime, timeAgo } from '../../lib/time';

/** Shared notification list for commuters and drivers. */
export function NotificationList({ items, onOpen }: { items: UserNotification[]; onOpen: (n: UserNotification) => void }) {
  const now = useNow(15000);
  if (items.length === 0) return <EmptyState icon={<Bell className="size-6" />} title="No notifications yet" />;
  return (
    <ul className="space-y-2.5">
      {items.map((n) => (
        <li key={n.id}>
          <button
            type="button"
            onClick={() => onOpen(n)}
            className={cx('w-full rounded-[14px] border bg-white p-4 text-left shadow-[0_1px_4px_rgba(0,0,0,0.04)] hover:border-[#afccec]', n.read ? 'border-line' : 'border-brand/40 bg-brand-subtle')}
          >
            <span className="flex items-start justify-between gap-2">
              <strong className="text-sm text-ink">{n.title}</strong>
              {!n.read && <span className="mt-1 size-2.5 shrink-0 rounded-full bg-brand" aria-label="Unread" />}
            </span>
            <span className="mt-1 block text-[13px] text-ink-2">{n.body}</span>
            <span className="mt-1.5 block text-xs text-muted">{timeAgo(n.createdAt, now)}</span>
          </button>
        </li>
      ))}
    </ul>
  );
}

export function CommuterNotificationsPage() {
  const db = useDb();
  const user = useCurrentUser()!;
  const navigate = useNavigate();
  const items = db.userNotifications.filter((n) => n.userId === user.id).sort((a, b) => b.createdAt - a.createdAt);
  return (
    <>
      <BlueHeader
        eyebrow="LCC Transport Terminal"
        title="Notifications"
        right={
          items.some((n) => !n.read) ? (
            <button type="button" className="flex min-h-11 items-center gap-1 rounded-lg px-2.5 text-xs font-bold hover:bg-white/15" onClick={() => void api.commuter.markRead(items.filter((n) => !n.read).map((n) => n.id))}>
              <CheckCheck className="size-4" aria-hidden /> Mark all read
            </button>
          ) : undefined
        }
      />
      <PageBody>
        <NotificationList
          items={items}
          onOpen={(n) => {
            if (!n.read) void api.commuter.markRead([n.id]);
            if (n.tripId) navigate(`/app/tracking/${n.tripId}`);
          }}
        />
      </PageBody>
    </>
  );
}

export function CommuterProfilePage() {
  const db = useDb();
  const user = useCurrentUser()!;
  const signOut = useStore((s) => s.signOut);
  const toast = useToast();
  const navigate = useNavigate();
  const now = useNow(15000);
  const [editing, setEditing] = useState(false);
  const [changingPassword, setChangingPassword] = useState(false);
  const [confirmLogout, setConfirmLogout] = useState(false);
  const [form, setForm] = useState({ fullName: user.fullName, phone: user.phone ?? '' });
  const [error, setError] = useState('');
  const [saving, setSaving] = useState(false);
  const signals = db.waitingSignals.filter((w) => w.commuterId === user.id).sort((a, b) => b.createdAt - a.createdAt).slice(0, 5);

  const save = async (e: FormEvent) => {
    e.preventDefault();
    setSaving(true);
    const res = await api.commuter.updateProfile(form.fullName, form.phone);
    setSaving(false);
    if (!res.ok) return setError(res.error);
    setError('');
    setEditing(false);
    toast('Profile updated.', 'success');
  };

  const logout = async () => {
    await signOut('commuter');
    toast('You have been logged out.', 'info');
    navigate('/', { replace: true });
  };

  return (
    <>
      <BlueHeader eyebrow="Naga City Commuter" title="Profile" />
      <PageBody>
        <Card className="mb-3 text-center">
          <div className="mx-auto mb-3 flex size-16 items-center justify-center rounded-full bg-brand-light text-brand">
            <UserRound className="size-7" aria-hidden />
          </div>
          <p className="text-lg font-extrabold">{user.fullName}</p>
          <p className="text-[13px] text-muted">{user.login}</p>
          <Pill tone="green" className="mt-2">
            Commuter account
          </Pill>
        </Card>

        <Card className="mb-3">
          {editing ? (
            <form onSubmit={save} noValidate>
              {error && (
                <Notice tone="error" className="mb-3">
                  {error}
                </Notice>
              )}
              <Field label="Full name" value={form.fullName} onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, fullName: v })); }} autoComplete="name" />
              <Field label="Mobile number" type="tel" value={form.phone} onChange={(e) => { const v = e.target.value; setForm((f) => ({ ...f, phone: v })); }} autoComplete="tel" placeholder="09171234567" />
              <Field label="Email (cannot be changed)" value={user.login} readOnly disabled />
              <div className="flex gap-2">
                <Button type="submit" size="sm" loading={saving}>
                  Save changes
                </Button>
                <Button
                  size="sm"
                  variant="outline"
                  onClick={() => {
                    setEditing(false);
                    setForm({ fullName: user.fullName, phone: user.phone ?? '' });
                    setError('');
                  }}
                >
                  Cancel
                </Button>
              </div>
            </form>
          ) : (
            <>
              <KeyValue label="Full name">{user.fullName}</KeyValue>
              <KeyValue label="Email">{user.login}</KeyValue>
              <KeyValue label="Mobile">{user.phone ?? 'Not provided'}</KeyValue>
              <KeyValue label="Member since">{formatDateTime(user.createdAt)}</KeyValue>
              <div className="mt-2 flex flex-wrap gap-2">
                <Button size="sm" variant="secondary" onClick={() => setEditing(true)}>
                  Edit profile
                </Button>
                <Button size="sm" variant="outline" onClick={() => setChangingPassword(true)}>
                  <KeyRound className="size-4" aria-hidden /> Change password
                </Button>
              </div>
            </>
          )}
        </Card>

        <LinkButton to="/app/sharing" variant="outline" block className="mb-3">
          <Share2 className="size-4" aria-hidden /> Manage Trip Companion sharing
        </LinkButton>

        <SectionCaption>Recent waiting signals</SectionCaption>
        {signals.length === 0 ? (
          <p className="text-sm text-muted">You haven’t sent any waiting signals.</p>
        ) : (
          <Card className="!p-0">
            <ul className="divide-y divide-slate-100">
              {signals.map((s) => (
                <li key={s.id} className="flex items-center justify-between gap-2 px-4 py-3 text-sm">
                  <span>
                    <strong>{s.vehicleId}</strong> · {s.areaLabel}
                    <span className="block text-xs text-muted">{timeAgo(s.createdAt, now)}</span>
                  </span>
                  <Pill tone={s.status === 'active' ? 'green' : 'gray'}>{s.status}</Pill>
                </li>
              ))}
            </ul>
          </Card>
        )}

        <Button variant="outline" block className="mt-6 !text-red-700" onClick={() => setConfirmLogout(true)}>
          <LogOut className="size-4" aria-hidden /> Log out
        </Button>
      </PageBody>
      <Modal open={changingPassword} onClose={() => setChangingPassword(false)} title="Change password">
        <ChangePasswordForm role="commuter" onDone={() => setChangingPassword(false)} />
      </Modal>
      <Modal
        open={confirmLogout}
        onClose={() => setConfirmLogout(false)}
        title="Log out of RideDar?"
        footer={
          <>
            <Button variant="outline" size="sm" onClick={() => setConfirmLogout(false)}>
              Stay logged in
            </Button>
            <Button variant="danger" size="sm" onClick={logout}>
              Log out
            </Button>
          </>
        }
      >
        <p className="text-sm text-ink-2">Active waiting signals and sharing links keep running until they expire. You can log back in at any time.</p>
      </Modal>
    </>
  );
}
