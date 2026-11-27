import { useState, type ChangeEvent, type FormEvent } from 'react';
import { Link, useNavigate } from 'react-router-dom';
import { ShieldCheck } from 'lucide-react';
import { BlueHeader, MobileShell, PageBody } from '../../components/layout/MobileShell';
import { confirmFieldState, LoginForm } from '../../components/auth/LoginForm';
import { Button, Field, Notice, PasswordField } from '../../components/ui';
import { useToast } from '../../components/ui/toast';
import { PASSWORD_MATCH_TEXT, passwordMatchState, validateRegistration } from '../../services/rules';
import { api } from '../../services/api';
import { useStore } from '../../store/useStore';

/** Commuter Login (Figma 1:1825) */
export function CommuterLoginPage() {
  return (
    <MobileShell>
      <BlueHeader eyebrow="Welcome back" title="Log In" back="/" />
      <PageBody>
        <p className="mb-5 text-sm text-ink-2">Log in to see active jeepneys on your route and let a driver know you’re waiting.</p>
        <LoginForm
          role="commuter"
          idLabel="Email address"
          idType="email"
          idPlaceholder="you@example.com"
          footer={
            <p className="mt-6 text-center text-sm text-ink-2">
              New to RideDar?{' '}
              <Link to="/register" className="font-bold text-brand underline-offset-2 hover:underline">
                Create an account
              </Link>
            </p>
          }
        />
      </PageBody>
    </MobileShell>
  );
}

/** Commuter Register (Figma 1:1863) */
export function CommuterRegisterPage() {
  const signedIn = useStore((s) => s.signedIn);
  const navigate = useNavigate();
  const toast = useToast();
  const [form, setForm] = useState({ fullName: '', email: '', phone: '', password: '', confirm: '' });
  const [agree, setAgree] = useState(false);
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [loading, setLoading] = useState(false);
  const set = (k: keyof typeof form) => (e: ChangeEvent<HTMLInputElement>) => {
    // Read the value now: the updater may run after a live data refresh re-rendered the field.
    const v = e.target.value;
    setForm((f) => ({ ...f, [k]: v }));
  };

  const submit = async (e: FormEvent) => {
    e.preventDefault();
    // Instant feedback; the server repeats every check (including duplicate emails).
    const errs = validateRegistration({ users: [] }, form);
    if (!form.confirm) errs.confirm = 'Re-enter your password to confirm it.';
    else if (passwordMatchState(form.password, form.confirm) === 'mismatch') errs.confirm = PASSWORD_MATCH_TEXT.mismatch;
    if (!agree) errs.agree = 'Please accept the location and privacy notice.';
    setErrors(errs);
    if (Object.keys(errs).length) {
      document.querySelector<HTMLInputElement>('[aria-invalid="true"]')?.focus();
      return;
    }
    setLoading(true);
    const res = await api.auth.register({ fullName: form.fullName, email: form.email, phone: form.phone, password: form.password });
    setLoading(false);
    if (!res.ok) {
      setErrors(/email/i.test(res.error) ? { email: res.error } : { form: res.error });
      return;
    }
    signedIn('commuter', res.value.user, res.snapshot);
    toast('Account created. Welcome to RideDar!', 'success');
    navigate('/app/home', { replace: true });
  };

  return (
    <MobileShell>
      <BlueHeader eyebrow="Join RideDar" title="Create Account" back="/" />
      <PageBody>
        <form onSubmit={submit} noValidate>
          {errors.form && (
            <Notice tone="error" className="mb-4">
              {errors.form}
            </Notice>
          )}
          <Field label="Full name" autoComplete="name" value={form.fullName} onChange={set('fullName')} error={errors.fullName} placeholder="Juan Dela Cruz" />
          <Field label="Email address" type="email" inputMode="email" autoComplete="email" autoCapitalize="none" value={form.email} onChange={set('email')} error={errors.email} placeholder="you@example.com" />
          <Field label="Mobile number (optional)" type="tel" inputMode="tel" autoComplete="tel" value={form.phone} onChange={set('phone')} error={errors.phone} placeholder="09171234567" />
          <PasswordField label="Password" autoComplete="new-password" value={form.password} onChange={set('password')} error={errors.password} hint="At least 8 characters with a letter and a number." />
          {/* Live match feedback (separate from the strength rule above). Re-checked whenever EITHER
              field changes; neutral while the confirmation is empty. */}
          <PasswordField
            label="Confirm password"
            autoComplete="new-password"
            value={form.confirm}
            onChange={set('confirm')}
            live
            data-testid="confirm-password"
            {...confirmFieldState(form.password, form.confirm, errors.confirm)}
          />
          <div className="mt-1 mb-1 rounded-xl border border-line bg-white p-3.5">
            <p className="mb-2 flex items-center gap-2 text-sm font-bold text-ink">
              <ShieldCheck className="size-4 text-brand" aria-hidden /> Location &amp; privacy
            </p>
            <label className="flex items-start gap-2.5 text-[13px] text-ink-2">
              <input type="checkbox" checked={agree} onChange={(e) => setAgree(e.target.checked)} className="mt-0.5 size-5 shrink-0 accent-brand" aria-invalid={!!errors.agree} />
              <span>I understand RideDar asks for my location only when I tap “I’m Waiting” or share a trip, and that a waiting signal is not a reservation and does not guarantee pickup.</span>
            </label>
          </div>
          {errors.agree && <p className="mb-2 text-xs font-semibold text-red-700">{errors.agree}</p>}
          <Button type="submit" block loading={loading} className="mt-3">
            {loading ? 'Creating account…' : 'Create Account'}
          </Button>
          <p className="mt-6 text-center text-sm text-ink-2">
            Already have an account?{' '}
            <Link to="/login" className="font-bold text-brand underline-offset-2 hover:underline">
              Log in
            </Link>
          </p>
        </form>
      </PageBody>
    </MobileShell>
  );
}
