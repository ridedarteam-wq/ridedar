import { useId, useRef, useState, type FormEvent, type ReactNode } from 'react';
import { useLocation, useNavigate } from 'react-router-dom';
import { AlertCircle } from 'lucide-react';
import type { Role } from '../../types';
import { useStore } from '../../store/useStore';
import { api } from '../../services/api';
import { PASSWORD_MATCH_TEXT, passwordMatchState, passwordProblem } from '../../services/rules';
import { Button, Field, Notice, PasswordField } from '../ui';
import { useToast } from '../ui/toast';
import { AREA_PREFIX, HOME_PATH, LOGIN_PATH } from '../layout/guards';

interface Props {
  role: Role;
  idLabel: string;
  idPlaceholder: string;
  idType?: 'email' | 'text';
  footer?: ReactNode;
}

/** Sign-in form for any of the three roles. The server verifies the credentials and the role. */
export function LoginForm({ role, idLabel, idPlaceholder, idType = 'text', footer }: Props) {
  const signedIn = useStore((s) => s.signedIn);
  const navigate = useNavigate();
  const location = useLocation();
  const toast = useToast();
  const [login, setLogin] = useState('');
  const [password, setPassword] = useState('');
  /**
   * `credentials`: the server rejected the login/password pair. Both inputs turn red and share ONE
   * message: the server deliberately does not say which of the two was wrong, and neither do we.
   */
  const [errors, setErrors] = useState<{ login?: string; password?: string; form?: string; credentials?: boolean }>({});
  const [attempt, setAttempt] = useState(0);
  const [loading, setLoading] = useState(false);
  const formRef = useRef<HTMLFormElement>(null);
  const credId = useId();
  const idLower = idLabel.toLowerCase();

  /** Editing either field means the user is correcting it: clear the red state for both. */
  const edit = (field: 'login' | 'password', value: string) => {
    if (field === 'login') setLogin(value);
    else setPassword(value);
    setErrors((cur) => (cur.credentials || cur[field] ? { ...cur, credentials: false, [field]: undefined, form: cur.credentials ? undefined : cur.form } : cur));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: typeof errors = {};
    if (!login.trim()) errs.login = `Enter your ${idLower}.`;
    if (!password) errs.password = 'Enter your password.';
    setErrors(errs);
    if (Object.keys(errs).length) {
      formRef.current?.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setLoading(true);
    const res = await api.auth.login(role, login.trim(), password);
    setLoading(false);
    if (!res.ok) {
      // Wrong login/password → mark both fields. Other failures (lockout, deactivated account,
      // network) are not the fields' fault, so they only show the message.
      const wrongCredentials = res.code === 'auth';
      setErrors({ form: res.error, credentials: wrongCredentials });
      setAttempt((n) => n + 1);
      // Clear only the password (never echo it back); keep the login so it can be corrected.
      // Focus is NOT moved: the user stays where they are and decides what to fix.
      setPassword('');
      return;
    }
    signedIn(role, res.value.user, res.snapshot);
    toast(role === 'admin' ? 'Signed in as LCC Terminal Administrator.' : `Welcome, ${res.value.user.fullName.split(' ')[0]}!`, 'success');
    const from = (location.state as { from?: string } | null)?.from;
    navigate(from && from.startsWith(AREA_PREFIX[role]) && from !== LOGIN_PATH[role] ? from : HOME_PATH[role], { replace: true });
  };

  return (
    <form ref={formRef} onSubmit={submit} noValidate aria-describedby={errors.form ? `${credId}-form` : undefined}>
      {errors.form && (
        // `key` re-mounts the alert on every failed attempt so screen readers announce it again.
        <div key={attempt} id={`${credId}-form`} className="mb-4">
          <Notice tone="error" title={errors.credentials ? 'Sign-in failed' : undefined}>
            {errors.form}
          </Notice>
        </div>
      )}
      <Field
        label={idLabel}
        type={idType}
        inputMode={idType === 'email' ? 'email' : undefined}
        autoComplete="username"
        autoCapitalize="none"
        spellCheck={false}
        placeholder={idPlaceholder}
        value={login}
        onChange={(e) => edit('login', e.target.value)}
        error={errors.login}
        invalid={errors.credentials}
        describedBy={errors.credentials ? `${credId}-cred` : undefined}
      />
      <PasswordField
        label="Password"
        autoComplete="current-password"
        placeholder="Enter your password"
        value={password}
        onChange={(e) => edit('password', e.target.value)}
        error={errors.password}
        invalid={errors.credentials}
        describedBy={errors.credentials ? `${credId}-cred` : undefined}
      />
      {errors.credentials && (
        <p id={`${credId}-cred`} className="-mt-2 mb-4 flex items-start gap-1.5 text-xs leading-snug font-semibold text-red-700" data-testid="credentials-error">
          <AlertCircle className="mt-px size-3.5 shrink-0" aria-hidden />
          <span>
            The {idLower} or password is incorrect. Check both, re-enter your password and try again.
          </span>
        </p>
      )}
      <Button type="submit" block loading={loading} className="mt-2">
        {loading ? 'Signing in…' : 'Log In'}
      </Button>
      {footer}
    </form>
  );
}

/**
 * Props for a "confirm password" field with LIVE match feedback: neutral while empty, red
 * "Passwords do not match." or green "Passwords match." as the user types in either field.
 * A submit-time error (e.g. still empty) takes priority.
 */
export function confirmFieldState(password: string, confirm: string, submitError?: string): { error?: string; success?: string } {
  if (submitError && !confirm) return { error: submitError };
  const state = passwordMatchState(password, confirm);
  if (state === 'mismatch') return { error: PASSWORD_MATCH_TEXT.mismatch };
  if (state === 'match') return { success: PASSWORD_MATCH_TEXT.match };
  return {};
}

/** Change-password form (required after an administrator issues a temporary password). */
export function ChangePasswordForm({ role, onDone, submitLabel = 'Save new password' }: { role: Role; onDone: () => void; submitLabel?: string }) {
  const toast = useToast();
  const [f, setF] = useState({ current: '', next: '', confirm: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  /** Read the value now and update functionally, so a live data refresh never drops a keystroke. */
  const setField = (k: keyof typeof f, v: string) => setF((cur) => ({ ...cur, [k]: v }));

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    const errs: Record<string, string> = {};
    if (!f.current) errs.current = 'Enter your current password.';
    const problem = passwordProblem(f.next);
    if (problem) errs.next = problem;
    else if (f.next === f.current) errs.next = 'Choose a password different from the current one.';
    if (!f.confirm) errs.confirm = 'Re-enter the new password to confirm it.';
    else if (f.confirm !== f.next) errs.confirm = PASSWORD_MATCH_TEXT.mismatch;
    setErrors(errs);
    if (Object.keys(errs).length) return;
    setLoading(true);
    const res = await api.auth.changePassword(role, f.current, f.next);
    setLoading(false);
    if (!res.ok) return setErrors({ form: res.error });
    toast('Password changed. Other devices were signed out.', 'success');
    onDone();
  };

  return (
    <form onSubmit={submit} noValidate>
      {errors.form && (
        <Notice tone="error" className="mb-3">
          {errors.form}
        </Notice>
      )}
      <PasswordField label="Current password" autoComplete="current-password" value={f.current} onChange={(e) => setField('current', e.target.value)} error={errors.current} />
      <PasswordField label="New password" autoComplete="new-password" value={f.next} onChange={(e) => setField('next', e.target.value)} error={errors.next} hint="At least 8 characters with a letter and a number." />
      <PasswordField
        label="Confirm new password"
        autoComplete="new-password"
        value={f.confirm}
        onChange={(e) => setField('confirm', e.target.value)}
        live
        {...confirmFieldState(f.next, f.confirm, errors.confirm)}
      />
      <Button type="submit" block loading={loading}>
        {submitLabel}
      </Button>
    </form>
  );
}
