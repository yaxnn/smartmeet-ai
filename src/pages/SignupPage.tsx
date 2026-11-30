import { useState, type FormEvent } from 'react';
import {
  ArrowRight,
  CheckCircle2,
  Eye,
  EyeOff,
  Loader2,
  Lock,
  Mail,
  User,
} from 'lucide-react';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import type { AppRoute } from '@/types/meeting';

interface SignupPageProps {
  onNavigate: (route: AppRoute) => void;
  onSuccess: () => void;
}

export function SignupPage({ onNavigate, onSuccess }: SignupPageProps) {
  const { signUp, isConfigured } = useAuth();
  const [fullName, setFullName] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [confirmationEmail, setConfirmationEmail] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!fullName.trim()) {
      setError('Please enter your full name.');
      return;
    }
    if (!email.trim()) {
      setError('Please enter a valid email address.');
      return;
    }
    if (password.length < 6) {
      setError('Password must be at least 6 characters.');
      return;
    }

    setSubmitting(true);
    try {
      const result = await signUp({ fullName, email, password });
      if (result.needsEmailConfirmation) {
        setConfirmationEmail(email.trim());
      } else {
        onSuccess();
      }
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to create your account. Please try again.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  if (confirmationEmail) {
    return (
      <AuthLayout
        badgeLabel="Almost Ready"
        title="Confirm your email"
        subtitle="Your account has been created in Supabase Auth."
        onNavigate={onNavigate}
      >
        <div className="space-y-4">
          <div className="flex items-start gap-3 rounded-2xl border border-[#C6E3D2] bg-[#EAF4EE] p-4 text-xs leading-relaxed text-[#1F6B47]">
            <CheckCircle2 className="mt-0.5 h-4 w-4 shrink-0" />
            <div>
              <p className="font-semibold">Check your inbox</p>
              <p className="mt-1">
                We sent a confirmation link to{' '}
                <span className="font-semibold">{confirmationEmail}</span>. Confirm
                your email, then sign in to open your workspace.
              </p>
            </div>
          </div>

          <Button
            size="lg"
            className="w-full"
            onClick={() => onNavigate({ name: 'login' })}
          >
            <span>Go to Sign In</span>
            <ArrowRight className="h-4 w-4" />
          </Button>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout
      badgeLabel="Get Started"
      title="Create your workspace"
      subtitle="Start organizing meeting notes, summaries, and action items under your private account."
      onNavigate={onNavigate}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {error && (
          <div
            role="alert"
            className="rounded-2xl border border-coral-300 bg-coral-50 px-3.5 py-2.5 text-xs font-medium text-coral-700"
          >
            {error}
          </div>
        )}

        <div>
          <label
            htmlFor="signup-name"
            className="mb-1.5 block text-xs font-medium text-ink-secondary"
          >
            Full Name
          </label>
          <Input
            id="signup-name"
            type="text"
            autoComplete="name"
            value={fullName}
            onChange={(e) => setFullName(e.target.value)}
            placeholder="Elena Vance"
            leadingIcon={<User className="h-4 w-4" />}
            disabled={submitting}
            required
          />
        </div>

        <div>
          <label
            htmlFor="signup-email"
            className="mb-1.5 block text-xs font-medium text-ink-secondary"
          >
            Work Email
          </label>
          <Input
            id="signup-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="elena@company.com"
            leadingIcon={<Mail className="h-4 w-4" />}
            disabled={submitting}
            required
          />
        </div>

        <div>
          <label
            htmlFor="signup-password"
            className="mb-1.5 block text-xs font-medium text-ink-secondary"
          >
            Password
          </label>
          <div className="relative">
            <Input
              id="signup-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="new-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Minimum 6 characters"
              leadingIcon={<Lock className="h-4 w-4" />}
              className="pr-10"
              disabled={submitting}
              minLength={6}
              required
            />
            <button
              type="button"
              onClick={() => setShowPassword((prev) => !prev)}
              aria-label={showPassword ? 'Hide password' : 'Show password'}
              className="absolute right-3 top-1/2 -translate-y-1/2 text-ink-muted hover:text-ink"
            >
              {showPassword ? (
                <EyeOff className="h-4 w-4" />
              ) : (
                <Eye className="h-4 w-4" />
              )}
            </button>
          </div>
        </div>

        <Button
          type="submit"
          size="lg"
          className="w-full"
          disabled={submitting || !isConfigured}
        >
          {submitting ? (
            <>
              <Loader2 className="h-4 w-4 animate-spin" />
              <span>Creating account...</span>
            </>
          ) : (
            <>
              <span>Create Account</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>

        <div className="border-t border-border pt-4 text-center text-xs text-ink-secondary">
          Already have an account?{' '}
          <button
            type="button"
            onClick={() => onNavigate({ name: 'login' })}
            className="font-semibold text-coral-600 transition-colors hover:text-coral-700"
          >
            Sign in
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
