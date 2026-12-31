// PagePress v0.0.28 - 2026-12-30
// Registration form component — supports invite tokens

import { roleLabel, type UserRole } from '@pagepress/types';
import { useState, useEffect } from 'react';
import { useNavigate, Link, useSearchParams } from 'react-router-dom';
import { useAuthStore } from '../stores/auth';
import { api } from '../lib/api';
import { Button } from './ui/button';

export function RegisterForm() {
  const [username, setUsername] = useState('');
  const [email, setEmail] = useState('');
  const [password, setPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [isSubmitting, setIsSubmitting] = useState(false);
  const [validationError, setValidationError] = useState<string | null>(null);
  const [inviteInfo, setInviteInfo] = useState<{ role: string; email: string | null } | null>(null);
  const [inviteError, setInviteError] = useState<string | null>(null);
  
  const { register, error, clearError } = useAuthStore();
  const navigate = useNavigate();
  const [searchParams] = useSearchParams();
  const inviteToken = searchParams.get('invite');

  // The first account is created on the setup page, which asks for the setup token
  useEffect(() => {
    if (inviteToken) return;
    api.auth.setupStatus()
      .then((status) => {
        if (!status.setupComplete) navigate('/setup', { replace: true });
      })
      .catch(() => { /* Submitting reports what is wrong */ });
  }, [inviteToken, navigate]);

  // Validate invite token on mount
  useEffect(() => {
    if (!inviteToken) return;
    api.invites.validate(inviteToken)
      .then((res) => {
        setInviteInfo({ role: res.invite.role, email: res.invite.email });
        if (res.invite.email) setEmail(res.invite.email);
      })
      .catch(() => {
        setInviteError('This invite link is invalid or has expired.');
      });
  }, [inviteToken]);
  
  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    setValidationError(null);
    clearError();
    
    // Client-side validation
    if (password !== confirmPassword) {
      setValidationError('Passwords do not match');
      return;
    }
    
    if (password.length < 8) {
      setValidationError('Password must be at least 8 characters');
      return;
    }
    
    if (!/^[a-zA-Z0-9_-]+$/.test(username)) {
      setValidationError('Username can only contain letters, numbers, underscores, and hyphens');
      return;
    }
    
    setIsSubmitting(true);
    
    try {
      await register(username, email, password, { inviteToken: inviteToken ?? undefined });
      navigate('/dashboard', { replace: true });
    } catch {
      // Error is handled by store
    } finally {
      setIsSubmitting(false);
    }
  };
  
  const displayError = validationError || error || inviteError;
  
  if (inviteError) {
    return (
      <div className="space-y-6">
        <div role="alert" className="border border-destructive text-destructive px-4 py-3 rounded-lg">
          {inviteError}
        </div>
        <p className="text-center text-sm text-muted-foreground">
          <Link to="/login" className="font-medium underline underline-offset-4">
            Back to login
          </Link>
        </p>
      </div>
    );
  }
  
  return (
    <form onSubmit={handleSubmit} className="space-y-6">
      {displayError && !inviteError && (
        <div role="alert" className="border border-destructive text-destructive px-4 py-3 rounded-lg">
          {displayError}
        </div>
      )}
      
      {inviteInfo && (
        <div className="bg-muted border text-foreground px-4 py-3 rounded-lg text-sm">
          You've been invited as <strong>{roleLabel(inviteInfo.role as UserRole)}</strong>.
          {inviteInfo.email && <> Registering for <strong>{inviteInfo.email}</strong>.</>}
        </div>
      )}
      
      <div>
        <label htmlFor="username" className="block text-sm font-medium text-foreground mb-1">
          Username
        </label>
        <input
          id="username"
          type="text"
          value={username}
          onChange={(e) => setUsername(e.target.value)}
          required
          minLength={3}
          maxLength={50}
          autoComplete="username"
          className="w-full px-4 py-2 border border-input bg-background rounded-lg focus:ring-2 focus:ring-ring outline-none transition-colors"
          placeholder="admin"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          3-50 characters. Letters, numbers, underscores, and hyphens only.
        </p>
      </div>
      
      <div>
        <label htmlFor="email" className="block text-sm font-medium text-foreground mb-1">
          Email Address
        </label>
        <input
          id="email"
          type="email"
          value={email}
          onChange={(e) => setEmail(e.target.value)}
          required
          readOnly={!!inviteInfo?.email}
          autoComplete="email"
          className="w-full px-4 py-2 border border-input bg-background rounded-lg focus:ring-2 focus:ring-ring outline-none transition-colors"
          placeholder="admin@example.com"
        />
      </div>
      
      <div>
        <label htmlFor="password" className="block text-sm font-medium text-foreground mb-1">
          Password
        </label>
        <input
          id="password"
          type="password"
          value={password}
          onChange={(e) => setPassword(e.target.value)}
          required
          minLength={8}
          autoComplete="new-password"
          className="w-full px-4 py-2 border border-input bg-background rounded-lg focus:ring-2 focus:ring-ring outline-none transition-colors"
          placeholder="••••••••"
        />
        <p className="mt-1 text-xs text-muted-foreground">
          Minimum 8 characters.
        </p>
      </div>
      
      <div>
        <label htmlFor="confirmPassword" className="block text-sm font-medium text-foreground mb-1">
          Confirm Password
        </label>
        <input
          id="confirmPassword"
          type="password"
          value={confirmPassword}
          onChange={(e) => setConfirmPassword(e.target.value)}
          required
          autoComplete="new-password"
          className="w-full px-4 py-2 border border-input bg-background rounded-lg focus:ring-2 focus:ring-ring outline-none transition-colors"
          placeholder="••••••••"
        />
      </div>
      
      <Button
        type="submit"
        className="w-full"
        disabled={isSubmitting}
      >
        {isSubmitting ? 'Creating Account...' : 'Create Account'}
      </Button>
      
      <p className="text-center text-sm text-muted-foreground">
        Already have an account?{' '}
        <Link to="/login" className="font-medium underline underline-offset-4">
          Sign in
        </Link>
      </p>
    </form>
  );
}
