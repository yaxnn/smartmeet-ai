import { useState, type FormEvent } from 'react';
import { ArrowRight, Eye, EyeOff, Loader2, Lock, Mail } from 'lucide-react';
import { AuthLayout } from '@/components/auth/AuthLayout';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { useAuth } from '@/contexts/AuthContext';
import type { AppRoute } from '@/types/meeting';

interface LoginPageProps {
  onNavigate: (route: AppRoute) => void;
  onSuccess: () => void;
  redirectNotice?: string | null;
}

export function LoginPage({
  onNavigate,
  onSuccess,
  redirectNotice,
}: LoginPageProps) {
  const { signIn, isConfigured } = useAuth();
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [showPassword, setShowPassword] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const handleSubmit = async (e: FormEvent) => {
    e.preventDefault();
    setError(null);

    if (!email.trim() || !password) {
      setError('Please enter both your email address and password.');
      return;
    }

    setSubmitting(true);
    try {
      await signIn({ email, password });
      onSuccess();
    } catch (err) {
      setError(
        err instanceof Error
          ? err.message
          : 'Unable to sign in. Please check your credentials.'
      );
    } finally {
      setSubmitting(false);
    }
  };

  return (
    <AuthLayout
      badgeLabel="Welcome Back"
      title="Sign in to SmartMeet AI"
      subtitle="Access your private meeting history, workspaces, and action items."
      onNavigate={onNavigate}
    >
      <form onSubmit={handleSubmit} className="space-y-4">
        {redirectNotice && !error && (
          <div className="rounded-2xl border border-coral-200/80 bg-coral-50/70 px-3.5 py-2.5 text-xs text-coral-700">
            {redirectNotice}
          </div>
        )}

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
            htmlFor="login-email"
            className="mb-1.5 block text-xs font-medium text-ink-secondary"
          >
            Work Email
          </label>
          <Input
            id="login-email"
            type="email"
            autoComplete="email"
            value={email}
            onChange={(e) => setEmail(e.target.value)}
            placeholder="you@company.com"
            leadingIcon={<Mail className="h-4 w-4" />}
            disabled={submitting}
            required
          />
        </div>

        <div>
          <label
            htmlFor="login-password"
            className="mb-1.5 block text-xs font-medium text-ink-secondary"
          >
            Password
          </label>
          <div className="relative">
            <Input
              id="login-password"
              type={showPassword ? 'text' : 'password'}
              autoComplete="current-password"
              value={password}
              onChange={(e) => setPassword(e.target.value)}
              placeholder="Enter your password"
              leadingIcon={<Lock className="h-4 w-4" />}
              className="pr-10"
              disabled={submitting}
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
              <span>Signing in...</span>
            </>
          ) : (
            <>
              <span>Sign In</span>
              <ArrowRight className="h-4 w-4" />
            </>
          )}
        </Button>

        <div className="border-t border-border pt-4 text-center text-xs text-ink-secondary">
          New to SmartMeet AI?{' '}
          <button
            type="button"
            onClick={() => onNavigate({ name: 'signup' })}
            className="font-semibold text-coral-600 transition-colors hover:text-coral-700"
          >
            Create an account
          </button>
        </div>
      </form>
    </AuthLayout>
  );
}
