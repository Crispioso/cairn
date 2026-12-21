import { useNavigate } from '@tanstack/react-router';
import { useState, type FormEvent } from 'react';
import { supabase } from '../../core/auth/supabase';

type Step = { kind: 'email' } | { kind: 'code'; email: string };

export function SignIn() {
  const navigate = useNavigate();
  const [step, setStep] = useState<Step>({ kind: 'email' });
  const [value, setValue] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function enterExistingCode() {
    const email = value.trim();
    if (!/^\S+@\S+\.\S+$/.test(email)) {
      setError('Enter your email first');
      return;
    }
    setError(null);
    setStep({ kind: 'code', email });
    setValue('');
  }

  async function onSubmit(event: FormEvent) {
    event.preventDefault();
    setBusy(true);
    setError(null);
    try {
      if (step.kind === 'email') {
        const email = value.trim();
        // Invite only: never create an account from the sign-in screen.
        const { error } = await supabase.auth.signInWithOtp({
          email,
          options: { shouldCreateUser: false },
        });
        if (error) throw error;
        setStep({ kind: 'code', email });
        setValue('');
      } else {
        const { error } = await supabase.auth.verifyOtp({
          email: step.email,
          token: value.trim(),
          type: 'email',
        });
        if (error) throw error;
        await navigate({ to: '/' });
      }
    } catch (e) {
      setError(e instanceof Error ? e.message : 'Something went wrong');
    } finally {
      setBusy(false);
    }
  }

  return (
    <>
      <h1>Sign in</h1>
      <form onSubmit={(e) => void onSubmit(e)} className="stack">
        <label className="field">
          <span>{step.kind === 'email' ? 'Email' : `Code sent to ${step.email}`}</span>
          <input
            key={step.kind}
            name={step.kind}
            type={step.kind === 'email' ? 'email' : 'text'}
            inputMode={step.kind === 'email' ? 'email' : 'numeric'}
            autoComplete={step.kind === 'email' ? 'email' : 'one-time-code'}
            value={value}
            onChange={(e) => setValue(e.target.value)}
            required
          />
        </label>
        {error && (
          <p className="error" role="alert">
            {error}
          </p>
        )}
        <button type="submit" className="primary" disabled={busy}>
          {step.kind === 'email' ? 'Email me a code' : 'Sign in'}
        </button>
        {step.kind === 'email' && (
          // For a code from an earlier email, or when the email limit is hit: go straight
          // to entering a code without asking for (and invalidating) a new one.
          <button type="button" className="link" disabled={busy} onClick={enterExistingCode}>
            I already have a code
          </button>
        )}
      </form>
    </>
  );
}
