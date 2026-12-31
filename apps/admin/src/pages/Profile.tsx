// PagePress v0.0.28 - 2026-12-30
// User profile page — update username, email, password

import { roleLabel } from '@pagepress/types';
import { FormSection } from '@/components/admin/FormSection';
import { PageHeader } from '@/components/admin/PageHeader';
import { useState } from 'react';
import { useQueryClient } from '@tanstack/react-query';
import { api } from '@/api';
import { useUnsavedChanges } from '@/hooks/useUnsavedChanges';
import { useAuthStore } from '@/stores/auth';
import { SessionList } from '@/components/SessionList';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Badge } from '@/components/ui/badge';
import { toast } from 'sonner';
import { ADMIN_LANGUAGES } from '@pagepress/types';
import { t, dateLocale, adminLanguage, applyAdminLanguage, ADMIN_LANGUAGE_NAMES } from '@/i18n';

export function ProfilePage() {
  const { user, checkAuth } = useAuthStore();
  const queryClient = useQueryClient();

  const [username, setUsername] = useState(user?.username ?? '');
  const [email, setEmail] = useState(user?.email ?? '');
  const [emailPassword, setEmailPassword] = useState('');
  const [currentPassword, setCurrentPassword] = useState('');
  const [newPassword, setNewPassword] = useState('');
  const [confirmPassword, setConfirmPassword] = useState('');
  const [savingProfile, setSavingProfile] = useState(false);
  const [savingPassword, setSavingPassword] = useState(false);

  useUnsavedChanges(username !== (user?.username ?? '') || email !== (user?.email ?? '') || !!(currentPassword || newPassword || confirmPassword));

  const handleProfileSave = async (e: React.FormEvent) => {
    e.preventDefault();
    setSavingProfile(true);
    try {
      const data: Record<string, string> = {};
      if (username !== user?.username) data.username = username;
      if (email !== user?.email) {
        data.email = email;
        data.currentPassword = emailPassword;
      }
      if (Object.keys(data).length === 0) {
        toast.info(t('No changes to save'));
        setSavingProfile(false);
        return;
      }
      const { pendingEmail } = await api.auth.updateProfile(data);
      await checkAuth();
      if (pendingEmail) {
        setEmail(user?.email ?? '');
        toast.success(t('Open the link sent to {{pendingEmail}} to confirm the new address', { pendingEmail: pendingEmail }));
      } else toast.success(t('Profile updated'));
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('Failed to update profile'));
    } finally {
      setSavingProfile(false);
    }
  };

  const changeLanguage = async (language: string) => {
    try {
      await api.auth.updateProfile({ adminLanguage: language });
      applyAdminLanguage(language);
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('Failed to update profile'));
    }
  };

  const handlePasswordChange = async (e: React.FormEvent) => {
    e.preventDefault();
    if (newPassword !== confirmPassword) {
      toast.error(t('New passwords do not match'));
      return;
    }
    if (newPassword.length < 8) {
      toast.error(t('Password must be at least 8 characters'));
      return;
    }
    setSavingPassword(true);
    try {
      await api.auth.updateProfile({ currentPassword, newPassword });
      setCurrentPassword('');
      setNewPassword('');
      setConfirmPassword('');
      toast.success(t('Password changed. Other sessions were logged out.'));
      void queryClient.invalidateQueries({ queryKey: ['sessions'] });
    } catch (err) {
      toast.error(err instanceof Error ? err.message : t('Failed to change password'));
    } finally {
      setSavingPassword(false);
    }
  };

  return (
    <div className="space-y-6 max-w-2xl">
      <PageHeader title={t('Profile')} description={t('Manage your account settings.')} />

      {/* Account Info */}
      <Card>
        <CardHeader>
          <div className="flex items-center gap-4">
            <div className="w-16 h-16 rounded-full bg-primary/10 flex items-center justify-center">
              <span className="text-2xl font-bold">
                {user?.username?.charAt(0).toUpperCase() || '?'}
              </span>
            </div>
            <div>
              <CardTitle>{user?.username}</CardTitle>
              <CardDescription>{user?.email}</CardDescription>
              <Badge variant="secondary" className="mt-1">{user && t(roleLabel(user.role, user.roleName))}</Badge>
            </div>
          </div>
        </CardHeader>
      </Card>

      <FormSection title={t('Language of the admin')}>
        <label htmlFor="admin-language" className="block text-sm font-medium mb-1">{t('Language')}</label>
        <select
          id="admin-language"
          className="h-9 w-full max-w-xs rounded-md border border-input bg-background px-3 text-sm"
          value={adminLanguage}
          onChange={(e) => void changeLanguage(e.target.value)}
        >
          {ADMIN_LANGUAGES.map((language) => <option key={language} value={language}>{ADMIN_LANGUAGE_NAMES[language]}</option>)}
        </select>
      </FormSection>

      {/* Edit Profile */}
      <Card>
        <CardHeader>
          <CardTitle>{t('Edit Profile')}</CardTitle>
          <CardDescription>{t('Update your username or email.')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handleProfileSave} className="space-y-4">
            <div>
              <label htmlFor="profile-username" className="block text-sm font-medium mb-1">{t('Username')}</label>
              <Input id="profile-username" value={username} onChange={(e) => setUsername(e.target.value)} required minLength={3} maxLength={50} />
            </div>
            <div>
              <label htmlFor="profile-email" className="block text-sm font-medium mb-1">{t('Email')}</label>
              <Input id="profile-email" type="email" value={email} onChange={(e) => setEmail(e.target.value)} required />
            </div>
            {email !== (user?.email ?? '') && (
              <div>
                <label htmlFor="email-password" className="block text-sm font-medium mb-1">{t('Password, to change the email')}</label>
                <Input id="email-password" type="password" value={emailPassword} onChange={(e) => setEmailPassword(e.target.value)} required autoComplete="current-password" />
              </div>
            )}
            <Button type="submit" loading={savingProfile}>
              {savingProfile ? t('Saving...') : t('Save Changes')}
            </Button>
          </form>
        </CardContent>
      </Card>

      {/* Change Password */}
      <Card>
        <CardHeader>
          <CardTitle>{t('Change Password')}</CardTitle>
          <CardDescription>{t('Update your password. You\'ll need your current password.')}</CardDescription>
        </CardHeader>
        <CardContent>
          <form onSubmit={handlePasswordChange} className="space-y-4">
            <div>
              <label htmlFor="current-password" className="block text-sm font-medium mb-1">{t('Current Password')}</label>
              <Input id="current-password" type="password" value={currentPassword} onChange={(e) => setCurrentPassword(e.target.value)} required autoComplete="current-password" />
            </div>
            <div>
              <label htmlFor="new-password" className="block text-sm font-medium mb-1">{t('New Password')}</label>
              <Input id="new-password" type="password" value={newPassword} onChange={(e) => setNewPassword(e.target.value)} required minLength={8} autoComplete="new-password" />
              <p className="mt-1 text-xs text-muted-foreground">{t('Minimum 8 characters.')}</p>
            </div>
            <div>
              <label htmlFor="confirm-password" className="block text-sm font-medium mb-1">{t('Confirm New Password')}</label>
              <Input id="confirm-password" type="password" value={confirmPassword} onChange={(e) => setConfirmPassword(e.target.value)} required autoComplete="new-password" />
            </div>
            <Button type="submit" loading={savingPassword}>
              {savingPassword ? t('Changing...') : t('Change Password')}
            </Button>
          </form>
        </CardContent>
      </Card>

      <SessionList />

      <FormSection title={t('Account Details')}>
          <dl className="grid grid-cols-[auto_minmax(0,1fr)] gap-x-4 gap-y-3 text-sm">
            <dt className="text-muted-foreground">{t('Account ID')}</dt>
            <dd className="break-all font-mono text-xs">{user?.id}</dd>
            <dt className="text-muted-foreground">{t('Role')}</dt>
            <dd>{user && t(roleLabel(user.role, user.roleName))}</dd>
            <dt className="text-muted-foreground">{t('Created')}</dt>
            <dd>{user?.createdAt ? new Date(user.createdAt).toLocaleDateString(dateLocale) : '—'}</dd>
          </dl>
      </FormSection>
    </div>
  );
}
