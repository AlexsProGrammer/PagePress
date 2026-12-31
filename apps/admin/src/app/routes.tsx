// All routes of the admin

import { lazy, Suspense, type ReactNode } from 'react';
import { createBrowserRouter, Navigate } from 'react-router-dom';
import { SetupGate } from '@/components/SetupGate';
import type { Permission } from '@pagepress/types';
import { ProtectedRoute, PublicOnlyRoute } from '@/components/ProtectedRoute';
import { RouteErrorBoundary } from '@/components/ErrorBoundary';
import { BuilderRoute, PageLoader } from './BuilderRoute';
import { AppShell } from './AppShell';
import { PluginPage } from '@/plugins/PluginPage';

const LoginPage = lazy(() => import('@/pages/Login').then(m => ({ default: m.LoginPage })));
const RegisterPage = lazy(() => import('@/pages/Register').then(m => ({ default: m.RegisterPage })));
const DashboardPage = lazy(() => import('@/pages/Dashboard').then(m => ({ default: m.DashboardPage })));
const Pages = lazy(() => import('@/pages/Pages').then(m => ({ default: m.Pages })));
const ContentListPage = lazy(() => import('@/pages/ContentList').then(m => ({ default: m.ContentListPage })));
const EntryEditorPage = lazy(() => import('@/pages/EntryEditor').then(m => ({ default: m.EntryEditorPage })));
const ContentTypesPage = lazy(() => import('@/pages/ContentTypes').then(m => ({ default: m.ContentTypesPage })));
const RedirectsPage = lazy(() => import('@/pages/Redirects').then(m => ({ default: m.RedirectsPage })));
const MembersPage = lazy(() => import('@/pages/Members').then(m => ({ default: m.MembersPage })));
const FormsPage = lazy(() => import('@/pages/Forms').then(m => ({ default: m.FormsPage })));
const MenusPage = lazy(() => import('@/pages/Menus').then(m => ({ default: m.MenusPage })));
const MediaPage = lazy(() => import('@/pages/Media').then(m => ({ default: m.MediaPage })));
const Settings = lazy(() => import('@/pages/Settings').then(m => ({ default: m.Settings })));
const TrashPage = lazy(() => import('@/pages/Trash').then(m => ({ default: m.TrashPage })));
const Templates = lazy(() => import('@/pages/Templates').then(m => ({ default: m.Templates })));
const SetupPage = lazy(() => import('@/pages/Setup').then(m => ({ default: m.SetupPage })));
const UsersPage = lazy(() => import('@/pages/Users').then(m => ({ default: m.UsersPage })));
const RolesPage = lazy(() => import('@/pages/Roles').then(m => ({ default: m.RolesPage })));
const ProfilePage = lazy(() => import('@/pages/Profile').then(m => ({ default: m.ProfilePage })));
const ActivityLogsPage = lazy(() => import('@/pages/ActivityLogs').then(m => ({ default: m.ActivityLogsPage })));

const DevelopersPage = lazy(() => import('@/pages/Developers').then(m => ({ default: m.DevelopersPage })));
const TransferPage = lazy(() => import('@/pages/Transfer').then(m => ({ default: m.TransferPage })));

const ForgotPasswordPage = lazy(() => import('@/pages/Account').then(m => ({ default: m.ForgotPasswordPage })));
const ResetPasswordPage = lazy(() => import('@/pages/Account').then(m => ({ default: m.ResetPasswordPage })));
const ConfirmEmailPage = lazy(() => import('@/pages/Account').then(m => ({ default: m.ConfirmEmailPage })));
const EmailPage = lazy(() => import('@/pages/Email').then(m => ({ default: m.EmailPage })));
const ScriptsPage = lazy(() => import('@/pages/Scripts').then(m => ({ default: m.ScriptsPage })));
const ScriptEditorPage = lazy(() => import('@/pages/ScriptEditor').then(m => ({ default: m.ScriptEditorPage })));
const PluginsPage = lazy(() => import('@/pages/Plugins').then(m => ({ default: m.PluginsPage })));
const PluginSettingsPage = lazy(() => import('@/pages/PluginSettings').then(m => ({ default: m.PluginSettingsPage })));

const lazyPage = (element: ReactNode) => <Suspense fallback={<PageLoader />}>{element}</Suspense>;

/** A page inside the frame. The key gives each route its own state, also when two show the same component */
function page(path: string, element: ReactNode, permissions: Permission[] = []) {
  return {
    path,
    element: (
      <ProtectedRoute key={path} permissions={permissions}>
        <RouteErrorBoundary>{lazyPage(element)}</RouteErrorBoundary>
      </ProtectedRoute>
    ),
  };
}

export const router = createBrowserRouter([{ element: <SetupGate />, children: [
  // First-time install
  { path: '/setup', element: lazyPage(<SetupPage />) },
  { path: '/login', element: <PublicOnlyRoute>{lazyPage(<LoginPage />)}</PublicOnlyRoute> },
  { path: '/register', element: <PublicOnlyRoute>{lazyPage(<RegisterPage />)}</PublicOnlyRoute> },
  { path: '/forgot-password', element: <PublicOnlyRoute>{lazyPage(<ForgotPasswordPage />)}</PublicOnlyRoute> },
  // Links from emails: they work with and without a session
  { path: '/reset-password', element: lazyPage(<ResetPasswordPage />) },
  { path: '/confirm-email', element: lazyPage(<ConfirmEmailPage />) },
  {
    element: <ProtectedRoute><AppShell /></ProtectedRoute>,
    children: [
      page('/dashboard', <DashboardPage />),
      page('/pages', <Pages />, ['pages.read']),
      // Content types have their own permissions, which the pages check
      page('/posts', <ContentListPage type="post" />, ['content.post.read']),
      page('/content/:type', <ContentListPage />),
      page('/content/:type/:id', <EntryEditorPage />),
      page('/types', <ContentTypesPage />, ['types.manage']),
      page('/redirects', <RedirectsPage />, ['pages.read']),
      page('/members', <MembersPage />, ['members.read']),
      page('/menus', <MenusPage />, ['menus.update']),
      page('/forms', <FormsPage />, ['forms.read']),
      page('/templates', <Templates />, ['templates.read']),
      page('/trash', <TrashPage />, ['pages.delete']),
      page('/media', <MediaPage />, ['media.read']),
      page('/settings', <Settings />, ['settings.read']),
      page('/profile', <ProfilePage />),
      page('/users', <UsersPage />, ['users.read']),
      page('/roles', <RolesPage />, ['roles.read']),
      page('/activity-logs', <ActivityLogsPage />, ['logs.read']),
      page('/scripts', <ScriptsPage />, ['code.write']),
      page('/scripts/:id', <ScriptEditorPage />, ['code.write']),
      // For super admins only; the API checks it
      page('/plugins', <PluginsPage />),
      page('/email', <EmailPage />),
      page('/developers', <DevelopersPage />, ['api.manage']),
      page('/transfer', <TransferPage />, ['site.transfer']),
      page('/plugins/:id/settings', <PluginSettingsPage />),
      page('/ext/:pluginId/*', <PluginPage />),
    ],
  },
  // The builder is full screen, without the frame
  {
    path: '/pages/:id/edit',
    element: <ProtectedRoute permissions={['pages.read', 'pages.update']}><BuilderRoute kind="page" /></ProtectedRoute>,
  },
  {
    path: '/entries/:id/edit',
    element: <ProtectedRoute permissions={[]}><BuilderRoute kind="entry" /></ProtectedRoute>,
  },
  {
    path: '/global-elements/:id/edit',
    element: <ProtectedRoute permissions={['pages.read', 'templates.read', 'templates.update']}><BuilderRoute kind="global" /></ProtectedRoute>,
  },
  { path: '/', element: <Navigate to="/dashboard" replace /> },
  { path: '*', element: <Navigate to="/dashboard" replace /> },
] }], {
  basename: '/pp-admin',
});
